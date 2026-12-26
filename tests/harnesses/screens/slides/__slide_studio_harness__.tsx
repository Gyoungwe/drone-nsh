import { host, mount, signal, Text, View } from "nsh";
import { getStagedCommentRefsForSession } from "../../../../src/app/artifact-comments-staging";
import { pendingSlideDraft, registerSlideStudioNavigator, stagePendingSlideDraft } from "../../../../src/app/slide-studio-linkage";
import type { DroneEvent, ProjectSpace } from "../../../../src/client";
import type {
  CreateSlideDeckInput,
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlidePagePreviewResult,
  SlideRuntimeStatus,
  SlideTemplateInfo,
} from "../../../../src/client/protocol.generated";
import { setLanguage, type Language } from "../../../../src/i18n";
import { ProjectDetailPane } from "../../../../src/screens/projects/ProjectDetailPane";
import { createDockTabBarMetrics, DockTabBarTrailingSlot } from "../../../../src/screens/shell/dock-tab-bar-chrome";
import { SlideStudioScreen } from "../../../../src/screens/slides/SlideStudioScreen";
import { applyDroneTheme } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const MOCK_PROJECTS: readonly ProjectSpace[] = [
  { id: "proj-1", name: "单细胞转录组课题", cwd: "/tmp/proj-scrna", trusted: true, goals: [], sessionCount: 1 },
];

const MOCK_DECKS: readonly SlideDeckRecord[] = [
  {
    id: "deck-proj",
    slug: "scrna-midterm",
    title: "单细胞中期汇报",
    bindingMode: "project-bound",
    workspaceCwd: "/tmp/proj-scrna",
    deckDir: "/tmp/proj-scrna/presentations/scrna-midterm",
    projectId: "proj-1",
    projectName: "单细胞转录组课题",
    sessionId: "sess-deck-proj",
    aspectRatio: "16:9",
    generationMode: "quick",
    createdAt: Date.now() - 3_600_000,
    updatedAt: Date.now() - 120_000,
  },
  {
    id: "deck-solo",
    slug: "grant-defense",
    title: "青年基金答辩",
    bindingMode: "standalone",
    workspaceCwd: "/tmp/slides/grant-defense",
    deckDir: "/tmp/slides/grant-defense",
    sessionId: "sess-deck-solo",
    aspectRatio: "16:9",
    generationMode: "guided",
    createdAt: Date.now() - 7_200_000,
    updatedAt: Date.now() - 300_000,
  },
];

function makeRuntime(installed: boolean, updateAvailable = false): SlideRuntimeStatus {
  return {
    installed,
    skillDir: "/tmp/skills/ppt-master",
    skillVersion: installed ? "8.2.0" : undefined,
    installedCommit: installed ? "abc12345" : null,
    latestCommit: updateAvailable ? "def67890" : "abc12345",
    updateAvailable,
    guardStatus: installed ? "ok" : "not_installed",
    venvReady: installed,
    agplClean: true,
    uv: { available: true, version: "0.5.0" },
    libreOffice: { available: false },
    pdftoppm: { available: false },
    templatesDir: "/tmp/drone/slides/templates",
  };
}

