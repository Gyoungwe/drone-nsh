import type {
  AccountsListResult,
  GrantSummaryDto,
  PluginCatalogPackDto,
  PluginDetailDto,
  PluginInstalledSummaryDto,
  PluginProviderRequirementDto,
} from "../../../client/protocol.generated";
import type {
  Account,
  Grant,
  PackMcpServer,
  PackProviderAccount,
  PackUiView,
  PluginHubState,
  SciencePackDetail,
  Viewer,
} from "./types";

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

function toViewer(id: string): Viewer {
  return id === "dataset" ? "dataset" : "citations";
}

export function mapCatalogPack(
  pack: PluginCatalogPackDto,
  installed: PluginInstalledSummaryDto | undefined,
  prev: SciencePackDetail | undefined,
): SciencePackDetail {
  const fallbackViews: PackUiView[] = pack.viewCount > 0
    ? [pack.packId === "compute"
      ? { id: "dataset", name: "Curated Dataset Viewer", owner: pack.packId }
      : { id: "citations", name: "Citations Viewer", owner: pack.packId }]
    : [];
  return {
    id: pack.packId || pack.pluginKey,
    pluginKey: pack.pluginKey,
    requiresAccount: pack.requiresAccount,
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
    views: prev?.views ?? fallbackViews,
  };
}

export function mergeDetailIntoPack(base: SciencePackDetail | undefined, detail: PluginDetailDto): SciencePackDetail {
  const id = base?.id ?? detail.pluginKey;
  const views: PackUiView[] = detail.views.map((v) => ({
    id: toViewer(v.id),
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
    skills: detail.skills.map((s) => ({
      id: s.id,
      enabled: s.enabled,
      hasScripts: s.hasScripts,
      readableDoc: s.readableDoc,
    })),
    providers: detail.providers.map((p) => ({
      provider: p.provider,
      domains: [...p.domains],
      method: mapAuthMethod(p.method),
      required: p.required,
      keyGuideUrl: p.keyGuideUrl,
    })),
    servers,
    permissions: detail.permissions.map((r) => ({ id: r.ruleId, label: r.label, scope: r.scope })),
    views,
  };
}

export function mapAccountsRecord(res: AccountsListResult): Record<string, Account[]> {
  const out: Record<string, Account[]> = {};
  for (const a of res.accounts) {
    const label = a.maskedHint ? `${a.label} · ${a.maskedHint}` : a.label;
    (out[a.provider] ??= []).push({ id: a.accountId, label: [label, label] });
  }
  return out;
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
