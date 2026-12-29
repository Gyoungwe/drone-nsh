import { signal } from "nsh";
import {
  isAccountsChangedEvent,
  isMethodMissingError,
  isPluginsChangedEvent,
  isSidecarStatusChangedEvent,
  type DroneClient,
} from "../../../client";
import type { PluginInstalledSummaryDto, PluginsSidecarStatusDto } from "../../../client/protocol.generated";
import { droneToast } from "../../../primitives/ToastHost";
import { isScienceSkillsOfflineError, isScienceSkillsOfflinePreview, sanitizePluginError } from "./plugin-security";
import {
  applyDetailToHubState,
  EMPTY_HUB_STATE,
  mapAccountsRecord,
  mapCatalogPack,
  mapGrantsRecord,
  resolveActionMeta,
  titleForHubErrorKind,
  type HubErrorKind,
  type PackRpcMeta,
} from "./rpc-hub-mappers";
import { createRpcHubUpdatesController } from "./rpc-hub-updates";
import { copy } from "./strings-plugins";
import type {
  ConnectAccountInput,
  ConnectAccountOutcome,
  PackAction,
  PluginHubDataSource,
  PluginHubState,
  SciencePackDetail,
  Viewer,
} from "./types";

const errorMessage = (err: unknown, secrets: readonly (string | undefined)[] = []): string =>
  isScienceSkillsOfflineError(err) ? copy("offlineInstallBlocked") : sanitizePluginError(err, "Request failed", secrets);

