import { host, mount, signal, Text, View } from "nsh";
import type {
  ContextUsageSnapshot,
  ModelInfo,
  SessionSummary,
  WorkspaceEntry,
} from "../../client/types";
import { applyDroneTheme, palette, type InsectId } from "../../theme";
import { HomeScreen, type ResearchComposerSubmitPayload } from "../home";
import {
  WorkbenchShell,
  type ArtifactPreviewInfo,
  type ShellRoute,
  type ViewportMode,
} from "./WorkbenchShell";

const HARNESS_MODELS: readonly ModelInfo[] = [
  { provider: "anthropic", id: "claude-sonnet-4", label: "Claude Sonnet 4", contextWindow: 200_000 },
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

const INITIAL_FILES: readonly WorkspaceEntry[] = [
  { path: "/research/lung-gut-atlas/scripts", name: "scripts", kind: "dir" },
  { path: "/research/lung-gut-atlas/scvi_eval.py", name: "scvi_eval.py", kind: "file", size: 4_820 },
  { path: "/research/lung-gut-atlas/lisi_report.md", name: "lisi_report.md", kind: "file", size: 12_400 },
];

/**
 * Self-contained headless test harness mounting WorkbenchShell + HomeScreen
 * with controllable viewportMode and fixed EditorialClock timestamp via `host.params`.
 */
export default function HomeShellTestHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    viewportMode?: ViewportMode;
    hour?: number;
    defaultInspectorOpen?: boolean;
  };

  const route = signal<ShellRoute>("home");
  const activeBot = signal<InsectId>("bee");
  const selectedModel = signal<string>(HARNESS_MODELS[0]!.id);
  const sessions = signal<readonly SessionSummary[]>([...INITIAL_HARNESS_SESSIONS]);
  const activeSessionId = signal<string | null>("sess-lung");
  const contextUsage = signal<ContextUsageSnapshot>({
    usedTokens: 42_680,
    maxTokens: 200_000,
    ratio: 0.2134,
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
      activeSessionId={activeSessionId()}
      onNewSession={() => {
        activeSessionId.set(null);
        route.set("home");
      }}
      onSelectSession={(id) => {
        activeSessionId.set(id);
        route.set("conversation");
      }}
      onArchiveSession={handleArchiveSession}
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
        { id: "driver", align: "left", label: "Mock 演示", tone: "ok", testID: "statusbar-driver" },
        { id: "project", align: "left", label: "肺肠轴单细胞多组学", detail: "(lung-gut-atlas)", onPress: () => route.set("projects"), testID: "statusbar-project" },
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
