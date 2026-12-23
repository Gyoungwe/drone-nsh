import { host, mount, signal, Text, View } from "nsh";
import type {
  ContextUsageSnapshot,
  MemoryProposal,
  ModelInfo,
  ProjectSpace,
  ResolveProposalOptions,
  SessionSummary,
  WorkspaceEntry,
} from "../../../../src/client/types";
import { applyDroneTheme, palette, type InsectId } from "../../../../src/theme";
import { V2Button } from "../../../../src/primitives";
import { HomeScreen, type ResearchComposerSubmitPayload } from "../../../../src/screens/home";
import {
  RightInspectorPane,
  type InspectorMode,
  type InspectorTodoItem,
} from "../../../../src/screens/shell/RightInspectorPane";
import {
  WorkbenchShell,
  type ArtifactPreviewInfo,
  type ShellRoute,
  type ViewportMode,
} from "../../../../src/screens/shell/WorkbenchShell";

const HARNESS_MODELS: readonly ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-4", label: "Claude Sonnet 4", enabled: true, contextWindow: 200_000 },
  { provider: "openai", id: "gpt-5.2", label: "GPT-5.2", contextWindow: 256_000 },
];

const INITIAL_HARNESS_SESSIONS: readonly SessionSummary[] = [
  {
    id: "sess-lung",
    title: "肺肠轴单细胞多组学图谱整合",
    cwd: "/research/lung-gut-atlas",
    botId: "bee",
    updatedAt: 1_765_500_000_000,
    messageCount: 6,
    running: true,
  },
  {
    id: "sess-virome",
    title: "宏病毒组 contig 组装核验",
    cwd: "/research/virome-pipeline",
    botId: "beetle",
    updatedAt: 1_765_490_000_000,
    messageCount: 3,
    running: false,
  },
];

const RICH_SIDEBAR_PROJECTS: readonly ProjectSpace[] = [
  {
    id: "proj-lung",
    name: "肺肠轴多组学",
    cwd: "/research/lung-gut-atlas",
    trusted: true,
    sessionCount: 6,
    goals: [],
  },
  {
    id: "proj-virome",
    name: "宏病毒组分析",
    cwd: "/research/virome-pipeline",
    trusted: true,
    sessionCount: 1,
    goals: [],
  },
];

const RICH_SIDEBAR_SESSIONS: readonly SessionSummary[] = [
  {
    id: "sess-daily-1",
    title: "日常灵感记录",
    cwd: "",
    botId: "bee",
    updatedAt: 1_765_400_000_000,
    messageCount: 1,
    running: false,
  },
  {
    id: "sess-lung-1",
    title: "肺肠轴批次校正 1",
    cwd: "/research/lung-gut-atlas",
    botId: "bee",
    updatedAt: 1_765_500_006_000,
    messageCount: 4,
    running: false,
  },
  {
    id: "sess-lung-2",
    title: "肺肠轴差异基因 2",
    cwd: "/research/lung-gut-atlas",
    botId: "beetle",
    updatedAt: 1_765_500_005_000,
    messageCount: 3,
    running: false,
  },
  {
    id: "sess-lung-3",
    title: "肺肠轴通路富集 3",
    cwd: "/research/lung-gut-atlas",
    botId: "dragonfly",
    updatedAt: 1_765_500_004_000,
    messageCount: 2,
    running: false,
  },
  {
    id: "sess-lung-4",
    title: "肺肠轴空间映射 4",
    cwd: "/research/lung-gut-atlas",
    botId: "mantis",
    updatedAt: 1_765_500_003_000,
    messageCount: 2,
    running: false,
  },
  {
    id: "sess-lung-5",
    title: "肺肠轴拟时序 5",
    cwd: "/research/lung-gut-atlas",
    botId: "ant",
    updatedAt: 1_765_500_002_000,
    messageCount: 1,
    running: false,
  },
  {
    id: "sess-lung-6",
    title: "肺肠轴第6条历史会话",
    cwd: "/research/lung-gut-atlas",
    botId: "bee",
    updatedAt: 1_765_500_001_000,
    messageCount: 1,
    running: false,
  },
  {
    id: "sess-virome-1",
    title: "宏病毒组 contig 核验",
    cwd: "/research/virome-pipeline",
    botId: "beetle",
    updatedAt: 1_765_490_000_000,
    messageCount: 3,
    running: false,
  },
];

