import { host, mount, signal, Text, View } from "nsh";
import type { DroneClient, DroneEvent } from "../../../../src/client";
import type {
  AccountSummaryDto,
  AccountsConnectInput,
  AccountsSwitchInput,
  GrantSummaryDto,
  PluginCatalogPackDto,
  PluginDetailDto,
  PluginInstalledSummaryDto,
} from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { ToastHost } from "../../../../src/primitives/ToastHost";
import { ResourceLibraryScreen } from "../../../../src/screens/settings/ResourceLibraryScreen";
import { applyHarnessTheme } from "../../shared/dark-palette";

const CURRENT_CWD = "/Users/researcher/Projects/水陆梯度昆虫基因组";
const OTHER_CWD = "/Users/researcher/Downloads/旌蛉文章";

const params = (host.params ?? {}) as { theme?: string; packScope?: "global" | "project"; screenshot?: boolean };
setLanguage("zh");
applyHarnessTheme(params.theme === "dark" ? "dark" : "light");

const packScope: "global" | "project" = params.packScope === "project" ? "project" : "global";
const listeners = new Set<(e: DroneEvent) => void>();
const connectLog = signal<string>("");
const switchLog = signal<string>("");

const catalogPacks: PluginCatalogPackDto[] = [
  {
    packId: "literature",
    pluginKey: "builtin:literature",
    sourceKey: "google-deepmind/science-skills",
    name: ["文献检索与引文核验", "Literature Search & Citation Audit"],
    category: ["文献与引用", "Literature"],
    description: ["检索 OpenAlex 与 PubMed 文献并核验稿件引文。", "Search OpenAlex & PubMed and audit manuscript citations."],
    version: "1.2.0",
    license: "Apache-2.0",
    iconIndex: 0,
    sourcesSummary: "OpenAlex · PubMed · Europe PMC",
    prompts: [["检索近三年相关文献", "Search recent papers"]],
    commands: [{ name: "/papers", task: ["多库文献检索", "Literature search"] }],
    skillCount: 5,
    mcpCount: 1,
    viewCount: 1,
    requiresAccount: false,
    installed: true,
    installId: "inst-literature",
  },
];

let accounts: AccountSummaryDto[] = [
  { accountId: "acc-oa-1", provider: "OpenAlex", label: "课题组 OpenAlex", maskedHint: "•••• 9104", method: "api_key", createdAt: "2026-12-28T00:00:00Z" },
  { accountId: "acc-ncbi-1", provider: "NCBI", label: "课题组 NCBI", maskedHint: "•••• 4821", method: "api_key", createdAt: "2026-12-28T00:00:00Z" },
];

let grants: GrantSummaryDto[] = [
  {
    grantId: "gr-oa-legacy",
    accountId: "acc-oa-1",
    provider: "OpenAlex",
    consumerKind: "plugin",
    consumerId: "builtin:literature",
    scope: "project",
    projectCwd: OTHER_CWD,
    domains: ["api.openalex.org"],
    domainsHash: "sha256:oa-v1",
    delivery: "env",
    envKeys: ["OPENALEX_API_KEY"],
    revision: "rev-1",
    status: "active",
    grantedAt: "2026-12-28T00:00:00Z",
  },
  {
    grantId: "gr-ncbi-legacy",
    accountId: "acc-ncbi-1",
    provider: "NCBI",
    consumerKind: "plugin",
    consumerId: "builtin:literature",
    scope: "project",
    projectCwd: CURRENT_CWD,
    domains: ["eutils.ncbi.nlm.nih.gov"],
    domainsHash: "sha256:ncbi-v1",
    delivery: "env",
    envKeys: ["NCBI_API_KEY"],
    revision: "rev-1",
    status: "active",
    grantedAt: "2026-12-28T00:00:00Z",
  },
];

const installedItems = (): PluginInstalledSummaryDto[] => [{
  installId: "inst-literature", pluginKey: "builtin:literature", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
  name: catalogPacks[0]!.name, category: catalogPacks[0]!.category, description: catalogPacks[0]!.description,
  version: "1.2.0", license: "Apache-2.0", revision: "370f8f33", scope: packScope, enabled: true,
  installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
  availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
  skillCount: 5, mcpCount: 1, viewCount: 1,
}];