export default function SlideStudioHarness() {
  applyDroneTheme();
  const params = (host.params ?? {}) as {
    mode?: "onboarding" | "onboarding-fail" | "onboarding-draft" | "gallery" | "stage" | "stage-race" | "entries";
    language?: Language;
    stageWidth?: number;
  };
  setLanguage(params.language ?? "zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(event: DroneEvent) => void>();
  const origSub = client.events.subscribe.bind(client.events);
  client.events.subscribe = (cb) => {
    listeners.add(cb);
    const unsub = origSub(cb);
    return () => { listeners.delete(cb); unsub(); };
  };
  const emit = (ev: DroneEvent) => { for (const cb of listeners) cb(ev); };

  const installedSig = signal(params.mode === "gallery" || params.mode === "stage" || params.mode === "stage-race");
  const decksList = signal<SlideDeckRecord[]>([...MOCK_DECKS]);
  const templatesList = signal<SlideTemplateInfo[]>([
    { id: "tpl-lab", name: "课题组母版.pptx", relativePath: "lab.pptx", sizeBytes: 42_000, updatedAt: Date.now() },
  ]);
  const savedNoteLog = signal("");
  const upgradedCount = signal(0);
  const createdDeckLog = signal("");
  const revealFolderLog = signal("");
  const unwatchCount = signal(0);
  const watchCount = signal(0);
  const savedCommentRelPath = signal("");
  const commentListCalls = signal(0);
  const studioActive = signal(true);
  const navigatedRoute = signal("projects");
  const snapshotRev = signal(1);
  let installAttempts = 0;
  let resolveSlowSlide1: ((res: SlidePagePreviewResult) => void) | null = null;

  if (params.mode === "onboarding-draft") {
    stagePendingSlideDraft({
      bindingMode: "project-bound",
      projectId: "proj-1",
      projectName: "单细胞转录组课题",
      projectCwd: "/tmp/proj-scrna",
      prefillTitle: "单细胞转录组课题",
    });
  }

  client.workspace.listFiles = async () => [
    { name: "volcano.png", path: "/tmp/proj-scrna/volcano.png", kind: "file" },
    { name: "deg.csv", path: "/tmp/proj-scrna/deg.csv", kind: "file" },
  ];
  client.workspace.revealInFolder = async (input) => {
    const p = typeof input === "string" ? input : input.path;
    revealFolderLog.set(p);
    return { ok: true, path: p };
  };
  Object.assign(client, {
    comments: {
      list: async (input: { relativePath: string }) => {
        commentListCalls.set(commentListCalls() + 1);
        return [{
          id: "persisted-c1",
          projectCwd: "/tmp/proj-scrna/presentations/scrna-midterm",
          relativePath: input.relativePath,
          anchor: { kind: "image_pin" as const, x: 0.5, y: 0.5, page: 1 },
          body: "历史批注",
          status: "draft" as const,
          createdAt: Date.now() - 60_000,
          updatedAt: Date.now() - 60_000,
        }];
      },
      save: async (input: { id?: string; projectCwd: string; relativePath: string; anchor: unknown; body: string }) => {
        savedCommentRelPath.set(input.relativePath);
        return {
          id: input.id ?? "saved-c1",
          projectCwd: input.projectCwd,
          relativePath: input.relativePath,
          anchor: input.anchor,
          body: input.body,
          status: "draft" as const,
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
      },
      delete: async () => ({ deleted: true as const }),
      resolve: async () => ({} as never),
      reanchor: async () => ({} as never),
    },
  });
  client.literature.list = async () => [
    {
      id: "paper-1",
      title: "Spatial Transcriptomics Atlas",
      authors: "Li et al.",
      year: 2026,
      journal: "Nature",
      doi: "10.1000/test",
      verification: "verified",
      abstractZh: "空间转录组图谱",
      abstractEn: "Spatial transcriptomics atlas",
      previewKind: "pdf",
      previewPath: "/tmp/paper-1.pdf",
      tags: [],
      category: "bio",
    },
  ];
  client.knowledge.tree = async () => [
    { id: "note-1", title: "experiment-log.md", path: "notes/experiment-log.md", kind: "note" },
  ];

  const slidesApi = {
    getRuntimeStatus: async () => makeRuntime(installedSig(), upgradedCount() === 0),
    installRuntime: async () => {
      installAttempts += 1;
      emit({ type: "slide_runtime_progress", phase: "downloading", percent: 40, message: "正在获取组件" });
      if (params.mode === "onboarding-fail" && installAttempts === 1) {
        throw new Error("uv venv network timeout in nsh rpc");
      }
      installedSig.set(true);
      emit({ type: "slide_runtime_progress", phase: "ready", percent: 100, message: "准备就绪" });
      return makeRuntime(true);
    },
    upgradeRuntime: async () => {
      upgradedCount.set(upgradedCount() + 1);
      return makeRuntime(true, false);
    },
    listTemplates: async () => templatesList(),
    importTemplate: async () => {
      const tpl: SlideTemplateInfo = { id: "tpl-new", name: "新模板.pptx", relativePath: "new.pptx", sizeBytes: 18_000, updatedAt: Date.now() };
      templatesList.set([...templatesList(), tpl]);
      return tpl;
    },
    listDecks: async () => decksList(),
    createDeck: async (input: CreateSlideDeckInput) => {
      createdDeckLog.set(`${input.bindingMode}:${input.title}:${input.assets?.length ?? 0}`);
      const deck: SlideDeckRecord = {
        id: "deck-created",
        slug: "created-deck",
        title: input.title,
        bindingMode: input.bindingMode,
        workspaceCwd: input.projectCwd ?? "/tmp/slides/created-deck",
        deckDir: input.projectCwd ? `${input.projectCwd}/presentations/created-deck` : "/tmp/slides/created-deck",
        projectId: input.projectId,
        projectName: input.bindingMode === "project-bound" ? "单细胞转录组课题" : undefined,
        sessionId: "sess-created",
        aspectRatio: "16:9",
        generationMode: input.generationMode ?? "quick",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      decksList.set([deck, ...decksList()]);
      return { deck, initialPrompt: "Create slides" };
    },
    updateDeck: async (input: { deckId: string; title?: string; archived?: boolean }) => {
      const next = decksList().map((d) =>
        d.id === input.deckId ? { ...d, title: input.title ?? d.title, archived: input.archived ?? d.archived } : d,
      );
      decksList.set(next);
      return next.find((d) => d.id === input.deckId)!;
    },
    getDeckSnapshot: async (input: { deckId: string; watch?: boolean }): Promise<SlideDeckSnapshot> => {
      if (input.watch) watchCount.set(watchCount() + 1);
      const deck = decksList().find((d) => d.id === input.deckId) ?? MOCK_DECKS[0]!;
      return {
        deck,
        slides: [
          { index: 1, id: "slide_01_cover", title: snapshotRev() > 1 ? "封面已热更新" : "封面", stage: "final", svgRelativePath: "svg_final/slide_01_cover.svg", reviewPngRelativePath: "review/slide_01_cover.png", hasNote: true, updatedAt: Date.now() },
          { index: 2, id: "slide_02_results", title: "差异表达结果", stage: "draft", svgRelativePath: "svg_output/slide_02_results.svg", hasNote: false, updatedAt: Date.now() },
        ],
        pptxFiles: [{ name: "deck.pptx", relativePath: "deck.pptx", sizeBytes: 120_000, updatedAt: Date.now() }],
        hasDesignSpec: true,
        revision: snapshotRev(),
      };
    },
    unwatchDeck: async () => {
      unwatchCount.set(unwatchCount() + 1);
      return { ok: true as const };
    },
    readSlidePreview: async (input: { deckId: string; index: number }): Promise<SlidePagePreviewResult> => {
      const makeRes = (idx: number): SlidePagePreviewResult => ({
        deckId: input.deckId,
        index: idx,
        svgRelativePath: idx === 1 ? "svg_final/slide_01_cover.svg" : "svg_output/slide_02_results.svg",
        svgContent: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 900"><text x="80" y="120">Slide ${idx} Rev ${snapshotRev()}</text></svg>`,
        reviewPngAbsolutePath: idx === 1 ? "/tmp/review/slide_01_cover.png" : undefined,
        noteContent: idx === 1 ? "第一页开场备注" : "第二页结果备注",
        noteSource: "file",
        revision: snapshotRev(),
      });
      if (params.mode === "stage-race" && input.index === 1 && !resolveSlowSlide1) {
        return new Promise((resolve) => { resolveSlowSlide1 = resolve; });
      }
      return makeRes(input.index);
    },
    readSlideThumbnail: async (input: { index: number }) => ({
      dataUrl:
        params.mode === "stage" && input.index === 1
          ? "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAxNjAwIDkwMCI+PHJlY3Qgd2lkdGg9IjE2MDAiIGhlaWdodD0iOTAwIiBmaWxsPSIjZmZmIi8+PC9zdmc+"
          : null,
      fallbackTitle: input.index === 1 ? "封面" : "差异表达结果",
    }),
    saveSlideNote: async (input: { index: number; content: string }) => {
      savedNoteLog.set(`${input.index}:${input.content}`);
      return { saved: true as const, relativePath: `notes/slide_0${input.index}.md` };
    },
    openPptx: async () => ({ ok: true as const, path: "/tmp/proj-scrna/presentations/scrna-midterm/deck.pptx" }),
    buildActionPrompt: async () => ({ prompt: "请导出 .pptx" }),
  };

  Object.assign(client, { slides: slidesApi });

  if (params.mode === "entries") {
    registerSlideStudioNavigator({
      openSlidesRoute: () => navigatedRoute.set("slides"),
      getActiveContext: () => ({
        projectId: "proj-1",
        projectName: "单细胞转录组课题",
        projectCwd: "/tmp/proj-scrna",
        sessionId: "sess-active-1",
        sessionTitle: "单细胞聚类讨论",
      }),
    });
    const metrics = createDockTabBarMetrics();
    return (
      <View style={{ flex: 1 }}>
        <Text testID="harness-route">{navigatedRoute()}</Text>
        <Text testID="harness-draft">{pendingSlideDraft()?.prefillTitle ?? ""}</Text>
        <Text testID="harness-draft-session">{pendingSlideDraft()?.sourceSessionId ?? ""}</Text>
        <View style={{ height: 40, flexDirection: "row", alignItems: "center" }}>
          <DockTabBarTrailingSlot
            panel="session:sess-active-1"
            groupPanels={["session:sess-active-1"]}
            corners={{ topLeftPanels: new Set(), topRightPanels: new Set(["session:sess-active-1"]), topRowPanels: new Set(["session:sess-active-1"]) }}
            metrics={metrics}
            sidebarOpen={true}
            showInspectorToggle={false}
            inspectorOpen={false}
            route="conversation"
          />
        </View>
        <ProjectDetailPane
          project={MOCK_PROJECTS[0]!}
          sessions={[]}
          archivedCount={0}
          notice={null}
          renaming={false}
          nameDraft=""
          onStartRename={() => undefined}
          onNameDraftChange={() => undefined}
          onSaveRename={() => undefined}
          onCancelRename={() => undefined}
          migrateOpen={false}
          cwdDraft=""
          choosing={false}
          onToggleMigrate={() => undefined}
          onCwdDraftChange={() => undefined}
          onPickMigrateFolder={() => undefined}
          onCancelMigrate={() => undefined}
          onConfirmMigrate={() => undefined}
          confirmArchive={false}
          archiving={false}
          onToggleTrusted={() => undefined}
          onRequestArchive={() => undefined}
          onCancelArchive={() => undefined}
          onConfirmArchive={() => undefined}
          onCreateSession={() => undefined}
          onOpenSession={() => undefined}
          editingBg={false}
          bgDraft=""
          onStartEditBg={() => undefined}
          onBgDraftChange={() => undefined}
          onCancelEditBg={() => undefined}
          onSaveBg={() => undefined}
          newGoalDraft=""
          editingGoalId={null}
          editingGoalDraft=""
          onNewGoalDraftChange={() => undefined}
          onAddGoal={() => undefined}
          onToggleGoal={() => undefined}
          onStartEditGoal={() => undefined}
          onEditingGoalDraftChange={() => undefined}
          onSaveGoalEdit={() => undefined}
          onCancelGoalEdit={() => undefined}
          onDeleteGoal={() => undefined}
          onOpenCreate={() => undefined}
        />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
        <Text testID="harness-saved-note">{`saved-note:${savedNoteLog()}`}</Text>
        <Text testID="harness-upgraded">{`upgraded:${upgradedCount()}`}</Text>
        <Text testID="harness-created-deck">{`created-deck:${createdDeckLog()}`}</Text>
        <Text testID="harness-reveal-folder">{`reveal:${revealFolderLog()}`}</Text>
        <Text testID="harness-watch-stats">{`watch:${watchCount()}|unwatch:${unwatchCount()}`}</Text>
        <Text testID="harness-comment-stats">{`clist:${commentListCalls()}|crel:${savedCommentRelPath()}`}</Text>
        <Text testID="harness-staged-comments">{`staged:${getStagedCommentRefsForSession("sess-deck-proj").length}`}</Text>
        <Text testID="harness-toggle-active" onPress={() => studioActive.set(!studioActive())}>toggle-active</Text>
        <Text testID="harness-trigger-deck-update" onPress={() => {
          snapshotRev.set(snapshotRev() + 1);
          emit({ type: "slide_deck_updated", deckId: "deck-proj", reason: "slides", revision: snapshotRev(), updatedAt: Date.now() });
        }}>trigger-update</Text>
        <Text testID="harness-resolve-slow-slide1" onPress={() => {
          resolveSlowSlide1?.({
            deckId: "deck-proj",
            index: 1,
            svgRelativePath: "svg_final/slide_01_cover.svg",
            svgContent: "<svg><text>Stale Slide 1</text></svg>",
            noteContent: "STALE_SLIDE_1",
            noteSource: "file",
            revision: 1,
          });
          resolveSlowSlide1 = null;
        }}>resolve-slow</Text>
      </View>
      <SlideStudioScreen
        client={client}
        active={studioActive()}
        stageWidth={typeof params.stageWidth === "number" ? params.stageWidth : 1280}
        projects={MOCK_PROJECTS}
        onOpenSlidesRoute={() => navigatedRoute.set("slides")}
      />
    </View>
  );
}

mount(SlideStudioHarness);
