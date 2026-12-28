import { signal } from "nsh";
import {
  isAccountsChangedEvent,
  isMethodMissingError,
  isPluginsChangedEvent,
  isSidecarStatusChangedEvent,
  type DroneClient,
} from "../../../client";
import type { PluginInstalledSummaryDto, PluginsSidecarStatusDto } from "../../../client/protocol.generated";
import {
  EMPTY_HUB_STATE,
  mapAccountsRecord,
  mapCatalogPack,
  mapGrantsRecord,
  mergeDetailIntoPack,
  type PackRpcMeta,
} from "./rpc-hub-mappers";
import { sanitizePluginError } from "./plugin-security";
import type {
  ConnectAccountInput,
  ConnectAccountOutcome,
  PackAction,
  PluginHubDataSource,
  PluginHubState,
  SciencePackDetail,
  Viewer,
} from "./types";

function errorMessage(err: unknown, secrets: readonly (string | undefined)[] = []): string {
  return sanitizePluginError(err, "Request failed", secrets);
}

export function createRpcPluginHubDataSource(
  client: DroneClient,
  activeProjectCwd?: string | (() => string | undefined),
): PluginHubDataSource {
  const snapshot = signal<PluginHubState>(EMPTY_HUB_STATE);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const unsupported = signal(false);
  const disconnected = signal(false);

  const metaByPackId = new Map<string, PackRpcMeta>();
  let refreshEpoch = 0;
  let detailEpoch = 0;
  let activeDetailPackId: string | null = null;
  let lastRefreshCwd: string | undefined;
  let disposed = false;

  const resolveCwd = () => {
    const raw = typeof activeProjectCwd === "function" ? activeProjectCwd() : activeProjectCwd;
    return raw?.trim() || undefined;
  };

  const clearAllGrants = () => {
    for (const meta of metaByPackId.values()) meta.grantsByProvider.clear();
    snapshot.update((prev) => (Object.keys(prev.grants).length === 0 ? prev : { ...prev, grants: {} }));
  };

  const clearPackGrants = (packId: string) => {
    metaByPackId.get(packId)?.grantsByProvider.clear();
    const prefix = `${packId}/`;
    snapshot.update((prev) => {
      const nextGrants = { ...prev.grants };
      let changed = false;
      for (const k of Object.keys(nextGrants)) {
        if (k.startsWith(prefix)) { delete nextGrants[k]; changed = true; }
      }
      return changed ? { ...prev, grants: nextGrants } : prev;
    });
  };

  const applyDisconnect = () => {
    // Invalidate any in-flight refresh/detail requests so stale responses cannot restore grants.
    refreshEpoch += 1;
    detailEpoch += 1;
    loading.set(false);
    disconnected.set(true);
    clearAllGrants();
  };

  const handleError = (err: unknown, packIdForGrantReset?: string) => {
    if (isMethodMissingError(err)) {
      unsupported.set(true);
      error.set(null);
      return;
    }
    // Fail-closed on timeout/RPC errors: never present stale cached grants as active authorization.
    if (packIdForGrantReset) clearPackGrants(packIdForGrantReset);
    else clearAllGrants();
    error.set(errorMessage(err));
  };

  const loadDetail = async (packId: string) => {
    const api = client.plugins;
    if (!api || disposed || unsupported()) return;
    activeDetailPackId = packId;
    const meta = metaByPackId.get(packId);
    const epoch = ++detailEpoch;
    try {
      const detail = await api.getDetail({
        pluginKey: meta?.pluginKey ?? packId,
        installId: meta?.installId,
        cwd: resolveCwd(),
        includeMcpTools: true,
      });
      if (disposed || epoch !== detailEpoch) return;
      const nextMeta: PackRpcMeta = meta ?? {
        pluginKey: detail.pluginKey,
        installId: detail.installId,
        permissionsMtimeMs: detail.permissionsMtimeMs ?? 0,
        providers: detail.providers,
        grantsByProvider: new Map(),
      };
      nextMeta.installId = detail.installId ?? nextMeta.installId;
      nextMeta.permissionsMtimeMs = detail.permissionsMtimeMs ?? nextMeta.permissionsMtimeMs;
      nextMeta.providers = detail.providers;
      metaByPackId.set(packId, nextMeta);

      snapshot.update((prev) => {
        const existing = prev.packs.find((p) => p.id === packId);
        const merged = mergeDetailIntoPack(existing, detail);
        const packs = existing ? prev.packs.map((p) => (p.id === packId ? merged : p)) : [...prev.packs, merged];
        const accounts = { ...prev.accounts };
        for (const a of detail.accounts) {
          const list = [...(accounts[a.provider] ?? [])];
          if (!list.some((item) => item.id === a.accountId)) {
            const label = a.maskedHint ? `${a.label} · ${a.maskedHint}` : a.label;
            list.push({ id: a.accountId, label: [label, label] });
          }
          accounts[a.provider] = list;
        }
        const grants = { ...prev.grants };
        const prefix = `${packId}/`;
        for (const k of Object.keys(grants)) {
          if (k.startsWith(prefix)) delete grants[k];
        }
        nextMeta.grantsByProvider.clear();
        for (const g of detail.grants) {
          if (g.status === "revoked") continue;
          nextMeta.grantsByProvider.set(g.provider, g);
          grants[`${packId}/${g.provider}`] = {
            accountId: g.accountId,
            paused: g.status === "paused_domain_drift" || g.status === "expired",
            driftDiff: g.driftDiff ?? null,
          };
        }
        return { ...prev, packs, accounts, grants };
      });
    } catch (err) {
      if (!disposed && epoch === detailEpoch) handleError(err, packId);
    }
  };

  const refresh = async () => {
    const api = client.plugins;
    if (!api || disposed) return;
    const epoch = ++refreshEpoch;
    // Invalidate prior in-flight detail fetches so they cannot overwrite fresher refresh state.
    detailEpoch += 1;
    const cwd = resolveCwd();
    if (cwd !== lastRefreshCwd) {
      lastRefreshCwd = cwd;
      clearAllGrants();
    }
    loading.set(true);
    try {
      const [catalogRes, listRes, accountsRes] = await Promise.all([
        api.catalog(),
        api.list({ cwd, includeDisabled: true }),
        api.accounts.list({ cwd }),
      ]);
      if (disposed || epoch !== refreshEpoch) return;
      unsupported.set(false);
      disconnected.set(false);
      error.set(null);

      const installedByKey = new Map<string, PluginInstalledSummaryDto>();
      for (const item of listRes.items) installedByKey.set(item.pluginKey, item);
      const prevPacks = new Map(snapshot().packs.map((p) => [p.id, p]));
      const nextPacks: SciencePackDetail[] = [];
      for (const pack of catalogRes.packs) {
        const inst = installedByKey.get(pack.pluginKey);
        const packId = pack.packId || pack.pluginKey;
        const prevMeta = metaByPackId.get(packId);
        metaByPackId.set(packId, {
          pluginKey: pack.pluginKey,
          installId: inst?.installId ?? pack.installId ?? prevMeta?.installId,
          permissionsMtimeMs: prevMeta?.permissionsMtimeMs ?? 0,
          providers: prevMeta?.providers ?? [],
          grantsByProvider: prevMeta?.grantsByProvider ?? new Map(),
        });
        nextPacks.push(mapCatalogPack(pack, inst, prevPacks.get(packId)));
      }
      snapshot.set({
        ...EMPTY_HUB_STATE,
        packs: nextPacks,
        accounts: mapAccountsRecord(accountsRes),
        grants: mapGrantsRecord(accountsRes.grants, metaByPackId),
      });
      if (activeDetailPackId) void loadDetail(activeDetailPackId);
    } catch (err) {
      if (!disposed && epoch === refreshEpoch) handleError(err);
    } finally {
      if (!disposed && epoch === refreshEpoch) loading.set(false);
    }
  };

  const runMutation = async (packId: string | null, fn: () => Promise<void>) => {
    try {
      error.set(null);
      await fn();
      if (disposed) return;
      await refresh();
      if (packId && activeDetailPackId === packId) await loadDetail(packId);
    } catch (err) {
      if (!disposed) handleError(err, packId ?? undefined);
    }
  };

  const dispatch = (packId: string, action: PackAction) => {
    const api = client.plugins;
    if (!api || disposed) return;
    const meta = metaByPackId.get(packId);
    const pluginKey = meta?.pluginKey ?? packId;
    const installId = meta?.installId;
    const cwd = resolveCwd();
    void runMutation(packId, async () => {
      if (action.type === "install") {
        if (action.installed) {
          const preview = await api.preview({ source: pluginKey, projectCwd: cwd });
          if (preview.blocked) throw new Error(preview.risks[0]?.message ?? "Blocked by policy");
          await api.install({ source: pluginKey, previewDigest: preview.previewDigest, projectCwd: cwd });
        } else if (installId) {
          await api.remove({ installId });
        }
      } else if (action.type === "skill" && installId) {
        const cur = snapshot().packs.find((p) => p.id === packId)?.skills.find((s) => s.id === action.id);
        await api.toggle({ installId, enabled: !(cur?.enabled ?? true), cwd, skillId: action.id });
      } else if (action.type === "refresh") {
        await client.settings.refreshMcpServer?.(action.id, cwd);
      } else if (action.type === "revoke" && installId) {
        const expectedMtimeMs = meta?.permissionsMtimeMs ?? 0;
        if (action.id) await api.revokePermission({ installId, ruleId: action.id, expectedMtimeMs });
        else await api.clearPermissions({ installId, expectedMtimeMs });
      } else if (action.type === "switch") {
        const consumerId = installId ?? pluginKey;
        if (action.accountId) {
          await api.accounts.switch({ provider: action.provider, accountId: action.accountId, consumerKind: "plugin", consumerId, projectCwd: cwd });
        } else {
          const grant = meta?.grantsByProvider.get(action.provider);
          await api.accounts.revoke({ grantId: grant?.grantId, provider: action.provider, consumerId, projectCwd: cwd });
        }
      } else if (action.type === "sign") {
        const grant = meta?.grantsByProvider.get(action.provider);
        if (grant) await api.accounts.resign({ grantId: grant.grantId, expectedDomainsHash: grant.domainsHash, revision: grant.revision });
      } else if (action.type === "addAccount") {
        const req = meta?.providers.find((p) => p.provider === action.provider);
        await api.accounts.connect({
          provider: action.provider, label: action.label, method: req?.method ?? "api_key",
          secret: action.secret, email: action.email, consumerKind: "plugin", consumerId: installId ?? pluginKey,
          projectCwd: cwd, domains: req?.domains, envKeys: req?.envKeys, delivery: req?.delivery,
        });
      }
    });
  };

  const unsubscribe = client.events.subscribe((event) => {
    if (disposed) return;
    if (event.type === "connection_state") {
      if (event.state === "connected") void refresh();
      else applyDisconnect();
      return;
    }
    if (isPluginsChangedEvent(event) || isAccountsChangedEvent(event) || isSidecarStatusChangedEvent(event)) {
      void refresh();
    }
  });
  void refresh();

  return {
    isRpc: true,
    snapshot,
    loading,
    error,
    unsupported,
    disconnected,
    refresh,
    loadDetail,
    dispatch,
    disconnect: (provider) => {
      if (!client.plugins || disposed) return;
      void runMutation(null, async () => { await client.plugins!.accounts.disconnectProvider({ provider }); });
    },
    connectAccount: async (packId: string, input: ConnectAccountInput): Promise<ConnectAccountOutcome> => {
      const api = client.plugins;
      if (!api || disposed) return { ok: false, error: "Host unavailable" };
      const meta = metaByPackId.get(packId);
      const pluginKey = meta?.pluginKey ?? packId;
      const req = meta?.providers.find((p) => p.provider === input.provider);
      try {
        error.set(null);
        const res = await api.accounts.connect({
          provider: input.provider,
          label: input.label,
          method: req?.method ?? (input.method === "key" ? "api_key" : input.method),
          secret: input.secret,
          email: input.email,
          consumerKind: "plugin",
          consumerId: meta?.installId ?? pluginKey,
          projectCwd: resolveCwd(),
          domains: req?.domains,
          envKeys: req?.envKeys,
          delivery: req?.delivery,
        });
        if (!disposed) {
          await refresh();
          if (activeDetailPackId === packId) await loadDetail(packId);
        }
        return { ok: true, authorizationUrl: res.authorizationUrl };
      } catch (err) {
        return { ok: false, error: errorMessage(err, [input.secret]) };
      }
    },
    previewImport: async (input) => {
      const api = client.plugins;
      if (!api || disposed) throw new Error("Host unavailable");
      return api.preview({
        source: input.source,
        subPackage: input.subPackage || undefined,
        scope: input.scope ?? "project",
        projectCwd: resolveCwd(),
      });
    },
    installImport: async (input) => {
      const api = client.plugins;
      if (!api || disposed) throw new Error("Host unavailable");
      if (!input.previewDigest?.trim()) throw new Error("Missing preview digest");
      const res = await api.install({
        source: input.source,
        subPackage: input.subPackage || undefined,
        previewDigest: input.previewDigest.trim(),
        scope: input.scope ?? "project",
        projectCwd: resolveCwd(),
      });
      if (!disposed) await refresh();
      return { installId: res.installId, pluginKey: res.pluginKey };
    },
    pickLocalDirectory: async () => {
      const picker = client.workspace.pickProjectFolder ?? client.settings.pickExtensionFolder;
      return picker ? picker() : null;
    },
    readSkillDoc: async (packId, skillId) => {
      if (!client.plugins || disposed) return null;
      const res = await client.plugins.readSkillDoc({ pluginKey: metaByPackId.get(packId)?.pluginKey ?? packId, skillId });
      return res.content;
    },
    openSidecar: async (packId, viewId: Viewer, sessionId?: string): Promise<PluginsSidecarStatusDto | null> => {
      if (!client.plugins || disposed) return null;
      return client.plugins.openSidecar({ pluginKey: metaByPackId.get(packId)?.pluginKey ?? packId, viewId, cwd: resolveCwd(), sessionId });
    },
    stopSidecar: async (input) => {
      if (!client.plugins || disposed) return;
      await client.plugins.stopSidecar(input);
    },
    dispose: () => { disposed = true; unsubscribe(); },
  };
}
