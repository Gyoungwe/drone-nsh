import { host, mount, signal, Text, View } from "nsh";
import type {
  ComputeJob,
  IntegrationToggleEntry,
  SkillCatalogEntry,
  SubagentHandoffSnapshot,
} from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { SessionTasks } from "../../../src/screens/conversation/SessionTasks";
import { SquadronScheduleScreen } from "../../../src/screens/ops/SquadronScheduleScreen";
import { ResourceMcpMasterDetail } from "../../../src/screens/settings/ResourceMcpMasterDetail";
import { ResourceSkillMasterDetail } from "../../../src/screens/settings/ResourceSkillMasterDetail";
import { TaskAssistance } from "../../../src/screens/settings/TaskAssistance";
import { applyDroneTheme, palette } from "../../../src/theme";
import { createMockFixtureDriver } from "../../mocks/mock-driver";

interface Wave2BParams {
  readonly mode: "ops-jobs" | "skills" | "mcp" | "laya" | "subagent-tray";
}

const params = ((host.params as unknown as Wave2BParams | undefined) ?? { mode: "ops-jobs" });
setLanguage("zh");
applyDroneTheme();

const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

if (params.mode === "ops-jobs") {
  mount(() => (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <SquadronScheduleScreen client={client} activeTab="compute" />
    </View>
  ));
} else if (params.mode === "skills") {
  const skills = signal<SkillCatalogEntry[]>([
    {
      id: "sk-nature-fig",
      repo: "Gyoungwe/drone-plugins",
      name: "nature-figure",
      version: "1.2.0",
      summaryZh: "Nature 出版级科研配图规范",
      summaryEn: "Nature publication figure conventions",
      detailMarkdown: "# nature-figure",
      updatable: true,
      source: "user" as const,
      removable: true,
    },
    {
      id: "sk-ref-verify",
      repo: "Gyoungwe/drone-plugins",
      name: "nature-ref-verifier",
      version: "1.0.0",
      summaryZh: "参考文献多源交叉验证",
      summaryEn: "Multi-source reference verification",
      detailMarkdown: "# nature-ref-verifier",
      updatable: false,
      source: "user" as const,
      removable: true,
    },
  ]);

  const patchedClient = {
    ...client,
    settings: {
      ...client.settings,
      listSkills: async () => skills(),
      checkSkillRepoUpdates: async () => ({
        repos: [
          {
            repo: "Gyoungwe/drone-plugins",
            installedCommit: "7c9e2b4a",
            latestCommit: "9f3d1c8b",
            updateAvailable: true,
            skillNames: ["nature-figure", "nature-ref-verifier"],
          },
        ],
        checkedAt: "2026-12-15T06:00:00.000Z",
      }),
      updateSkillRepo: async (repo: string) => {
        skills.update((rows) =>
          rows.map((r) => (r.repo === repo ? { ...r, version: "1.2.1", updatable: false } : r)),
        );
        return {
          repo,
          updated: ["nature-figure"],
          skipped: ["nature-ref-verifier"],
          failed: [],
          commit: "9f3d1c8b",
        };
      },
    },
  };

  mount(() => (
    <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
      <ResourceSkillMasterDetail
        client={patchedClient}
        skills={skills()}
        searchQuery=""
        onlyActive={false}
        narrow={false}
        catalogOpen={false}
        onCatalogOpenChange={() => {}}
        onSkillsChange={(next) => skills.set(next)}
      />
    </View>
  ));
} else if (params.mode === "mcp") {
  const integrations = signal<IntegrationToggleEntry[]>([
    {
      id: "mcp-biomcp",
      kind: "mcp",
      name: "BioMCP Server",
      // Deliberately reproduces the old conflicting HTTP · codemode detail string
      detail: "HTTP · codemode",
      enabled: true,
      transport: "https",
      exposure: "codemode",
      url: "https://biomcp.lab.edu/mcp",
    },
  ]);

  const fiveTools = [
    { name: "biomcp.search_pubmed", exposure: "codemode", description: "检索 PubMed 论文并提取 DOI 与摘要。" },
    { name: "biomcp.get_gene", exposure: "codemode", description: "查询 NCBI Gene 注释与同源基因。" },
    { name: "biomcp.get_variant", exposure: "codemode", description: "获取 ClinVar 与 gnomAD 变异频率。" },
    { name: "biomcp.get_pathway", exposure: "codemode", description: "查询 Reactome / KEGG 通路成员。" },
    { name: "biomcp.admin_write", exposure: "hidden", description: "管理员写接口（例外隐藏）。" },
  ];

  const patchedClient = {
    ...client,
    settings: {
      ...client.settings,
      listMcpTools: async () => fiveTools,
      refreshMcpServer: async (name: string) => ({
        ok: true,
        name,
        toolCount: fiveTools.length,
        tools: fiveTools,
        latencyMs: 37,
      }),
      updateMcpServer: async (name: string, patch: { exposure?: "codemode" | "deferred" | "hidden" | "direct" }) => {
        const cur = integrations()[0]!;
        const next = { ...cur, exposure: patch.exposure ?? cur.exposure };
        integrations.set([next]);
        return next;
      },
    },
  };

  mount(() => (
    <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
      <ResourceMcpMasterDetail
        client={patchedClient}
        integrations={integrations()}
        connectors={[]}
        searchQuery=""
        onlyActive={false}
        narrow={false}
        addModalNonce={0}
        onIntegrationsChange={(next) => integrations.set(next)}
        onConnectorsChange={() => {}}
      />
    </View>
  ));
} else if (params.mode === "laya") {
  mount(() => (
    <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
      <TaskAssistance client={client} connected={true} />
    </View>
  ));
} else {
  const openedId = signal<string | null>(null);
  const bots = signal<SubagentHandoffSnapshot[]>([
    {
      childSessionId: "child-lit-01",
      botId: "dragonfly",
      roleName: "文献助手",
      title: "子助手",
      task: "检索 2024-2026 肺肠轴单细胞关键文献并汇总方法差异",
      currentStep: "正在调用 knowledge_search…",
      summary: "",
      startedAt: Date.now() - 14_000,
      status: "running",
      stepCount: 2,
      childMessages: [],
    },
    {
      childSessionId: "child-rev-02",
      botId: "mantis",
      title: "子助手",
      task: "核对表 1 统计检验与样本量一致性",
      currentStep: "正在核查 p 值与置信区间…",
      summary: "",
      startedAt: Date.now() - 65_000,
      status: "blocked",
      stepCount: 3,
      childMessages: [],
    },
  ]);

  // Expose live update hook on client events
  client.events.subscribe((ev) => {
    if (ev.type === "subagent_handoff") {
      bots.update((list) =>
        list.map((b) =>
          b.childSessionId === ev.handoff.childSessionId ? { ...b, ...ev.handoff } : b,
        ),
      );
    }
  });

  // Ensure listJobs returns empty for this session so only subagents appear
  const subClient = {
    ...client,
    ops: {
      ...client.ops,
      listJobs: async (): Promise<ComputeJob[]> => [],
    },
  };

  mount(() => (
    <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas, gap: 12 }}>
      <SessionTasks
        client={subClient}
        session="sess-subagent-test"
        activeBots={bots()}
        onOpenSubagent={(h) => openedId.set(h.childSessionId)}
      />
      <If when={openedId() !== null}>
        <View testID="opened-subagent-indicator">
          <Text testID={`opened-subagent-${openedId()!}`}>{`opened:${openedId()!}`}</Text>
        </View>
      </If>
    </View>
  ));
}
