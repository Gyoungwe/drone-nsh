import { signal } from "nsh";
import { catalog } from "./catalog";
import type {
  Account, Grant, PackMcpServer, PackProviderAccount, PackUiView, PluginHubDataSource,
  PluginHubState, SciencePackDetail,
} from "./types";

const ncbi = ["eutils.ncbi.nlm.nih.gov", "api.ncbi.nlm.nih.gov", "pmc.ncbi.nlm.nih.gov"];
function service(provider: string, domains: string[], required = false,
  method: PackProviderAccount["method"] = "key"): PackProviderAccount {
  return { provider, domains, required, method };
}
const providers: Record<string, PackProviderAccount[]> = {
  literature: [service("NCBI", ncbi), service("OpenAlex", ["api.openalex.org", "content.openalex.org"])],
  genomics: [service("AlphaGenome", ["gdmscience.googleapis.com"], true), service("NCBI", ncbi)],
  clinical: [service("openFDA", ["api.fda.gov"])],
  workspace: [
    service("Zotero", ["api.zotero.org"], true),
    service("GitHub", ["api.githubcopilot.com"], true, "oauth"),
    service("Notion", ["mcp.notion.com"], true, "oauth"),
    service("Drive", ["drivemcp.googleapis.com"], true, "oauth"),
  ],
  compute: [service("NCBI", [ncbi[0]!]), service("EBI", ["www.ebi.ac.uk"], false, "email")],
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
    skills: skills.map(id => ({ id, enabled: true })),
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
      "genomics/AlphaGenome": { accountId: "lab", paused: true },
      "compute/NCBI": { accountId: "lab", paused: false },
      "workspace/Zotero": { accountId: "personal", paused: false },
    },
    claims: [
      { id: "07", status: ["部分支持", "Partial"], page: 14,
        claim: ["绿地暴露与更长的睡眠时间相关。", "Green space exposure correlates with longer sleep."],
        quote: ["调整年龄与收入后，关联仅在工作日仍显著，周末未观察到一致差异。", "After adjusting for age and income, the association persisted only on weekdays."] },
      { id: "02", status: ["支持", "Supported"], page: 6,
        claim: ["研究采用纵向设计。", "The study was longitudinal."],
        quote: ["我们对同一队列连续随访了三年。", "We followed the same cohort for three years."] },
      { id: "09", status: ["相悖", "Contradicted"], page: 21,
        claim: ["所有参与者均完成随访。", "All participants completed follow-up."],
        quote: ["失访比例为 8.2%，主要原因是迁居。", "Loss to follow-up was 8.2%, mostly due to relocation."] },
      { id: "10", status: ["待核", "Pending"], page: 32,
        claim: ["社区噪声得到充分控制。", "Neighborhood noise was controlled."],
        quote: ["仅有摘要，未报告噪声测量方法。", "Abstract only. Noise measures were not reported."] },
    ],
    rows: [
      { field: ["睡眠时长", "Sleep"], unit: ["h","h"], missing: "3.2%", status: ["单位冲突","Conflict"], page: "p.14" },
      { field: ["绿地距离", "Distance"], unit: ["m","m"], missing: "0%", status: ["一致","Match"], page: "p.7" },
      { field: ["受试者年龄", "Age"], unit: ["岁","yr"], missing: "1.5%", status: ["一致","Match"], page: "p.8" },
      { field: ["随访时长", "Follow-up"], unit: ["月","mo"], missing: "4%", status: ["单位冲突","Conflict"], page: "p.16" },
      { field: ["问卷得分", "Score"], unit: ["分","pt"], missing: "7%", status: ["待核","Pending"], page: "p.21" },
    ],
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
        if (action.type === "pause" || action.type === "sign") grant.paused = action.type === "pause";
        if (action.type === "switch") {
          if (action.accountId && (grant.paused || !accounts[provider]?.some(a => a.id === action.accountId))) return;
          grant.accountId = action.accountId;
        }
        if (action.type === "addAccount" && !grant.paused) {
          grant.accountId = "demo-" + ++sequence;
          accounts[provider] = [...accounts[provider]!, {
            id: grant.accountId, label: ["测试账号 " + sequence, "Test account " + sequence],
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