export function createRpcPluginHubDataSource(
  client: DroneClient,
  activeProjectCwd?: string | (() => string | undefined),
): PluginHubDataSource {
  const snapshot = signal<PluginHubState>(EMPTY_HUB_STATE);
  const loading = signal(false);
  const error = signal<string | null>(null);
  const errorTitle = signal<string | null>(null);
  const busyKeys = signal<ReadonlySet<string>>(new Set());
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
  const resolveAccountScope = (packId: string, explicit?: "global" | "project"): "global" | "project" =>
    explicit ?? (snapshot().packs.find((p) => p.id === packId)?.scope === "project" ? "project" : "global");

  const setBusy = (key: string, active: boolean) => {
    busyKeys.update((prev) => {
      if (active === prev.has(key)) return prev;
      const next = new Set(prev);
      if (active) next.add(key);
      else next.delete(key);
      return next;
    });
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
    refreshEpoch += 1;
    detailEpoch += 1;
    loading.set(false);
    disconnected.set(true);
    clearAllGrants();
  };

  const handleError = (err: unknown, kind: HubErrorKind, packIdForGrantReset?: string) => {
    if (isMethodMissingError(err)) {
      unsupported.set(true);
      error.set(null);
      errorTitle.set(null);
      return;
    }
    if (kind === "load" || kind === "auth" || kind === "resign") {
      if (packIdForGrantReset) clearPackGrants(packIdForGrantReset);
      else clearAllGrants();
    }
    errorTitle.set(titleForHubErrorKind(kind));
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
      snapshot.update((prev) => applyDetailToHubState(prev, packId, detail, nextMeta, resolveCwd()));
    } catch (err) {
      if (!disposed && epoch === detailEpoch) handleError(err, "load", packId);
    }
  };

  const refresh = async () => {
    const api = client.plugins;
    if (!api || disposed) return;
    const epoch = ++refreshEpoch;
    detailEpoch += 1;
    const cwd = resolveCwd();
    if (cwd !== lastRefreshCwd) { lastRefreshCwd = cwd; clearAllGrants(); }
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
      errorTitle.set(null);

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
        grants: mapGrantsRecord(accountsRes.grants, metaByPackId, cwd),
      });
      if (activeDetailPackId) void loadDetail(activeDetailPackId);
    } catch (err) {
      if (!disposed && epoch === refreshEpoch) handleError(err, "load");
    } finally {
      if (!disposed && epoch === refreshEpoch) loading.set(false);
    }
  };

  const runMutation = async (packId: string | null, busyKey: string, kind: HubErrorKind, fn: () => Promise<void>) => {
    if (busyKeys().has(busyKey)) return;
    setBusy(busyKey, true);
    try {
      error.set(null);
      errorTitle.set(null);
      await fn();
      if (disposed) return;
      await refresh();
      if (packId && activeDetailPackId === packId) await loadDetail(packId);
    } catch (err) {
      if (!disposed) handleError(err, kind, packId ?? undefined);
    } finally {
      setBusy(busyKey, false);
    }
  };

  const connectAccountInternal = async (packId: string, input: ConnectAccountInput): Promise<ConnectAccountOutcome> => {
    const api = client.plugins;
    if (!api || disposed) return { ok: false, error: "Host unavailable" };
    const meta = metaByPackId.get(packId);
    const pluginKey = meta?.pluginKey ?? packId;
    const req = meta?.providers.find((p) => p.provider === input.provider);
    const busyKey = `auth:${packId}:${input.provider}`;
    if (busyKeys().has(busyKey)) return { ok: false, error: "Request already in progress" };
    setBusy(busyKey, true);
    try {
      error.set(null);
      errorTitle.set(null);
      const resolvedScope = resolveAccountScope(packId, input.scope);
      const res = await api.accounts.connect({
        provider: input.provider,
        label: input.label,
        method: input.method === "key" && input.secret ? "api_key" : (req?.method ?? (input.method === "key" ? "api_key" : input.method)),
        secret: input.secret,
        email: input.email,
        consumerKind: "plugin",
        consumerId: pluginKey,
        scope: resolvedScope,
        projectCwd: resolvedScope === "project" ? resolveCwd() : undefined,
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
    } finally {
      setBusy(busyKey, false);
    }
  };

  const dispatch = (packId: string, action: PackAction) => {
    const api = client.plugins;
    if (!api || disposed) return;
    if (action.type === "addAccount") {
      void connectAccountInternal(packId, {
        provider: action.provider,
        method: action.email ? "email" : "key",
        secret: action.secret,
        email: action.email,
        label: action.label,
        scope: action.scope,
      }).then((res) => {
        if (!res.ok && !disposed) {
          errorTitle.set(titleForHubErrorKind("auth"));
          error.set(res.error ?? copy("actionErrorAuth"));
        }
      });
      return;
    }
    const meta = metaByPackId.get(packId);
    const pluginKey = meta?.pluginKey ?? packId;
    const installId = meta?.installId;
    const cwd = resolveCwd();
    const { busyKey, errorKind } = resolveActionMeta(packId, action);
    void runMutation(packId, busyKey, errorKind, async () => {
      if (action.type === "install") {
        if (action.installed) {
          const preview = await api.preview({ source: pluginKey, projectCwd: cwd });
          if (isScienceSkillsOfflinePreview(preview)) throw new Error(copy("offlineInstallBlocked"));
          if (preview.blocked) throw new Error(preview.risks[0]?.message ?? copy("previewBlocked"));
          await api.install({ source: pluginKey, previewDigest: preview.previewDigest, projectCwd: cwd });
        } else {
          if (!installId) throw new Error(copy("actionErrorRemove"));
          await api.remove({ installId });
          clearPackGrants(packId);
          try { await api.stopSidecar({ pluginKey }); } catch { /* Best-effort sidecar cleanup on uninstall. */ }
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
        if (action.accountId) {
          const resolvedScope = resolveAccountScope(packId, action.scope);
          await api.accounts.switch({
            provider: action.provider, accountId: action.accountId, consumerKind: "plugin", consumerId: pluginKey,
            scope: resolvedScope, projectCwd: resolvedScope === "project" ? cwd : undefined,
          });
          if (!disposed && action.upgradeFeedback && resolvedScope === "global") {
            droneToast.push({ title: copy("scopeUpgradedToast"), tone: "success" });
          }
        } else {
          const grant = meta?.grantsByProvider.get(action.provider);
          await api.accounts.revoke({ grantId: grant?.grantId, provider: action.provider, consumerId: pluginKey, projectCwd: cwd });
        }
      } else if (action.type === "sign") {
        const grant = meta?.grantsByProvider.get(action.provider);
        const nextDomainsHash = grant?.driftDiff?.nextDomainsHash?.trim();
        // Fail-closed: never send empty/undefined or stale old domainsHash to accounts.resign.
        if (!grant || !nextDomainsHash) {
          throw new Error(copy("resignMissingHash"));
        }
        await api.accounts.resign({
          grantId: grant.grantId, expectedDomainsHash: nextDomainsHash, revision: grant.revision,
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
  const updatesCtrl = createRpcHubUpdatesController({
    client, metaByPackId, resolveCwd, isDisposed: () => disposed, setBusy,
    onUpdated: async (packId) => { await refresh(); if (activeDetailPackId === packId) await loadDetail(packId); },
  });
  void refresh();

  return {
    isRpc: true, client, activeProjectCwd: resolveCwd, snapshot, loading, error, errorTitle,
    isBusy: (key: string) => busyKeys().has(key),
    unsupported, disconnected, refresh, loadDetail, dispatch,
    updates: updatesCtrl.updates, checkingUpdates: updatesCtrl.checkingUpdates,
    checkUpdates: updatesCtrl.checkUpdates, previewUpdate: updatesCtrl.previewUpdate, applyUpdate: updatesCtrl.applyUpdate,
    disconnect: (provider) => {
      if (!client.plugins || disposed) return;
      void runMutation(null, `disconnect:${provider}`, "auth", async () => {
        await client.plugins!.accounts.disconnectProvider({ provider });
      });
    },
    connectAccount: connectAccountInternal,
    previewImport: async (input) => {
      if (!client.plugins || disposed) throw new Error("Host unavailable");
      const res = await client.plugins.preview({
        source: input.source, subPackage: input.subPackage || undefined, scope: input.scope ?? "project", projectCwd: resolveCwd(),
      });
      return isScienceSkillsOfflinePreview(res) ? { ...res, blocked: true } : res;
    },
    installImport: async (input) => {
      if (!client.plugins || disposed) throw new Error("Host unavailable");
      if (!input.previewDigest?.trim()) throw new Error("Missing preview digest");
      const res = await client.plugins.install({
        source: input.source, subPackage: input.subPackage || undefined, previewDigest: input.previewDigest.trim(), scope: input.scope ?? "project", projectCwd: resolveCwd(),
      });
      if (!disposed) await refresh();
      const extra = res as unknown as {
        readonly reloaded?: boolean;
        readonly pendingReload?: boolean;
        readonly reloadError?: string;
      };
      return {
        installId: res.installId,
        pluginKey: res.pluginKey,
        ...(extra.reloaded !== undefined ? { reloaded: extra.reloaded } : {}),
        ...(extra.pendingReload !== undefined ? { pendingReload: extra.pendingReload } : {}),
        ...(extra.reloadError ? { reloadError: extra.reloadError } : {}),
      };
    },
    pickLocalDirectory: async () => (client.workspace.pickProjectFolder ?? client.settings.pickExtensionFolder)?.() ?? null,
    readSkillDoc: async (packId, skillId) => {
      if (!client.plugins || disposed) return null;
      return (await client.plugins.readSkillDoc({ pluginKey: metaByPackId.get(packId)?.pluginKey ?? packId, skillId })).content;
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
