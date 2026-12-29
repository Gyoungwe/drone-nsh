import { host, mount, signal, Text, View } from "nsh";
import type { DroneClient, DroneEvent } from "../../../../src/client";
import type { GrantSummaryDto, PluginInstalledSummaryDto } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { RightInspectorPane } from "../../../../src/screens/shell/RightInspectorPane";
import { palette } from "../../../../src/theme";
import { applyHarnessTheme } from "../../shared/dark-palette";

const CURRENT_CWD = "/Users/researcher/Projects/水陆梯度昆虫基因组";
const OTHER_CWD = "/Users/researcher/Downloads/旌蛉文章";

const params = (host.params ?? {}) as { theme?: string; mode?: string; screenshot?: boolean };
setLanguage("zh");
applyHarnessTheme(params.theme === "dark" ? "dark" : "light");

const listeners = new Set<(e: DroneEvent) => void>();
const openedPlugins = signal<string[]>([]);

const installedItems: PluginInstalledSummaryDto[] = params.mode === "empty" ? [] : [
  {
    installId: "inst-lit", pluginKey: "builtin:literature", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
    name: ["文献检索与引文核验", "Literature Search & Citations"], category: ["文献与引用", "Literature"],
    description: ["检索文献并核验引文", "Search literature and audit citations"],
    version: "1.2.0", license: "Apache-2.0", revision: "370f8f33", scope: "global", enabled: true,
    installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
    availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
    skillCount: 5, mcpCount: 1, viewCount: 1,
  },
  {
    installId: "inst-gen", pluginKey: "builtin:genomics", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
    name: ["基因与变异", "Genomics & Variants"], category: ["基因与变异", "Genomics"],
    description: ["评估变异效应", "Variant impact analysis"],
    version: "1.4.0", license: "Apache-2.0", revision: "370f8f33", scope: "global", enabled: true,
    installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
    availability: { installed: true, enabledInProject: true, accountStatus: "missing", health: "healthy" },
    skillCount: 13, mcpCount: 0, viewCount: 1,
  },
  {
    installId: "inst-calc", pluginKey: "builtin:compute", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
    name: ["生信统计与可视化", "Bioinformatics & Plots"], category: ["数据分析", "Analysis"],
    description: ["免密钥公开分析", "Keyless public analysis"],
    version: "1.0.0", license: "Apache-2.0", revision: "370f8f33", scope: "global", enabled: true,
    installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
    availability: { installed: true, enabledInProject: true, accountStatus: "not_required", health: "healthy" },
    skillCount: 4, mcpCount: 0, viewCount: 1,
  },
  {
    installId: "inst-disabled", pluginKey: "builtin:disabled-pack", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
    name: ["已停用科研包", "Disabled Pack"], category: ["其他", "Other"],
    description: ["已停用", "Disabled"],
    version: "1.0.0", license: "Apache-2.0", revision: "370f8f33", scope: "global", enabled: false,
    installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
    availability: { installed: true, enabledInProject: false, accountStatus: "not_required", health: "healthy" },
    skillCount: 1, mcpCount: 0, viewCount: 0,
  },
];

let grants: GrantSummaryDto[] = [
  {
    grantId: "g-oa", accountId: "acc-oa-secret-id", provider: "openalex", consumerKind: "plugin",
    consumerId: "builtin:literature", scope: "global", projectCwd: null,
    domains: ["api.openalex.org"], domainsHash: "sha256:oa", delivery: "env", envKeys: ["OPENALEX_API_KEY"],
    revision: "rev-1", status: "active", grantedAt: "2026-12-28T00:00:00Z",
  },
  {
    grantId: "g-ncbi", accountId: "acc-ncbi-secret-id", provider: "ncbi", consumerKind: "plugin",
    consumerId: "builtin:literature", scope: "project", projectCwd: CURRENT_CWD,
    domains: ["eutils.ncbi.nlm.nih.gov"], domainsHash: "sha256:ncbi", delivery: "env", envKeys: ["NCBI_API_KEY"],
    revision: "rev-1", status: "active", grantedAt: "2026-12-28T00:00:00Z",
  },
  {
    grantId: "g-ag-other", accountId: "acc-ag-secret-id", provider: "alphagenome", consumerKind: "plugin",
    consumerId: "builtin:genomics", scope: "project", projectCwd: OTHER_CWD,
    domains: ["alphagenome.googleapis.com"], domainsHash: "sha256:ag", delivery: "env", envKeys: ["ALPHAGENOME_API_KEY"],
    revision: "rev-1", status: "active", grantedAt: "2026-12-28T00:00:00Z",
  },
];

