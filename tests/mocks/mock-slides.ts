import type { DroneSlidesClient, SlideHistoryListResult, SlideLockResult } from "../../src/client/slides-client";
import type {
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlideExportNativeResult,
  SlideInspectResult,
  SlideMutationResult,
  SlidePagePreviewResult,
  SlideRevisionDiffResult,
  SlideRuntimeStatus,
} from "../../src/client/protocol.generated";

export function createMockSlidesApi(): DroneSlidesClient {
  let seq = 1;
  const lockedSlides = new Set<string>();
  const makeMut = (deckId: string, summary: string, slideIndex = 1): SlideMutationResult => {
    const revId = `r${String(++seq).padStart(4, "0")}`;
    return {
      deckId,
      headRevId: revId,
      slideIndex,
      slideId: `slide_${String(slideIndex).padStart(2, "0")}`,
      revision: {
        revId,
        parentRevId: `r${String(seq - 1).padStart(4, "0")}`,
        actor: "user",
        source: "canvas_edit",
        summary,
        touchedSlides: [`slide_${String(slideIndex).padStart(2, "0")}`],
        createdAt: Date.now(),
      },
    };
  };
  const runtime: SlideRuntimeStatus = {
    installed: true,
    skillDir: "/tmp/mock-ppt-master",
    skillVersion: "8.2.0",
    installedCommit: "abc12345",
    latestCommit: "abc12345",
    updateAvailable: false,
    guardStatus: "ok",
    venvReady: true,
    agplClean: true,
    uv: { available: true, version: "0.5.0" },
    libreOffice: { available: false },
    pdftoppm: { available: false },
    templatesDir: "/tmp/mock-templates",
  };
  return {
    getRuntimeStatus: async () => runtime,
    installRuntime: async () => runtime,
    upgradeRuntime: async () => runtime,
    listTemplates: async () => [],
    importTemplate: async () => ({ id: "tpl-1", name: "mock.pptx", relativePath: "mock.pptx", sizeBytes: 1024, updatedAt: Date.now() }),
    listDecks: async () => [],
    createDeck: async (input) => {
      const deck: SlideDeckRecord = {
        id: "deck-mock",
        slug: "mock-deck",
        title: input.title,
        bindingMode: input.bindingMode,
        workspaceCwd: input.projectCwd ?? "/tmp/mock-slides",
        deckDir: "/tmp/mock-slides/mock-deck",
        sessionId: "sess-mock-slides",
        aspectRatio: input.aspectRatio ?? "16:9",
        generationMode: input.generationMode ?? "quick",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      return { deck };
    },
    updateDeck: async (input) => ({
      id: input.deckId,
      slug: "mock-deck",
      title: input.title ?? "Mock Deck",
      bindingMode: "standalone",
      workspaceCwd: "/tmp/mock-slides",
      deckDir: "/tmp/mock-slides/mock-deck",
      sessionId: "sess-mock-slides",
      aspectRatio: "16:9",
      generationMode: "quick",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      archived: input.archived,
    }),
    getDeckSnapshot: async (input): Promise<SlideDeckSnapshot> => ({
      deck: {
        id: input.deckId,
        slug: "mock-deck",
        title: "Mock Deck",
        bindingMode: "standalone",
        workspaceCwd: "/tmp/mock-slides",
        deckDir: "/tmp/mock-slides/mock-deck",
        sessionId: "sess-mock-slides",
        aspectRatio: "16:9",
        generationMode: "quick",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
      slides: [
        { index: 1, id: "slide_01", title: "Slide 1", stage: "draft", svgRelativePath: "svg_output/slide_01.svg", hasNote: false, updatedAt: Date.now() },
      ],
      pptxFiles: [],
      hasDesignSpec: false,
      revision: seq,
      headRevId: `r${String(seq).padStart(4, "0")}`,
    }),
    unwatchDeck: async () => ({ ok: true as const }),
    readSlidePreview: async (input): Promise<SlidePagePreviewResult> => ({
      deckId: input.deckId,
      index: input.index,
      svgRelativePath: `svg_output/slide_${String(input.index).padStart(2, "0")}.svg`,
      svgContent: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1280 720"><text id="el_t01" x="80" y="120" font-size="36">Slide ${input.index}</text></svg>`,
      noteContent: "",
      noteSource: "none",
      revision: seq,
    }),
    readSlideThumbnail: async (input) => ({ dataUrl: null, fallbackTitle: `Slide ${input.index}` }),
    saveSlideNote: async (input) => ({ saved: true as const, relativePath: `notes/slide_${String(input.index).padStart(2, "0")}.md` }),
    openPptx: async () => ({ ok: true as const, path: "/tmp/mock-slides/mock-deck/exports/deck.pptx" }),
    buildActionPrompt: async () => ({ prompt: "Mock slide action" }),
    inspectSlide: async (input): Promise<SlideInspectResult> => ({
      deckId: input.deckId,
      headRevId: `r${String(seq).padStart(4, "0")}`,
      slideIndex: input.slideIndex,
      slideId: `slide_${String(input.slideIndex).padStart(2, "0")}`,
      svgRelativePath: `svg_output/slide_${String(input.slideIndex).padStart(2, "0")}.svg`,
      viewBox: { x: 0, y: 0, w: 1280, h: 720 },
      notePreview: "",
      elements: [],
    }),
    listHistory: async (): Promise<SlideHistoryListResult> => ({
      headRevId: `r${String(seq).padStart(4, "0")}`,
      undoCursorRevId: `r${String(seq).padStart(4, "0")}`,
      canUndo: seq > 1,
      canRedo: false,
      revisions: [],
      userEditGuards: Object.fromEntries(
        Array.from(lockedSlides).map((id) => [
          id,
          { lastUserRevId: `r${String(seq).padStart(4, "0")}`, lastUserAt: Date.now(), touchedElements: [], summary: "Locked", lockedByUser: true },
        ]),
      ),
    }),
    diffRevisions: async (input): Promise<SlideRevisionDiffResult> => ({
      fromRev: input.fromRev,
      toRev: input.toRev,
      addedSlides: [],
      removedSlides: [],
      changedSlides: [],
    }),
    patchElements: async (input) => makeMut(input.deckId, input.summary ?? "Patch elements", input.slideIndex),
    manageSlides: async (input) => makeMut(input.deckId, input.summary ?? `Manage slides: ${input.action.op}`),
    undo: async (input) => makeMut(input.deckId, "Undo"),
    redo: async (input) => makeMut(input.deckId, "Redo"),
    rollback: async (input) => makeMut(input.deckId, input.summary ?? `Rollback ${input.targetRev}`, input.slideIndex ?? 1),
    checkpoint: async (input) => makeMut(input.deckId, input.label),
    setSlideLock: async (input): Promise<SlideLockResult> => {
      const slideId = `slide_${String(input.slideIndex).padStart(2, "0")}`;
      if (input.locked) lockedSlides.add(slideId);
      else lockedSlides.delete(slideId);
      return { deckId: input.deckId, slideId, locked: input.locked };
    },
    exportPptx: async (): Promise<SlideExportNativeResult> => ({
      ok: true,
      outputPath: "/tmp/mock-slides/mock-deck/exports/deck.pptx",
      relativePath: "exports/deck.pptx",
      fileSizeBytes: 65536,
      mode: "native",
      nativeObjects: { tables: 1, charts: 1, formulas: 0 },
      warnings: [],
      durationMs: 250,
    }),
  };
}