const INITIAL_FILES: readonly WorkspaceEntry[] = [
  { path: "/research/lung-gut-atlas/scripts", name: "scripts", kind: "dir" },
  { path: "/research/lung-gut-atlas/scvi_eval.py", name: "scvi_eval.py", kind: "file", size: 4_820 },
  { path: "/research/lung-gut-atlas/lisi_report.md", name: "lisi_report.md", kind: "file", size: 12_400 },
];

const INITIAL_FILES_WITH_HIDDEN: readonly WorkspaceEntry[] = [
  { path: "/research/lung-gut-atlas/.git", name: ".git", kind: "dir" },
  { path: "/research/lung-gut-atlas/node_modules", name: "node_modules", kind: "dir" },
  { path: "/research/lung-gut-atlas/scripts", name: "scripts", kind: "dir" },
  { path: "/research/lung-gut-atlas/.DS_Store", name: ".DS_Store", kind: "file", size: 6_148 },
  { path: "/research/lung-gut-atlas/scvi_eval.py", name: "scvi_eval.py", kind: "file", size: 4_820 },
  { path: "/research/lung-gut-atlas/lisi_report.md", name: "lisi_report.md", kind: "file", size: 12_400 },
];

const SUBDIR_FILES_WITH_HIDDEN: Record<string, readonly WorkspaceEntry[]> = {
  "/research/lung-gut-atlas/scripts": [
    { path: "/research/lung-gut-atlas/scripts/__pycache__", name: "__pycache__", kind: "dir" },
    { path: "/research/lung-gut-atlas/scripts/.env", name: ".env", kind: "file", size: 128 },
    { path: "/research/lung-gut-atlas/scripts/run_scvi.py", name: "run_scvi.py", kind: "file", size: 2_048 },
  ],
};

const HARNESS_BREAKDOWN: ContextUsageSnapshot["breakdown"] = [
  { key: "system", labelZh: "系统提示", labelEn: "System Prompt", tokens: 3_200, ratio: 0.016, itemCount: 3 },
  {
    key: "tools",
    labelZh: "工具定义",
    labelEn: "Tool Schemas",
    tokens: 3_600,
    ratio: 0.018,
    itemCount: 2,
    items: [
      { id: "tool-bash", label: "bash", tokens: 2_100, kind: "tool" },
      { id: "tool-codemode", label: "codemode", tokens: 1_500, kind: "tool" },
    ],
  },
  {
    key: "skills",
    labelZh: "已载技能",
    labelEn: "Loaded Skills",
    tokens: 1_200,
    ratio: 0.006,
    itemCount: 2,
    items: [
      { id: "skill-research", label: "research-lookup", tokens: 720, kind: "skill" },
      { id: "skill-delegate", label: "main-delegate", tokens: 480, kind: "skill" },
    ],
  },
  { key: "history", labelZh: "会话历史", labelEn: "Conversation History", tokens: 26_550, ratio: 0.133, itemCount: 8 },
  { key: "files", labelZh: "注入文件", labelEn: "Injected Files", tokens: 6_450, ratio: 0.032, itemCount: 2 },
  { key: "memory", labelZh: "共享记忆", labelEn: "Shared Memory", tokens: 1_680, ratio: 0.008, itemCount: 3 },
];

const INITIAL_PROPOSALS: readonly MemoryProposal[] = [
  {
    id: "prop-1",
    sourcePath: "protocols/scvi-integration.md",
    sourceSessionId: "sess-lung",
    sourceSessionTitle: "肺肠轴单细胞多组学图谱整合",
    sourceProjectCwd: "/research/lung-gut-atlas",
    title: "scVI 潜空间基准参数",
    summary: "n_latent=30, gene_likelihood='nb' 保持稀有亚群召回率 > 92%。",
    suggestedScope: "project",
    status: "pending",
  },
];

const HARNESS_TODOS: readonly InspectorTodoItem[] = [
  { id: "todo-1", label: "汇总 124,860 细胞 iLISI/cLISI 指标", done: true, status: "completed" },
  { id: "todo-2", label: "比对 scVI 与 Harmony 批次校正结果", done: false, status: "in_progress" },
  { id: "todo-3", label: "导出 Fig. 2B 矢量坐标表", done: false, status: "pending" },
];

