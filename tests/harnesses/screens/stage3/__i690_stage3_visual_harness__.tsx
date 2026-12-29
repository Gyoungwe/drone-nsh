import { host, mount, signal, View } from "nsh";
import { MemoryGroomSuggestionBanner } from "../../../../src/app/MemoryGroomSuggestionBanner";
import { UntrustedWorkspaceBanner } from "../../../../src/app/UntrustedWorkspaceBanner";
import type { ChatMessage, ProjectSpace, SessionSummary } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ConversationScreen } from "../../../../src/screens/conversation";
import { LiteratureScreen } from "../../../../src/screens/literature";
import { WorkbenchShell } from "../../../../src/screens/shell";
import { applyHarnessTheme } from "../../shared/dark-palette";
import { createMockFixtureDriver } from "../../../mocks";

export default function I690Stage3VisualHarness() {
  const params = (host.params ?? {}) as { view?: "literature" | "workspace"; theme?: "light" | "dark" };
  const view = params.view ?? "workspace";
  const theme = params.theme ?? "light";

  applyHarnessTheme(theme);
  setLanguage("zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const projectCwd = "/research/lung-gut-atlas";

  const projects = signal<ProjectSpace[]>([
    {
      id: "proj-lung-gut",
      name: "肺-肠轴单细胞图谱",
      cwd: projectCwd,
      trusted: false,
      sessionCount: 3,
      goals: [],
    },
    {
      id: "proj-virome",
      name: "海洋宏病毒组",
      cwd: "/research/marine-virome",
      trusted: true,
      sessionCount: 2,
      goals: [],
    },
  ]);

  const sessions: SessionSummary[] = [
    {
      id: "sess-i690-vis",
      title: "单细胞跨组织整合与引文核验",
      cwd: projectCwd,
      botId: "bee",
      updatedAt: Date.now() - 120_000,
      messageCount: 2,
      running: false,
    },
    {
      id: "sess-i690-2",
      title: "差异表达火山图配色复核",
      cwd: projectCwd,
      botId: "beetle",
      updatedAt: Date.now() - 3_600_000,
      messageCount: 6,
      running: false,
    },
  ];

  const turnMessages: ChatMessage[] = [
    {
      id: "u-vis-1",
      role: "user",
      content: "请结合 AlphaGenome 预测结果核验肺-肠轴上皮亚群变异位点，并检查稿件中引用的 Nature Medicine 2024 文献是否一致。",
      createdAt: Date.now() - 90_000,
    },
    {
      id: "a-vis-1",
      role: "assistant",
      botId: "bee",
      content:
        "已完成单细胞整合批次校正与关键位点功能注释，并同步核验了 18 条核心参考文献。\n\n- **单细胞整合**：Harmony 校正后跨批次混合度（iLISI）提升至 0.89，肺泡 II 型上皮与结肠隐窝干细胞的共享炎性通路显著富集。\n- **变异效应预测**：`chr17:43094464 G>A` 在上皮细胞中表现出显著调控信号变化（AVI = 0.84）。\n- **引文核验**：17 条文献元数据与原文声明完全一致，1 条年份存在偏差，可在「引文核验视图」中逐条定位。",
      createdAt: Date.now() - 45_000,
      processSteps: [
        {
          id: "step-route-1",
          kind: "jev",
          label: "任务分配",
          status: "done",
          domains: ["single-cell-omics", "literature-web"],
        },
        {
          id: "step-skill-1",
          kind: "tool",
          label: "alphagenome-model",
          status: "done",
          capability: { kind: "skill", name: "alphagenome-model", source: "genomics", count: 1 },
        },
        {
          id: "step-skill-2",
          kind: "tool",
          label: "citation-checker",
          status: "done",
          capability: { kind: "skill", name: "citation-checker", source: "literature", count: 1 },
        },
      ],
    },
  ];

  client.sessions.get = async (id: string) => ({
    meta: sessions[0]!,
    messages: id === "sess-i690-vis" ? turnMessages : [],
    context: {
      usedTokens: 48_200,
      maxTokens: 200_000,
      ratio: 0.241,
    },
  });

  client.sessions.loadedResources = async (sessionId: string) => ({
    sessionId,
    cwd: projectCwd,
    projectTrusted: false,
    contextFiles: [
      { path: "/Users/researcher/.pi/agent/AGENTS.md", displayPath: "~/.pi/agent/AGENTS.md", scope: "global" },
      { path: "/research/lung-gut-atlas/AGENTS.md", displayPath: "~/lung-gut-atlas/AGENTS.md", scope: "project" },
    ],
    systemPromptSource: {
      path: "/research/lung-gut-atlas/.pi/SYSTEM.md",
      displayPath: "~/lung-gut-atlas/.pi/SYSTEM.md",
      scope: "project",
    },
    appendSystemPromptSources: [],
    extensionErrors: [],
  });

  client.ops.updateProject = async (id, patch) => {
    const found = projects().find((p) => p.id === id)!;
    return { ...found, ...patch };
  };

  if (view === "literature") {
    return (
      <View testID="i690-visual-root" style={{ flex: 1, width: "100%", height: "100%" }}>
        <WorkbenchShell
          route="literature"
          onRouteChange={() => {}}
          sessions={sessions}
          projects={projects()}
          activeSessionId="sess-i690-vis"
          activeProjectName="肺-肠轴单细胞图谱"
          workspacePath={projectCwd}
          workspaceFiles={[]}
          onNewSession={() => {}}
          onSelectSession={() => {}}
          onArchiveSession={() => {}}
          sidebarOpen={true}
          inspectorOpen={false}
          client={client}
          activeProjectCwd={projectCwd}
        >
          <LiteratureScreen
            testID="visual-literature-screen"
            client={client}
            stageWidth={1120}
            projectCwd={projectCwd}
            sessionId="sess-i690-vis"
          />
        </WorkbenchShell>
      </View>
    );
  }

  return (
    <View testID="i690-visual-root" style={{ flex: 1, width: "100%", height: "100%" }}>
      <WorkbenchShell
        route="conversation"
        onRouteChange={() => {}}
        sessions={sessions}
        projects={projects()}
        activeSessionId="sess-i690-vis"
        focusedSessionId="sess-i690-vis"
        activeProjectName="肺-肠轴单细胞图谱"
        workspacePath={projectCwd}
        workspaceFiles={[
          { name: "analysis", path: `${projectCwd}/analysis`, kind: "dir" },
          { name: "harmony_integration.py", path: `${projectCwd}/harmony_integration.py`, kind: "file" },
          { name: "manuscript_v3.tex", path: `${projectCwd}/manuscript_v3.tex`, kind: "file" },
        ]}
        contextUsage={{
          usedTokens: 48_200,
          maxTokens: 200_000,
          ratio: 0.241,
        }}
        computeHosts={[
          { id: "slurm-a100", label: "HPC-A100", address: "hpc.lab.edu", scheduler: "slurm", online: true, cpuUsage: 38, memUsage: 61 },
        ]}
        computeJobs={[
          {
            id: "lab-task-42",
            hostId: "slurm-a100",
            name: "scRNA-seq Harmony Integration",
            state: "running",
            progress: 0,
            elapsed: "2m 14s",
            projectDir: projectCwd,
            sessionId: "sess-i690-vis",
          },
        ]}
        onNewSession={() => {}}
        onSelectSession={() => {}}
        onArchiveSession={() => {}}
        sidebarOpen={true}
        inspectorOpen={true}
        activeTab="overview"
        client={client}
        activeProjectCwd={projectCwd}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          <UntrustedWorkspaceBanner
            client={client}
            project={projects()[0]!}
            onProjectTrusted={(updated) => projects.update((list) => list.map((p) => (p.id === updated.id ? updated : p)))}
          />
          <MemoryGroomSuggestionBanner
            client={client}
            activeCwd={projectCwd}
            projectName="肺-肠轴单细胞图谱"
            initialSuggestion={{ projectCwd, applicableCount: 4, suggestedAt: Date.now() }}
          />
          <ConversationScreen
            testID="visual-conversation-screen"
            active={true}
            focused={true}
            client={client}
            sessionId="sess-i690-vis"
            project="肺-肠轴单细胞图谱"
            workspacePath={projectCwd}
            workspaceFiles={[]}
            selectedBot="bee"
            models={[{ id: "claude-sonnet-4-6", provider: "anthropic", label: "Claude Sonnet 4.6", enabled: true, contextWindow: 200_000 }]}
            selectedModelId="anthropic/claude-sonnet-4-6"
          />
        </View>
      </WorkbenchShell>
    </View>
  );
}

mount(() => <I690Stage3VisualHarness />);
