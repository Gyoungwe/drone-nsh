import type {
  AccountSummaryDto,
  AccountsListResult,
  GrantSummaryDto,
  PluginCatalogPackDto,
  PluginDetailDto,
  PluginInstalledSummaryDto,
  PluginProviderRequirementDto,
} from "../../../client/protocol.generated";
import { copy } from "./strings-plugins";
import type {
  Account,
  Grant,
  PackAction,
  PackMcpServer,
  PackProviderAccount,
  PackUiView,
  PluginHubState,
  SciencePackDetail,
} from "./types";

export type HubErrorKind = "load" | "install" | "remove" | "auth" | "resign" | "refresh" | "permission" | "skill";

export function titleForHubErrorKind(kind: HubErrorKind): string {
  switch (kind) {
    case "install": return copy("actionErrorInstall");
    case "remove": return copy("actionErrorRemove");
    case "auth": return copy("actionErrorAuth");
    case "resign": return copy("actionErrorResign");
    case "refresh": return copy("actionErrorRefresh");
    case "permission": return copy("actionErrorPermission");
    case "skill": return copy("actionErrorSkill");
    default: return copy("rpcLoadFailed");
  }
}

export function resolveActionMeta(packId: string, action: PackAction): { readonly busyKey: string; readonly errorKind: HubErrorKind } {
  switch (action.type) {
    case "install": return { busyKey: `install:${packId}`, errorKind: action.installed ? "install" : "remove" };
    case "skill": return { busyKey: `skill:${packId}:${action.id}`, errorKind: "skill" };
    case "refresh": return { busyKey: `refresh:${packId}:${action.id}`, errorKind: "refresh" };
    case "revoke": return { busyKey: `revoke:${packId}:${action.id ?? "all"}`, errorKind: "permission" };
    case "sign": return { busyKey: `sign:${packId}:${action.provider}`, errorKind: "resign" };
    case "switch":
    case "addAccount": return { busyKey: `auth:${packId}:${action.provider}`, errorKind: "auth" };
  }
}

export interface PackRpcMeta {
  readonly pluginKey: string;
  installId?: string;
  permissionsMtimeMs: number;
  providers: readonly PluginProviderRequirementDto[];
  grantsByProvider: Map<string, GrantSummaryDto>;
}

export const EMPTY_HUB_STATE: PluginHubState = {
  packs: [],
  accounts: {},
  grants: {},
};

function mapAuthMethod(method: PluginProviderRequirementDto["method"]): PackProviderAccount["method"] {
  return method === "oauth" ? "oauth" : method === "email" ? "email" : "key";
}

function formatSourceLabel(
  sourceKey: string | undefined,
  revision: string | undefined,
  packId?: string,
  sourceDisplay?: string,
): string {
  const cleanDisplay = sourceDisplay?.trim();
  if (cleanDisplay) return cleanDisplay;
  const cleanKey = (sourceKey ?? "").trim();
  const shortRev = revision?.trim() ? revision.trim().slice(0, 8) : "";
  const isBuiltin = !cleanKey || cleanKey === "builtin" || cleanKey.startsWith("drone-builtin://");
  if (isBuiltin) {
    const isConnectors =
      packId === "workspace" ||
      packId === "connectors" ||
      cleanKey === "drone-builtin://connectors" ||
      cleanKey === "drone-builtin://workspace";
    if (isConnectors) return "MIT · Zotero / GitHub";
    return shortRev ? `science-skills @ ${shortRev}` : "science-skills";
  }
  return shortRev ? `${cleanKey} @ ${shortRev}` : cleanKey;
}

export function mapCatalogPack(
  pack: PluginCatalogPackDto,
  installed: PluginInstalledSummaryDto | undefined,
  prev: SciencePackDetail | undefined,
): SciencePackDetail {
  const packId = pack.packId || pack.pluginKey;
  const sourceDisplay =
    (installed as (PluginInstalledSummaryDto & { readonly sourceDisplay?: string }) | undefined)?.sourceDisplay ??
    (pack as PluginCatalogPackDto & { readonly sourceDisplay?: string }).sourceDisplay;
  return {
    id: packId,
    pluginKey: pack.pluginKey,
    requiresAccount: pack.requiresAccount,
    accountStatus: installed?.availability.accountStatus ?? prev?.accountStatus,
    skillCount: installed?.skillCount ?? pack.skillCount,
    mcpCount: installed?.mcpCount ?? pack.mcpCount,
    viewCount: installed?.viewCount ?? pack.viewCount,
    sourceLabel: formatSourceLabel(installed?.sourceKey ?? pack.sourceKey, installed?.revision, packId, sourceDisplay),
    icon: pack.iconIndex,
    name: pack.name,
    category: pack.category,
    description: pack.description,
    sources: pack.sourcesSummary,
    version: installed?.version ?? pack.version,
    license: installed?.license ?? pack.license,
    installed: Boolean(installed ?? pack.installed),
    recent: prev?.recent ?? false,
    prompts: [...pack.prompts],
    commands: pack.commands.map((c) => ({ name: c.name, task: c.task })),
    skills: prev?.skills ?? [],
    providers: prev?.providers ?? [],
    servers: prev?.servers ?? [],
    permissions: prev?.permissions ?? [],
    views: prev?.views ?? [],
  };
}

