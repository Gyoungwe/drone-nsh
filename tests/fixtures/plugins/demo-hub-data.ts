/** @internal test-only fixture — never import from production code. */
import { signal } from "nsh";
import { catalog } from "./catalog";
import type {
  Account, Grant, PackMcpServer, PackProviderAccount, PackUiView, PluginHubDataSource,
  PluginHubState, SciencePackDetail,
} from "../../../src/screens/settings/plugins/types";

const ncbi = ["eutils.ncbi.nlm.nih.gov", "api.ncbi.nlm.nih.gov", "pmc.ncbi.nlm.nih.gov"];
function service(provider: string, domains: string[], required = false,
  method: PackProviderAccount["method"] = "key"): PackProviderAccount {
  return { provider, domains, required, method };
}
const providers: Record<string, PackProviderAccount[]> = {
  literature: [
    { ...service("NCBI", ncbi), keyGuideUrl: "https://account.ncbi.nlm.nih.gov/settings/" },
    { ...service("OpenAlex", ["api.openalex.org", "content.openalex.org"]), keyGuideUrl: "https://openalex.org/settings/api" },
  ],
  genomics: [
    { ...service("AlphaGenome", ["gdmscience.googleapis.com"], true), keyGuideUrl: "https://deepmind.google.com/science/alphagenome" },
    { ...service("NCBI", ncbi), keyGuideUrl: "https://account.ncbi.nlm.nih.gov/settings/" },
  ],
  clinical: [{ ...service("openFDA", ["api.fda.gov"]), keyGuideUrl: "https://open.fda.gov/apis/authentication/" }],
  workspace: [
    { ...service("Zotero", ["api.zotero.org"], true), keyGuideUrl: "https://www.zotero.org/settings/keys" },
    service("GitHub", ["api.githubcopilot.com"], true, "oauth"),
    service("Notion", ["mcp.notion.com"], true, "oauth"),
    service("Drive", ["drivemcp.googleapis.com"], true, "oauth"),
  ],
  compute: [
    { ...service("NCBI", [ncbi[0]!]), keyGuideUrl: "https://account.ncbi.nlm.nih.gov/settings/" },
    service("EBI", ["www.ebi.ac.uk"], false, "email"),
  ],
};
const citations: PackUiView = { id: "citations", name: "Citations Viewer", owner: "literature" };
const dataset: PackUiView = { id: "dataset", name: "Curated Dataset Viewer", owner: "compute" };
function server(id: string, tools: string[], provider?: string): PackMcpServer {
  return { id, tools, provider, refreshed: false };
}
const servers: Record<string, PackMcpServer[]> = {
  literature: [server("citations_viewer", ["load_audit", "get_state"])],
  compute: [server("curated_dataset_viewer", ["open_run", "get_progress", "get_state", "update_run", "clear_run", "set_view"])],
  workspace: [
    server("zotero-mcp", ["search_items", "get_item"], "Zotero"),
    server("github-remote", ["get_file_contents", "list_releases"], "GitHub"),
    server("notion-remote", ["search", "fetch"], "Notion"),
    server("google-drive-remote", ["list_files", "get_file"], "Drive"),
  ],
};

