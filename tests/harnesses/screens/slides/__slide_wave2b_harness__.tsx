import { host, mount, signal, Text, View } from "nsh";
import type {
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlideRevisionDiffResult,
  SlideRevisionSummary,
} from "../../../../src/client/protocol.generated";
import { setLanguage } from "../../../../src/i18n";
import { SlideHistoryDrawer } from "../../../../src/screens/slides/SlideHistoryDrawer";
import { SlideStudioScreen } from "../../../../src/screens/slides/SlideStudioScreen";
import { diffCacheKey } from "../../../../src/screens/slides/use-slide-edit-history";
import { applyDroneTheme } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

const BASE_DECK: SlideDeckRecord = {
  id: "deck-w2b",
  slug: "w2b-deck",
  title: "Wave 2B Deck",
  bindingMode: "standalone",
  workspaceCwd: "/tmp/w2b",
  deckDir: "/tmp/w2b",
  sessionId: "sess-w2b",
  aspectRatio: "16:9",
  generationMode: "quick",
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

const REVISIONS: readonly SlideRevisionSummary[] = [
  {
    revId: "r0001",
    parentRevId: null,
    actor: "system",
    source: "baseline",
    summary: "初始基线版本",
    touchedSlides: ["slide_01"],
    createdAt: 1700000001000,
  },
  {
    revId: "r0002",
    parentRevId: "r0001",
    actor: "agent",
    source: "agent_tool",
    summary: "AI 助手优化第 1 页标题与配色",
    touchedSlides: ["slide_01"],
    checkpointLabel: "组会初稿",
    createdAt: 1700000002000,
  },
  {
    revId: "r0003",
    parentRevId: "r0002",
    actor: "user",
    source: "canvas_edit",
    summary: "手动调整第 1 页文本框位置",
    touchedSlides: ["slide_01"],
    createdAt: 1700000003000,
  },
];

const DIFF_R2: SlideRevisionDiffResult = {
  fromRev: "r0001",
  toRev: "r0002",
  addedSlides: ["slide_02"],
  removedSlides: [],
  changedSlides: [
    {
      slideId: "slide_01",
      elementDiffs: [{ id: "el_t01", change: "text", before: "Old", after: "New" }],
      notesChanged: true,
    },
  ],
};

export default function SlideWave2BHarness() {
  applyDroneTheme();
  setLanguage("zh");
  const mode = ((host.params as { mode?: string } | undefined)?.mode ?? "studio") as "drawer" | "studio";
  const log = signal<string[]>([]);
  const pushLog = (entry: string) => log.set([...log(), entry]);

  if (mode === "drawer") {
    const diffs = signal<Readonly<Record<string, SlideRevisionDiffResult>>>({});
    return (
      <View style={{ flex: 1 }}>
        <Text testID="w2b-log">{log().join("|")}</Text>
        <SlideHistoryDrawer
          open={true}
          compact={false}
          headRevId="r0003"
          currentSlideIndex={1}
          revisions={REVISIONS}
          diffs={diffs()}
          diffLoadingRev={null}
          busy={false}
          onClose={() => pushLog("close")}
          onCheckpoint={(label) => pushLog(`checkpoint:${label}`)}
          onSelectRevision={(rev) => {
            pushLog(`select:${rev.revId}`);
            if (rev.revId === "r0002" && rev.parentRevId) {
              diffs.set({ ...diffs(), [diffCacheKey(rev.parentRevId, rev.revId)]: DIFF_R2 });
            }
          }}
          onRollback={(targetRev, scope) => pushLog(`rollback:${targetRev}:${scope}`)}
        />
      </View>
    );
  }

  let head = "r0003";
  let canUndoVal = true;
  let canRedoVal = false;
  let hasPptx = false;
  let chatSendCount = 0;
  let buildPromptCount = 0;
  let exportRpcCount = 0;

  const baseClient = createMockFixtureDriver();
  const baseSlides = baseClient.slides!;
  const baseSessions = baseClient.sessions;

  const client = {
    ...baseClient,
    sessions: {
      ...baseSessions,
      send: async (...args: Parameters<typeof baseSessions.send>) => {
        chatSendCount += 1;
        pushLog(`chat-send:${chatSendCount}`);
        return baseSessions.send(...args);
      },
    },
    slides: {
      ...baseSlides,
      listDecks: async () => [BASE_DECK],
      getDeckSnapshot: async (): Promise<SlideDeckSnapshot> => ({
        deck: BASE_DECK,
        slides: [
          { index: 1, id: "slide_01", title: "Cover", stage: "final", svgRelativePath: "svg_output/slide_01.svg", hasNote: false, updatedAt: 1 },
        ],
        pptxFiles: hasPptx ? [{ name: "w2b-native.pptx", relativePath: "exports/w2b-native.pptx", sizeBytes: 4096, updatedAt: 1 }] : [],
        hasDesignSpec: true,
        revision: 3,
        headRevId: head,
      }),
      listHistory: async () => ({
        headRevId: head,
        undoCursorRevId: head,
        canUndo: canUndoVal,
        canRedo: canRedoVal,
        revisions: REVISIONS,
        userEditGuards: {},
      }),
      diffRevisions: async () => DIFF_R2,
      undo: async (input: { readonly deckId: string; readonly expectedHeadRev?: string }) => {
        pushLog(`undo:${input.expectedHeadRev ?? "none"}`);
        head = "r0002";
        canUndoVal = true;
        canRedoVal = true;
        return { deckId: input.deckId, headRevId: head, revision: REVISIONS[1]! };
      },
      redo: async (input: { readonly deckId: string; readonly expectedHeadRev?: string }) => {
        pushLog(`redo:${input.expectedHeadRev ?? "none"}`);
        head = "r0003";
        canUndoVal = true;
        canRedoVal = false;
        return { deckId: input.deckId, headRevId: head, revision: REVISIONS[2]! };
      },
      buildActionPrompt: async () => {
        buildPromptCount += 1;
        pushLog(`build-prompt:${buildPromptCount}`);
        return { prompt: "legacy" };
      },
      exportPptx: async (input: { readonly deckId: string; readonly mode?: string; readonly nativeChartsAndTables?: boolean }) => {
        exportRpcCount += 1;
        hasPptx = true;
        pushLog(`export:${exportRpcCount}:${input.mode}:${String(input.nativeChartsAndTables)}`);
        return {
          ok: true as const,
          outputPath: "/tmp/w2b/exports/w2b-native.pptx",
          relativePath: "exports/w2b-native.pptx",
          fileSizeBytes: 81920,
          mode: "native" as const,
          nativeObjects: { tables: 2, charts: 1, formulas: 1 },
          warnings: [],
          durationMs: 180,
        };
      },
      openPptx: async () => {
        pushLog("open-pptx");
        return { ok: true as const, path: "/tmp/w2b/exports/w2b-native.pptx" };
      },
    },
  };

  return (
    <View style={{ flex: 1 }}>
      <Text testID="w2b-log">{log().join("|")}</Text>
      <SlideStudioScreen client={client} active={true} stageWidth={1280} />
    </View>
  );
}

mount(SlideWave2BHarness);