const emitUpgrade = () => {
  grants = [
    ...grants.filter((g) => g.grantId !== "g-ag-other"),
    { ...grants.find((g) => g.grantId === "g-ag-other")!, scope: "global", projectCwd: null },
  ];
  for (const fn of listeners) {
    fn({ type: "plugins.changed", scope: "global", revision: 2, pluginKey: "builtin:genomics", status: "updated" });
  }
};

const emitConnection = (state: "connected" | "disconnected") => {
  for (const fn of listeners) {
    fn({ type: "connection_state", state });
  }
};

const client = {
  events: { subscribe: (fn: (e: DroneEvent) => void) => { listeners.add(fn); return () => listeners.delete(fn); } },
  sessions: {
    loadedResources: async () => ({
      sessionId: "sess-1", cwd: CURRENT_CWD, projectTrusted: true,
      contextFiles: [{ path: `${CURRENT_CWD}/AGENTS.md`, displayPath: "AGENTS.md", scope: "project" as const }],
      extensionErrors: [],
    }),
  },
  plugins: {
    list: async () => ({ revision: 1, items: installedItems, looseComponentCount: 0, summary: { total: installedItems.length, ready: 2, needsAttention: 1, disabled: 1 } }),
    accounts: {
      list: async (input?: { cwd?: string }) => ({
        revision: 1,
        accounts: [],
        grants: input?.cwd
          ? grants.filter((g) => g.scope === "global" || g.projectCwd === input.cwd)
          : grants,
      }),
    },
  },
} as unknown as DroneClient;

mount(() => (
  <View testID="i694-inspector-host" style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop }}>
    <View style={{ flex: 1, padding: 20, gap: 12, backgroundColor: palette().canvas }}>
      <Text style={{ fontSize: 20, fontWeight: "600", color: palette().ink }}>水陆梯度昆虫基因组 · 研究会话</Text>
      <Text style={{ fontSize: 13, color: palette().inkMuted }}>
        右侧工作台总览展示当前工作区已加载的科研插件包及零密文凭据状态，点击任意科研包可直接跳转至账号配置页。
      </Text>
      <If when={!params.screenshot}>
        <Text testID="opened-plugin-log" style={{ fontSize: 12, color: palette().inkMuted }}>
          {`opened:${openedPlugins().join(",")}`}
        </Text>
        <V2Button testID="emit-plugins-changed" size="xs" variant="secondary" onPress={emitUpgrade}>
          Emit plugins.changed
        </V2Button>
        <V2Button testID="emit-disconnected" size="xs" variant="secondary" onPress={() => emitConnection("disconnected")}>
          Emit disconnected
        </V2Button>
        <V2Button testID="emit-connected" size="xs" variant="secondary" onPress={() => emitConnection("connected")}>
          Emit connected
        </V2Button>
      </If>
    </View>
    <RightInspectorPane
      mode="conversation"
      activeProjectCwd={CURRENT_CWD}
      workspacePath={CURRENT_CWD}
      workspaceFiles={[
        { name: "genome_assembly.fasta", path: `${CURRENT_CWD}/genome_assembly.fasta`, kind: "file", size: 42000 },
        { name: "analysis.R", path: `${CURRENT_CWD}/analysis.R`, kind: "file", size: 1820 },
      ]}
      contextUsage={{ usedTokens: 15600, maxTokens: 200000, ratio: 0.08 }}
      client={client}
      sessionId="sess-1"
      onOpenPlugin={(pluginKey) => openedPlugins.update((prev) => [...prev, pluginKey])}
    />
  </View>
));