function sampleState(): PluginHubState {
  const packs = catalog.map(({ skills, ...pack }, icon): SciencePackDetail => ({
    ...pack, icon, version: "1.0.0", license: pack.id === "workspace" ? "MIT" : "Apache-2.0",
    installed: ["literature", "genomics", "compute", "workspace"].includes(pack.id),
    recent: ["literature", "compute"].includes(pack.id),
    providers: providers[pack.id] ?? [], servers: servers[pack.id] ?? [],
    views: pack.id === "clinical" ? [citations, dataset] :
      ["literature", "workspace"].includes(pack.id) ? [citations] : [dataset],
    skills: skills.map(id => ({ id, enabled: true, readableDoc: true })),
    permissions: [
      { id: "read", label: ["读取选定的项目文件", "Read selected project files"], scope: "exclusive" },
      { id: "report", label: ["生成审阅副本", "Create review copies"], scope: "exclusive" },
      { id: "public", label: ["检索公开索引", "Search public indexes"], scope: "shared" },
      { id: "vault", label: ["禁止读取凭据库", "Block credential store access"], scope: "system" },
    ],
  }));
  const accounts: Record<string, Account[]> = {};
  for (const pack of packs) for (const { provider } of pack.providers) {
    accounts[provider] = [
      { id: "lab", label: ["课题组 · •••• 4821", "Lab · •••• 4821"] },
      { id: "personal", label: ["个人 · •••• 0176", "Personal · •••• 0176"] },
    ];
  }
  return {
    packs, accounts,
    grants: {
      "literature/NCBI": { accountId: "lab", paused: false },
      "genomics/NCBI": { accountId: "personal", paused: false },
      "genomics/AlphaGenome": {
        accountId: "lab",
        paused: true,
        driftDiff: {
          addedDomains: ["batch.gdmscience.googleapis.com"],
          removedDomains: [],
          addedEnvKeys: [],
          removedEnvKeys: [],
          previousDomainsHash: "sha256:old",
          nextDomainsHash: "sha256:new",
        },
      },
      "compute/NCBI": { accountId: "lab", paused: false },
      "workspace/Zotero": { accountId: "personal", paused: false },
    },
  };
}

export function mockHubData(): PluginHubDataSource {
  const snapshot = signal(sampleState());
  let sequence = 0;
  return {
    snapshot,
    disconnect(provider) {
      const state = snapshot();
      const grants = { ...state.grants };
      for (const key of Object.keys(grants)) if (key.endsWith("/" + provider)) {
        grants[key] = { paused: grants[key]!.paused };
      }
      snapshot.set({ ...state, grants, accounts: { ...state.accounts, [provider]: [] } });
    },
    dispatch(id, action) {
      const state = snapshot();
      const current = state.packs.find(pack => pack.id === id);
      if (!current || (!current.installed && action.type !== "install")) return;
      const pack = { ...current };
      const grants = { ...state.grants };
      const accounts = { ...state.accounts };
      if ("provider" in action) {
        const provider = action.provider;
        if (!pack.providers.some(s => s.provider === provider)) return;
        const key = id + "/" + provider;
        const grant: Grant = { ...(state.grants[key] ?? { paused: false }) };
        if (action.type === "sign") { grant.paused = false; grant.driftDiff = null; }
        if (action.type === "switch") {
          if (action.accountId && (grant.paused || !accounts[provider]?.some(a => a.id === action.accountId))) return;
          grant.accountId = action.accountId;
        }
        if (action.type === "addAccount" && !grant.paused) {
          grant.accountId = "acct-" + ++sequence;
          const label = action.label?.trim() || `Account ${sequence}`;
          accounts[provider] = [...(accounts[provider] ?? []), {
            id: grant.accountId, label: [label, label],
          }];
        }
        grants[key] = grant;
      }
      if (action.type === "install") {
        pack.installed = action.installed;
        if (!pack.installed) {
          for (const s of pack.providers) delete grants[id + "/" + s.provider];
          pack.permissions = pack.permissions.filter(rule => rule.scope !== "exclusive");
        }
      }
      if (action.type === "skill") pack.skills = pack.skills.map(s => s.id === action.id ? { ...s, enabled: !s.enabled } : s);
      if (action.type === "refresh") pack.servers = pack.servers.map(s => s.id === action.id ? { ...s, refreshed: true } : s);
      if (action.type === "revoke") pack.permissions = pack.permissions.filter(rule =>
        rule.scope !== "exclusive" || (action.id && rule.id !== action.id));
      snapshot.set({ ...state, accounts, grants, packs: state.packs.map(p => p.id === id ? pack : p) });
    },
  };
}