const detail = (): PluginDetailDto => ({
  pluginKey: "builtin:literature", sourceKey: "google-deepmind/science-skills", installId: "inst-literature", revision: "370f8f33",
  name: catalogPacks[0]!.name, category: catalogPacks[0]!.category, description: catalogPacks[0]!.description,
  version: "1.2.0", license: "Apache-2.0", sourcesSummary: catalogPacks[0]!.sourcesSummary,
  availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
  prompts: catalogPacks[0]!.prompts, commands: catalogPacks[0]!.commands,
  providers: [
    { provider: "OpenAlex", displayName: ["OpenAlex 开放文献库", "OpenAlex"], domains: ["api.openalex.org"], method: "api_key", delivery: "env", envKeys: ["OPENALEX_API_KEY"], required: false },
    { provider: "NCBI", displayName: ["NCBI PubMed", "NCBI PubMed"], domains: ["eutils.ncbi.nlm.nih.gov"], method: "api_key", delivery: "env", envKeys: ["NCBI_API_KEY"], required: false },
  ],
  accounts, grants, skills: [], mcpServers: [], permissions: [], permissionsMtimeMs: 1000, views: [],
});

const revision = signal(1);
const client = {
  events: { subscribe: (fn: (e: DroneEvent) => void) => { listeners.add(fn); return () => listeners.delete(fn); } },
  workspace: {},
  settings: {},
  plugins: {
    catalog: async () => ({ catalogRevision: "rev-1", packs: catalogPacks }),
    list: async () => ({ revision: revision(), items: installedItems(), looseComponentCount: 0, summary: { total: 1, ready: 1, needsAttention: 0, disabled: 0 } }),
    getDetail: async () => detail(),
    accounts: {
      list: async () => ({ revision: revision(), accounts, grants }),
      connect: async (input: AccountsConnectInput) => {
        connectLog.set(JSON.stringify({ provider: input.provider, scope: input.scope, projectCwd: input.projectCwd ?? null }));
        const acc: AccountSummaryDto = {
          accountId: `acc-${accounts.length + 1}`, provider: input.provider, label: input.label ?? input.provider,
          maskedHint: "•••• 2026", method: input.method, createdAt: "2026-12-29T00:00:00Z",
        };
        accounts = [...accounts, acc];
        const grant: GrantSummaryDto = {
          grantId: `gr-${grants.length + 1}`, accountId: acc.accountId, provider: input.provider,
          consumerKind: input.consumerKind ?? "plugin", consumerId: input.consumerId ?? "builtin:literature",
          scope: input.scope ?? "global", projectCwd: input.scope === "project" ? (input.projectCwd ?? CURRENT_CWD) : null,
          domains: input.domains ?? [], domainsHash: "sha256:new", delivery: input.delivery ?? "env",
          envKeys: input.envKeys ?? [], revision: "rev-2", status: "active", grantedAt: "2026-12-29T00:00:00Z",
        };
        grants = [...grants.filter((g) => !(g.consumerId === grant.consumerId && g.provider === grant.provider)), grant];
        return { ok: true as const, account: acc, grant };
      },
      switch: async (input: AccountsSwitchInput) => {
        switchLog.set(JSON.stringify({ provider: input.provider, accountId: input.accountId, consumerId: input.consumerId, scope: input.scope, projectCwd: input.projectCwd ?? null }));
        const updated: GrantSummaryDto = {
          grantId: `gr-sw-${input.provider}`, accountId: input.accountId, provider: input.provider,
          consumerKind: input.consumerKind, consumerId: input.consumerId,
          scope: input.scope ?? "global", projectCwd: input.scope === "project" ? (input.projectCwd ?? CURRENT_CWD) : null,
          domains: input.provider === "OpenAlex" ? ["api.openalex.org"] : ["eutils.ncbi.nlm.nih.gov"],
          domainsHash: "sha256:upgraded", delivery: "env",
          envKeys: input.provider === "OpenAlex" ? ["OPENALEX_API_KEY"] : ["NCBI_API_KEY"],
          revision: "rev-3", status: "active", grantedAt: "2026-12-29T00:00:00Z",
        };
        grants = [...grants.filter((g) => !(g.consumerId === input.consumerId && g.provider === input.provider)), updated];
        return { ok: true as const, grant: updated, generation: 2 };
      },
      revoke: async () => ({ ok: true as const, revokedGrantIds: [] }),
      resign: async () => ({ ok: true as const, grant: grants[0]! }),
      disconnectProvider: async (input: { provider: string }) => ({ ok: true as const, provider: input.provider, removedAccountIds: [], revokedGrantIds: [], remoteRevokeStatus: "not_applicable" as const }),
    },
  },
} as unknown as DroneClient;

mount(() => (
  <View style={{ flex: 1 }}>
    <ResourceLibraryScreen initialHubView="installed" client={client} connectionState="connected" activeProjectCwd={CURRENT_CWD} />
    <If when={!params.screenshot}>
      <View style={{ flexDirection: "row", height: 1, overflow: "hidden" }}>
        <Text testID="connect-log">{connectLog()}</Text>
        <Text testID="switch-log">{switchLog()}</Text>
      </View>
    </If>
    <ToastHost />
  </View>
));