export function mergeDetailIntoPack(base: SciencePackDetail | undefined, detail: PluginDetailDto): SciencePackDetail {
  const id = base?.id ?? detail.pluginKey;
  const views: PackUiView[] = detail.views.map((v) => ({
    id: v.id,
    name: v.name,
    owner: v.ownerPluginKey === detail.pluginKey ? id : v.ownerPluginKey,
  }));
  const servers: PackMcpServer[] = detail.mcpServers.map((m) => ({
    id: m.id,
    tools: [...(m.tools ?? [])],
    refreshed: m.state === "running" || m.toolsLoaded,
    provider: m.provider,
    transport: m.transport,
    exposure: m.exposure,
    state: m.state,
    error: m.error,
  }));
  return {
    id,
    pluginKey: detail.pluginKey,
    requiresAccount: detail.providers.some((p) => p.required),
    accountStatus: detail.availability.accountStatus,
    skillCount: detail.skills.length,
    mcpCount: detail.mcpServers.length,
    viewCount: detail.views.length,
    sourceLabel: formatSourceLabel(
      detail.sourceKey,
      detail.revision,
      id,
      (detail as PluginDetailDto & { readonly sourceDisplay?: string }).sourceDisplay,
    ),
    icon: base?.icon ?? 0,
    name: detail.name,
    category: detail.category,
    description: detail.description,
    sources: detail.sourcesSummary,
    version: detail.version,
    license: detail.license,
    installed: detail.availability.installed,
    recent: base?.recent ?? false,
    prompts: [...detail.prompts],
    commands: detail.commands.map((c) => ({ name: c.name, task: c.task })),
    skills: detail.skills.map((s) => {
      const ext = s as typeof s & { readonly nameEn?: string; readonly descriptionEn?: string; readonly summaryEn?: string };
      return {
        id: s.id,
        name: s.name,
        nameEn: ext.nameEn,
        description: s.description,
        descriptionEn: ext.descriptionEn,
        summary: s.summary,
        summaryEn: ext.summaryEn,
        enabled: s.enabled,
        hasScripts: s.hasScripts,
        readableDoc: s.readableDoc,
      };
    }),
    providers: detail.providers.map((p) => ({
      provider: p.provider,
      displayName: p.displayName,
      domains: [...p.domains],
      method: mapAuthMethod(p.method),
      delivery: p.delivery,
      required: p.required,
      keyGuideUrl: p.keyGuideUrl,
      privacyNote: p.privacyNote,
    })),
    servers,
    permissions: detail.permissions.map((r) => ({ id: r.ruleId, label: r.label, scope: r.scope })),
    views,
  };
}

export function mergeAccountsIntoRecord(
  base: Record<string, Account[]>,
  incoming: readonly AccountSummaryDto[],
): Record<string, Account[]> {
  const out: Record<string, Account[]> = { ...base };
  for (const a of incoming) {
    const list = [...(out[a.provider] ?? [])];
    if (!list.some((item) => item.id === a.accountId)) {
      const label = a.maskedHint ? `${a.label} · ${a.maskedHint}` : a.label;
      list.push({ id: a.accountId, label: [label, label] });
    }
    out[a.provider] = list;
  }
  return out;
}

export function mapAccountsRecord(res: AccountsListResult): Record<string, Account[]> {
  return mergeAccountsIntoRecord({}, res.accounts);
}

export function applyDetailToHubState(
  prev: PluginHubState,
  packId: string,
  detail: PluginDetailDto,
  meta: PackRpcMeta,
): PluginHubState {
  const existing = prev.packs.find((p) => p.id === packId);
  const merged = mergeDetailIntoPack(existing, detail);
  const packs = existing ? prev.packs.map((p) => (p.id === packId ? merged : p)) : [...prev.packs, merged];
  const accounts = mergeAccountsIntoRecord(prev.accounts, detail.accounts);
  const grants = { ...prev.grants };
  const prefix = `${packId}/`;
  for (const k of Object.keys(grants)) {
    if (k.startsWith(prefix)) delete grants[k];
  }
  meta.grantsByProvider.clear();
  for (const g of detail.grants) {
    if (g.status === "revoked") continue;
    meta.grantsByProvider.set(g.provider, g);
    grants[`${packId}/${g.provider}`] = {
      accountId: g.accountId,
      paused: g.status === "paused_domain_drift" || g.status === "expired",
      driftDiff: g.driftDiff ?? null,
    };
  }
  return { ...prev, packs, accounts, grants };
}

export function mapGrantsRecord(
  grants: readonly GrantSummaryDto[],
  metaByPackId: Map<string, PackRpcMeta>,
): Record<string, Grant> {
  const out: Record<string, Grant> = {};
  for (const meta of metaByPackId.values()) meta.grantsByProvider.clear();
  for (const g of grants) {
    if (g.status === "revoked") continue;
    for (const [packId, meta] of metaByPackId.entries()) {
      if (g.consumerId !== meta.installId && g.consumerId !== meta.pluginKey) continue;
      meta.grantsByProvider.set(g.provider, g);
      out[`${packId}/${g.provider}`] = {
        accountId: g.accountId,
        paused: g.status === "paused_domain_drift" || g.status === "expired",
        driftDiff: g.driftDiff ?? null,
      };
    }
  }
  return out;
}
