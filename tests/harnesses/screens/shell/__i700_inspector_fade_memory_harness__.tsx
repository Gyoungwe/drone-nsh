import { host, mount, signal, Text, View } from "nsh";
import type { DroneClient } from "../../../../src/client";
import type { GrantSummaryDto, PluginInstalledSummaryDto } from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { resetSource, turnMemory } from "../../../../src/screens/conversation/Sources";
import { RightInspectorPane } from "../../../../src/screens/shell/RightInspectorPane";
import { palette, setDroneThemePreset } from "../../../../src/theme";

const CURRENT_CWD = "/Users/researcher/Projects/水陆梯度昆虫基因组";
const OTHER_CWD = "/Users/researcher/Downloads/旌蛉文章";

const params = (host.params ?? {}) as { preset?: "warm-alabaster" | "light-glass" };
setLanguage("zh");
setDroneThemePreset(params.preset ?? "warm-alabaster", { persist: false });
resetSource();

const accountsListCalls = signal<string[]>([]);

const installedItems: PluginInstalledSummaryDto[] = [
  {
    installId: "inst-lit", pluginKey: "builtin:literature", sourceKey: "google-deepmind/science-skills", sourceKind: "builtin_pack",
    name: ["文献检索与引文核验", "Literature Search"], category: ["文献与引用", "Literature"],
    description: ["检索文献", "Search"], version: "1.2.0", license: "Apache-2.0", revision: "rev-1",
    scope: "global", enabled: true, installedAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z",
    // Simulates optional provider (required=false -> not_required) that has a project grant on OTHER_CWD
    availability: { installed: true, enabledInProject: true, accountStatus: "not_required", health: "healthy" },
    skillCount: 5, mcpCount: 1, viewCount: 1,
  },
];

const grants: GrantSummaryDto[] = [
  {
    grantId: "g-oa-other", accountId: "acc-oa", provider: "openalex", consumerKind: "plugin",
    consumerId: "builtin:literature", scope: "project", projectCwd: OTHER_CWD,
    domains: ["api.openalex.org"], domainsHash: "sha256:oa", delivery: "env", envKeys: ["OPENALEX_API_KEY"],
    revision: "rev-1", status: "active", grantedAt: "2026-12-28T00:00:00Z",
  },
];

const client = {
  events: { subscribe: () => () => {} },
  memory: {
    list: async (scope?: "project" | "global") => [
      { id: "m-1", scope: scope ?? "global", title: "占位符与统计口径不替作者编造", content: "所有未测定的统计量必须显式保留占位符。" },
      { id: "m-2", scope: scope ?? "project", title: "科研项目目录与脚本登记规范", content: "所有分析脚本需登记在 INDEX.md 中。" },
    ],
  },
  knowledge: {
    read: async () => ({ content: "单细胞整合批次校正参考笔记内容" }),
  },
  plugins: {
    list: async () => ({ revision: 1, items: installedItems, looseComponentCount: 0, summary: { total: 1, ready: 1, needsAttention: 0, disabled: 0 } }),
    accounts: {
      list: async (input?: { cwd?: string }) => {
        accountsListCalls.update((prev) => [...prev, input?.cwd ? `cwd:${input.cwd}` : "all"]);
        return {
          revision: 1,
          accounts: [],
          grants: input?.cwd
            ? grants.filter((g) => g.scope === "global" || g.projectCwd === input.cwd)
            : grants,
        };
      },
    },
  },
} as unknown as DroneClient;

turnMemory.set({
  session: "sess-w2a",
  client,
  cwd: CURRENT_CWD,
  steps: [
    {
      id: "st-mem",
      kind: "memory",
      label: "召回记忆 7 条",
      status: "done",
      sources: [
        { title: "占位符与统计口径不替作者编造", scope: "global" },
        { title: "科研项目目录与脚本登记规范", scope: "project" },
        { title: "发育阶段样本分组命名规范", scope: "project" },
        { title: "转录组质控最小读深基线", scope: "global" },
        { title: "系统发育树 Bootstrap 阈值标准", scope: "project" },
        { title: "比较基因组共线性色板约定", scope: "global" },
        { title: "原始数据只读目录保护规则", scope: "project" },
      ],
    },
    {
      id: "st-kb",
      kind: "knowledge",
      label: "读取知识库 1 篇",
      status: "done",
      sources: [{ title: "scVI 批次校正基准参数", path: "notes/scvi.md" }],
    },
  ],
});

const workspaceFiles = Array.from({ length: 12 }, (_, i) => ({
  name: `step_${String(i + 1).padStart(2, "0")}_analysis.py`,
  path: `${CURRENT_CWD}/step_${String(i + 1).padStart(2, "0")}_analysis.py`,
  kind: "file" as const,
  size: 1024 * (i + 1),
}));

mount(() => (
  <View testID="i700-w2a-host" style={{ flex: 1, flexDirection: "row", backgroundColor: palette().shellBackdrop }}>
    <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
      <Text testID="accounts-list-calls" style={{ fontSize: 12, color: palette().inkMuted }}>
        {accountsListCalls().join(",")}
      </Text>
    </View>
    <RightInspectorPane
      mode="conversation"
      sessionId="sess-w2a"
      activeProjectCwd={CURRENT_CWD}
      workspacePath={CURRENT_CWD}
      workspaceFiles={workspaceFiles}
      contextUsage={{ usedTokens: 36200, maxTokens: 200000, ratio: 0.18 }}
      client={client}
    />
  </View>
));