/**
 * Self-contained headless test harness mounting WorkbenchShell + HomeScreen
 * (and optional standalone RightInspectorPane mode for NSH-8b inspector card tests)
 * with controllable params via `host.params`.
 */
export default function HomeShellTestHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    viewportMode?: ViewportMode;
    hour?: number;
    defaultInspectorOpen?: boolean;
    standaloneInspectorMode?: InspectorMode;
    idleInspector?: boolean;
    withTodos?: boolean;
    withKnowledgeDiff?: boolean;
    contextMaxTokens?: number;
    richSidebarProjects?: boolean;
    withHiddenFiles?: boolean;
    memoryIsolationDemo?: boolean;
  };

  if (params.memoryIsolationDemo) {
    type DemoSlot = "a" | "b" | "noproj";
    const activeSlot = signal<DemoSlot>("a");
    const proposalError = signal<string | null>("会话 A 上次处理失败提示");
    const memoryProposals = signal<readonly (MemoryProposal & { readonly legacyUnscoped?: boolean })[]>([
      {
        id: "prop-a-pending",
        sourcePath: "sessions/a",
        sourceSessionId: "sess-a",
        sourceProjectCwd: "/research/proj-a",
        title: "会话A待审提案",
        summary: "仅会话A可见的阈值建议",
        suggestedScope: "project",
        status: "pending",
      },
      {
        id: "prop-b-pending",
        sourcePath: "sessions/b",
        sourceSessionId: "sess-b",
        sourceProjectCwd: "/research/proj-b",
        title: "会话B机密提案",
        summary: "绝不可串入会话A",
        suggestedScope: "project",
        status: "pending",
      },
      {
        id: "prop-legacy-unscoped",
        sourcePath: "legacy/old",
        title: "旧无归属提案",
        summary: "缺失 sourceSessionId 的历史提案",
        suggestedScope: "global",
        status: "pending",
        legacyUnscoped: true,
      },
      {
        id: "prop-a-accepted",
        sourcePath: "sessions/a",
        sourceSessionId: "sess-a",
        sourceProjectCwd: "/research/proj-a",
        title: "会话A已采纳提案",
        summary: "本会话刚刚采纳",
        suggestedScope: "project",
        status: "accepted",
      },
      {
        id: "prop-a2-accepted",
        sourcePath: "sessions/a2",
        sourceSessionId: "sess-a2",
        sourceProjectCwd: "/research/proj-a",
        title: "同项目其他会话采纳",
        summary: "切到本项目后可见",
        suggestedScope: "project",
        status: "accepted",
      },
      {
        id: "prop-b-accepted",
        sourcePath: "sessions/b2",
        sourceSessionId: "sess-b2",
        sourceProjectCwd: "/research/proj-b",
        title: "项目B已采纳提案",
        summary: "绝不可出现在项目A",
        suggestedScope: "project",
        status: "accepted",
      },
    ]);
    const memoryItems = [
      { id: "mem-a-global-accepted", scope: "global" as const, title: "会话A采纳的全局记忆", content: "显式登记在会话A", updatedAt: 900 },
      { id: "mem-hist-global", scope: "global" as const, title: "无关历史全局记忆", content: "绝不可泄漏到会话或项目近期采纳", updatedAt: 999 },
      { id: "mem-proj-b", scope: "project" as const, projectCwd: "/research/proj-b", title: "项目B本地记忆", content: "仅项目B", updatedAt: 800 },
    ];
    const acceptedBySession: Record<string, readonly string[]> = {
      "sess-a": ["mem-a-global-accepted"],
      "sess-b": [],
      "sess-noproj": [],
    };
    const slotSessionId = () => (activeSlot() === "a" ? "sess-a" : activeSlot() === "b" ? "sess-b" : "sess-noproj");
    const slotProjectCwd = () => (activeSlot() === "a" ? "/research/proj-a" : activeSlot() === "b" ? "/research/proj-b" : "");
    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().canvas }}>
        <View style={{ flex: 1, padding: 12, gap: 6 }}>
          <V2Button testID="iso-switch-a" size="xs" variant="secondary" onPress={() => activeSlot.set("a")}>切会话A</V2Button>
          <V2Button testID="iso-switch-b" size="xs" variant="secondary" onPress={() => activeSlot.set("b")}>切会话B</V2Button>
          <V2Button testID="iso-switch-noproj" size="xs" variant="secondary" onPress={() => activeSlot.set("noproj")}>切无项目会话</V2Button>
          <V2Button testID="iso-set-err" size="xs" variant="secondary" onPress={() => proposalError.set("会话错误")}>触发错误</V2Button>
        </View>
        <RightInspectorPane
          mode="conversation"
          defaultTab="links"
          sessionId={slotSessionId()}
          activeProjectCwd={slotProjectCwd()}
          workspacePath={slotProjectCwd()}
          workspaceFiles={[]}
          memoryProposals={memoryProposals()}
          memoryItems={memoryItems}
          sessionAcceptedIds={acceptedBySession[slotSessionId()]}
          proposalError={proposalError()}
          onClearProposalError={() => proposalError.set(null)}
          onResolveMemoryProposal={(id, action, options) => {
            memoryProposals.set(
              memoryProposals().map((p) =>
                p.id === id
                  ? { ...p, title: options?.editedTitle ?? p.title, summary: options?.editedContent ?? p.summary, status: action === "dismiss" ? "dismissed" : "accepted" }
                  : p,
              ),
            );
          }}
        />
      </View>
    );
  }

  if (params.standaloneInspectorMode) {
    const mode = params.standaloneInspectorMode;
    const proposals = signal<readonly MemoryProposal[]>([...INITIAL_PROPOSALS]);
    const resolvedLog = signal("");
    const previewArtifact = signal<ArtifactPreviewInfo | null>(null);

    const handleResolve = (
      id: string,
      action: "accept_project" | "accept_global" | "dismiss",
      options?: ResolveProposalOptions,
    ) => {
      proposals.set(
        proposals().map((p) =>
          p.id === id
            ? {
                ...p,
                title: options?.editedTitle ?? p.title,
                summary: options?.editedContent ?? p.summary,
                status: action === "dismiss" ? "dismissed" : "accepted",
              }
            : p,
        ),
      );
      resolvedLog.set(
        `resolved:${id}:${action}:${options?.editedTitle ?? ""}|${options?.editedContent ?? ""}`,
      );
    };

    return (
      <View style={{ flex: 1, flexDirection: "row", backgroundColor: palette().canvas }}>
        <View style={{ flex: 1, padding: 12, gap: 6 }}>
          <Text testID="diag-resolved" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {resolvedLog()}
          </Text>
        </View>
        <RightInspectorPane
          mode={mode}
          sessionId="sess-lung"
          workspaceFiles={params.withHiddenFiles ? INITIAL_FILES_WITH_HIDDEN : INITIAL_FILES}
          workspacePath="/research/lung-gut-atlas"
          activeProjectCwd="/research/lung-gut-atlas"
          onListSubdir={
            params.withHiddenFiles
              ? async (subPath) => [...(SUBDIR_FILES_WITH_HIDDEN[subPath] ?? [])]
              : undefined
          }
          onSelectFile={(entry) =>
            previewArtifact.set({ id: entry.path, title: entry.name, kind: entry.kind, subtitle: entry.path })
          }
          contextUsage={{
            usedTokens: 42_680,
            maxTokens: params.contextMaxTokens ?? 200_000,
            ratio: 42_680 / (params.contextMaxTokens ?? 200_000),
            breakdown: HARNESS_BREAKDOWN,
          }}
          isRunning={params.idleInspector ? false : true}
          stageSummary={params.idleInspector ? "" : "正在比对 Harmony 与 scVI 批次校正指标"}
          todos={params.withTodos ? HARNESS_TODOS : undefined}
          knowledgeDiffText={params.withKnowledgeDiff ? "+ 新增 NSH-8b 指标校验记录" : null}
          memoryProposals={proposals()}
          onResolveMemoryProposal={handleResolve}
          previewArtifact={previewArtifact()}
          artifactPreviewSlot={
            <Text testID="standalone-preview-body" style={{ fontSize: 12, color: palette().ink }}>
              {previewArtifact()?.title ?? ""}
            </Text>
          }
          onCloseArtifactPreview={() => previewArtifact.set(null)}
          customTitle={mode === "custom" ? "蜜蜂 · SOUL.md 编辑器" : undefined}
          customSlot={
            mode === "custom" ? (
              <Text testID="custom-slot-content" style={{ fontSize: 12, color: palette().ink }}>
                自定义同平面右栏内容：SOUL.md 实时编辑
              </Text>
            ) : undefined
          }
        />
      </View>
    );
  }

  const route = signal<ShellRoute>("home");
  const activeBot = signal<InsectId>("bee");
  const selectedModel = signal<string>(HARNESS_MODELS[0]!.id);
  const sessions = signal<readonly SessionSummary[]>(
    params.richSidebarProjects ? [...RICH_SIDEBAR_SESSIONS] : [...INITIAL_HARNESS_SESSIONS],
  );
  const projects = signal<readonly ProjectSpace[]>(
    params.richSidebarProjects ? [...RICH_SIDEBAR_PROJECTS] : [],
  );
  const activeSessionId = signal<string | null>(
    params.richSidebarProjects ? null : "sess-lung",
  );
  const lastProjectAction = signal<string>("");
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 42_680,
    maxTokens: 200_000,
    ratio: 0.2134,
    breakdown: HARNESS_BREAKDOWN,
  });
  const previewArtifact = signal<ArtifactPreviewInfo | null>(null);
  const lastSubmitted = signal<string>("");
  const lastClickedFile = signal<string>("");
  const opsOpenedCount = signal(0);
  const cmdKOpenedCount = signal(0);

  const fixedDate = new Date(2026, 11, 12, params.hour ?? 9, 30, 0);

  const handleSubmitPrompt = (payload: ResearchComposerSubmitPayload) => {
    lastSubmitted.set(`${payload.botId}|${payload.modelId}|${payload.text}`);
    const newId = `sess-new-${sessions().length + 1}`;
    const created: SessionSummary = {
      id: newId,
      title: payload.text.slice(0, 28),
      cwd: "/research/new-study",
      botId: payload.botId,
      updatedAt: Date.now(),
      messageCount: 1,
      running: true,
    };
    sessions.set([created, ...sessions()]);
    activeSessionId.set(newId);
    contextUsage.set({
      usedTokens: contextUsage().usedTokens + 1_320,
      maxTokens: 200_000,
      ratio: Math.min(1, (contextUsage().usedTokens + 1_320) / 200_000),
      breakdown: HARNESS_BREAKDOWN,
    });
  };

  const handleArchiveSession = (sessionId: string) => {
    sessions.set(
      sessions().map((s) => (s.id === sessionId ? { ...s, archived: true } : s)),
    );
    if (activeSessionId() === sessionId) {
      activeSessionId.set(null);
    }
  };

  const handleRenameSession = (sessionId: string, title: string) => {
    sessions.set(
      sessions().map((s) => (s.id === sessionId ? { ...s, title } : s)),
    );
    lastProjectAction.set(`renamed:${sessionId}:${title}`);
  };

  const handleDeleteSession = (sessionId: string) => {
    sessions.set(sessions().filter((s) => s.id !== sessionId));
    if (activeSessionId() === sessionId) {
      activeSessionId.set(null);
    }
    lastProjectAction.set(`deleted:${sessionId}`);
  };

  const handleMoveSessionToProject = (sessionId: string, targetCwd: string) => {
    sessions.set(
      sessions().map((s) => (s.id === sessionId ? { ...s, cwd: targetCwd, updatedAt: Date.now() } : s)),
    );
    lastProjectAction.set(`moved:${sessionId}:${targetCwd}`);
  };

  const handleNewSessionInProject = (cwd: string) => {
    const newId = `sess-proj-${sessions().length + 1}`;
    const created: SessionSummary = {
      id: newId,
      title: `新会话 (${cwd || "daily"})`,
      cwd,
      botId: activeBot(),
      updatedAt: Date.now(),
      messageCount: 0,
      running: false,
    };
    sessions.set([created, ...sessions()]);
    activeSessionId.set(newId);
    route.set("conversation");
    lastProjectAction.set(`new-in:${cwd}`);
  };

  const handleRenameProject = (projectId: string, name: string) => {
    projects.set(projects().map((p) => (p.id === projectId ? { ...p, name } : p)));
    lastProjectAction.set(`proj-renamed:${projectId}:${name}`);
  };

  const handleSelectFile = (entry: WorkspaceEntry) => {
    lastClickedFile.set(entry.path);
    previewArtifact.set({
      id: entry.path,
      title: entry.name,
      kind: entry.kind,
      subtitle: entry.path,
    });
  };

  const isCompact = params.viewportMode === "compact";

  return (
    <WorkbenchShell
      route={route()}
      onRouteChange={(next) => route.set(next)}
      sessions={sessions()}
      projects={projects()}
      activeSessionId={activeSessionId()}
      onNewSession={() => {
        activeSessionId.set(null);
        route.set("home");
      }}
      onNewSessionInProject={handleNewSessionInProject}
      onSelectSession={(id) => {
        activeSessionId.set(id);
        route.set("conversation");
      }}
      onArchiveSession={handleArchiveSession}
      onRenameSession={handleRenameSession}
      onDeleteSession={handleDeleteSession}
      onMoveSessionToProject={handleMoveSessionToProject}
      onRenameProject={handleRenameProject}
      onOpenProjectSpace={(idOrCwd) => {
        lastProjectAction.set(`open-space:${idOrCwd}`);
        route.set("projects");
      }}
      workspaceFiles={INITIAL_FILES}
      onSelectFile={handleSelectFile}
      contextUsage={contextUsage()}
      stageSummary="正在比对 Harmony 与 scVI 批次校正指标"
      previewArtifact={previewArtifact()}
      artifactPreviewSlot={
        <Text testID="harness-preview-body" style={{ fontSize: 12, color: palette().inkMuted }}>
          {`Previewing: ${lastClickedFile()}`}
        </Text>
      }
      onCloseArtifactPreview={() => previewArtifact.set(null)}
      onOpenCommandPalette={() => cmdKOpenedCount.set(cmdKOpenedCount() + 1)}
      statusBarItems={[
        { id: "quota-0-anthropic", align: "left", label: "5h 78% · 7d 42%", providerId: "anthropic", providerName: "Anthropic", tone: "neutral", onPress: () => route.set("settings"), testID: "statusbar-quota" },
        { id: "quota-1-openai", align: "left", label: "5h 91% · 7d 64%", providerId: "openai", providerName: "OpenAI", tone: "neutral", onPress: () => route.set("settings"), testID: "statusbar-quota-openai" },
        { id: "compute", align: "right", label: "HPC 2/2 在线 · 1 作业运行中", tone: "working", onPress: () => opsOpenedCount.set(opsOpenedCount() + 1), testID: "statusbar-compute" },
      ]}
      defaultSidebarOpen={true}
      defaultInspectorOpen={params.defaultInspectorOpen ?? false}
      viewportMode={params.viewportMode ?? "desktop"}
    >
      <View style={{ flex: 1 }}>
        {/* Lightweight diagnostic strip for deterministic test assertions */}
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 2 }}>
          <Text testID="diag-route" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`route:${route()}`}
          </Text>
          <Text testID="diag-bot" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`bot:${activeBot()}`}
          </Text>
          <Text testID="diag-submitted" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`submitted:${lastSubmitted()}`}
          </Text>
          <Text testID="diag-file" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`file:${lastClickedFile()}`}
          </Text>
          <Text testID="diag-ops" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`ops:${opsOpenedCount()}`}
          </Text>
          <Text testID="diag-proj-action" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`projAction:${lastProjectAction()}`}
          </Text>
        </View>

        <If when={route() === "home"}>
          <HomeScreen
            selectedBot={activeBot()}
            onSelectBot={(bot) => activeBot.set(bot)}
            models={HARNESS_MODELS}
            selectedModelId={selectedModel()}
            onSelectModel={(id) => selectedModel.set(id)}
            onSubmitPrompt={handleSubmitPrompt}
            recentSessions={sessions()}
            onOpenSession={(id) => {
              activeSessionId.set(id);
              route.set("conversation");
            }}
            now={fixedDate}
            compact={isCompact}
          />
        </If>

        <If when={route() !== "home"}>
          <View
            testID="harness-other-route"
            style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
          >
            <Text style={{ fontSize: 14, color: palette().ink }}>
              {`Active Route: ${route()}`}
            </Text>
          </View>
        </If>
      </View>
    </WorkbenchShell>
  );
}

mount(HomeShellTestHarness);
