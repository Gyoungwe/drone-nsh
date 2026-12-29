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
  return {
    id: packId,
    pluginKey: pack.pluginKey,
    scope: installed?.scope ?? prev?.scope ?? (pack.pluginKey.startsWith("builtin:") ? "global" : undefined),
    requiresAccount: pack.requiresAccount,
    accountStatus: installed?.availability.accountStatus ?? prev?.accountStatus,
    skillCount: installed?.skillCount ?? pack.skillCount,
    mcpCount: installed?.mcpCount ?? pack.mcpCount,
    viewCount: installed?.viewCount ?? pack.viewCount,
    sourceLabel: formatSourceLabel(installed?.sourceKey ?? pack.sourceKey, installed?.revision, packId, pack.sourceDisplay),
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
    promptItems: pack.promptItems ? [...pack.promptItems] : prev?.promptItems,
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
    scope: base?.scope ?? (detail.pluginKey.startsWith("builtin:") ? "global" : undefined),
    requiresAccount: Boolean(base?.requiresAccount || detail.providers.some((p) => p.required)),
    accountStatus: detail.availability.accountStatus,
    skillCount: detail.skills.length,
    mcpCount: detail.mcpServers.length,
    viewCount: detail.views.length,
    sourceLabel: formatSourceLabel(detail.sourceKey, detail.revision, id, detail.sourceDisplay),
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
    promptItems: detail.promptItems ? [...detail.promptItems] : base?.promptItems,
    commands: detail.commands.map((c) => ({ name: c.name, task: c.task })),
    skills: detail.skills.map((s) => ({
      id: s.id,
      name: s.name,
      nameEn: s.nameEn,
      description: s.description,
      descriptionEn: s.descriptionEn,
      summary: s.summary,
      enabled: s.enabled,
      hasScripts: s.hasScripts,
      readableDoc: s.readableDoc,
    })),
    providers: detail.providers.map((p) => ({
      provider: p.provider,
      displayName: p.displayName,
      domains: [...p.domains],
      method: mapAuthMethod(p.method),
      delivery: p.delivery,
      required: p.required,
      tokenFallback: p.tokenFallback,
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

function normalizeCwd(cwd: string | null | undefined): string {
  return (cwd ?? "").trim().replace(/\/+$/, "");
}

function grantPriority(g: GrantSummaryDto, activeCwd?: string): number {
  if (g.scope === "global") return 2;
  const target = normalizeCwd(activeCwd);
  if (target && normalizeCwd(g.projectCwd) === target) return 3;
  return 1;
}

function toGrant(g: GrantSummaryDto): Grant {
  return {
    accountId: g.accountId,
    scope: g.scope,
    projectCwd: g.projectCwd ?? null,
    paused: g.status === "paused_domain_drift" || g.status === "expired",
    driftDiff: g.driftDiff ?? null,
  };
}

export function applyDetailToHubState(
  prev: PluginHubState,
  packId: string,
  detail: PluginDetailDto,
  meta: PackRpcMeta,
  activeCwd?: string,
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
    const prevGrant = meta.grantsByProvider.get(g.provider);
    if (prevGrant && grantPriority(prevGrant, activeCwd) > grantPriority(g, activeCwd)) continue;
    meta.grantsByProvider.set(g.provider, g);
    grants[`${packId}/${g.provider}`] = toGrant(g);
  }
  return { ...prev, packs, accounts, grants };
}

export function mapGrantsRecord(
  grants: readonly GrantSummaryDto[],
  metaByPackId: Map<string, PackRpcMeta>,
  activeCwd?: string,
): Record<string, Grant> {
  const out: Record<string, Grant> = {};
  for (const meta of metaByPackId.values()) meta.grantsByProvider.clear();
  for (const g of grants) {
    if (g.status === "revoked") continue;
    for (const [packId, meta] of metaByPackId.entries()) {
      if (g.consumerId !== meta.installId && g.consumerId !== meta.pluginKey) continue;
      const prevGrant = meta.grantsByProvider.get(g.provider);
      if (prevGrant && grantPriority(prevGrant, activeCwd) > grantPriority(g, activeCwd)) continue;
      meta.grantsByProvider.set(g.provider, g);
      out[`${packId}/${g.provider}`] = toGrant(g);
    }
  }
  return out;
}
