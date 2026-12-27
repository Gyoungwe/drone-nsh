import { describe, expect, open, test } from "nsh/test";
import { signal } from "nsh";
import type { DroneClient } from "../../client";
import type {
  SlideDeckSnapshot,
  SlideExportNativeResult,
  SlidePagePreviewResult,
  SlideRevisionDiffResult,
  SlideRevisionSummary,
} from "../../client/protocol.generated";
import { setLanguage } from "../../i18n";
import { formatSlideElementChangeLabel } from "./slide-chart-labels";
import { createSlideEditHistory, formatExportFilename, formatNativeObjectsSummary } from "./use-slide-edit-history";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_wave2b_harness__.tsx";

const flush = () => new Promise((r) => setTimeout(r, 15));

function makeSnapshot(deckId: string, headRevId = "r0002"): SlideDeckSnapshot {
  return {
    deck: {
      id: deckId,
      slug: deckId,
      title: `Deck ${deckId}`,
      bindingMode: "standalone",
      workspaceCwd: `/tmp/${deckId}`,
      deckDir: `/tmp/${deckId}`,
      sessionId: `sess-${deckId}`,
      aspectRatio: "16:9",
      generationMode: "quick",
      createdAt: 1,
      updatedAt: 1,
    },
    slides: [
      { index: 1, id: "slide_01", title: "Cover", stage: "final", svgRelativePath: "svg_output/slide_01.svg", hasNote: false, updatedAt: 1 },
      { index: 2, id: "slide_02", title: "Data", stage: "draft", svgRelativePath: "svg_output/slide_02.svg", hasNote: false, updatedAt: 2 },
    ],
    pptxFiles: [],
    hasDesignSpec: true,
    revision: 2,
    headRevId,
  };
}

describe("Slide Studio Wave 2B: useSlideEditHistory, SlideHistoryDrawer, Toolbar & Deterministic Export", () => {
  test("useSlideEditHistory loads history, forwards expectedHeadRev, caches diffs, and supports undo/redo/rollback/checkpoint", async () => {
    setLanguage("zh");
    const deckId = signal<string | null>("deck-a");
    const snapshot = signal<SlideDeckSnapshot | null>(makeSnapshot("deck-a", "r0002"));
    const currentIndex = signal(1);
    const patchedSvgs: string[] = [];
    const calls: string[] = [];
    let diffCalls = 0;

    const rev1: SlideRevisionSummary = {
      revId: "r0001", parentRevId: null, actor: "system", source: "baseline",
      summary: "基线", touchedSlides: ["slide_01"], createdAt: 1000,
    };
    const rev2: SlideRevisionSummary = {
      revId: "r0002", parentRevId: "r0001", actor: "user", source: "canvas_edit",
      summary: "改标题", touchedSlides: ["slide_01"], createdAt: 2000,
    };
    let head = "r0002";
    let canUndo = true;
    let canRedo = false;

    const mockClient = {
      driverKind: "mock",
      events: { subscribe: () => () => {} },
      slides: {
        listHistory: async () => ({
          headRevId: head, undoCursorRevId: head, canUndo, canRedo,
          revisions: [rev1, rev2],
          userEditGuards: { slide_01: { lastUserRevId: "r0002", lastUserAt: 2000, touchedElements: ["el_t01"], summary: "改标题", lockedByUser: true } },
        }),
        getDeckSnapshot: async () => makeSnapshot("deck-a", head),
        readSlidePreview: async (): Promise<SlidePagePreviewResult> => ({
          deckId: "deck-a", index: 1, svgRelativePath: "svg_output/slide_01.svg",
          svgContent: "<svg/>", noteContent: "", noteSource: "none", revision: 3,
        }),
        readSlideThumbnail: async () => ({ dataUrl: "data:image/png;base64,AA==", fallbackTitle: "Cover" }),
        patchElements: async (input: { readonly expectedHeadRev?: string }) => {
          calls.push(`patch:${input.expectedHeadRev}`);
          head = "r0003";
          return { deckId: "deck-a", headRevId: head, slideIndex: 1, svgContent: "<svg id='updated'/>", revision: rev2 };
        },
        undo: async (input: { readonly expectedHeadRev?: string }) => {
          calls.push(`undo:${input.expectedHeadRev}`);
          head = "r0002"; canRedo = true;
          return { deckId: "deck-a", headRevId: head, revision: rev2 };
        },
        redo: async (input: { readonly expectedHeadRev?: string }) => {
          calls.push(`redo:${input.expectedHeadRev}`);
          head = "r0003"; canRedo = false;
          return { deckId: "deck-a", headRevId: head, revision: rev2 };
        },
        rollback: async (input: { readonly targetRev: string; readonly scope: string; readonly slideIndex?: number; readonly expectedHeadRev?: string }) => {
          calls.push(`rollback:${input.targetRev}:${input.scope}:${input.slideIndex ?? "all"}:${input.expectedHeadRev}`);
          head = "r0004";
          return { deckId: "deck-a", headRevId: head, revision: rev1 };
        },
        checkpoint: async (input: { readonly label: string; readonly expectedHeadRev?: string }) => {
          calls.push(`checkpoint:${input.label}:${input.expectedHeadRev}`);
          head = "r0005";
          return { deckId: "deck-a", headRevId: head, revision: rev2 };
        },
        diffRevisions: async (): Promise<SlideRevisionDiffResult> => {
          diffCalls += 1;
          return { fromRev: "r0001", toRev: "r0002", addedSlides: [], removedSlides: [], changedSlides: [{ slideId: "slide_01", elementDiffs: [{ id: "el_t01", change: "text" }], notesChanged: false }] };
        },
      },
    } as unknown as DroneClient;

    const ctrl = createSlideEditHistory({
      client: () => mockClient,
      active: () => true,
      deckId,
      snapshot,
      currentIndex,
      onSvgPatched: (svg) => patchedSvgs.push(svg),
    });

    await ctrl.refreshHistory("deck-a");
    expect(ctrl.headRevId()).toBe("r0002");
    expect(ctrl.canUndo()).toBe(true);
    expect(ctrl.lockedSlideIds()).toEqual({ slide_01: true });

    await ctrl.patchElements({ slideIndex: 1, ops: [{ op: "update_text", elementId: "el_t01", text: "Hi" }], summary: "改字" });
    expect(calls[0]).toBe("patch:r0002");
    expect(ctrl.headRevId()).toBe("r0003");
    expect(patchedSvgs).toEqual(["<svg id='updated'/>"]);

    await ctrl.undo();
    expect(calls[1]).toBe("undo:r0003");
    expect(ctrl.canRedo()).toBe(true);

    await ctrl.redo();
    expect(calls[2]).toBe("redo:r0002");

    await ctrl.rollback("r0001", "slide", 2);
    expect(calls[3]).toBe("rollback:r0001:slide:2:r0003");

    await ctrl.rollback("r0001", "deck");
    expect(calls[4]).toBe("rollback:r0001:deck:all:r0004");

    await ctrl.checkpoint("组会定稿");
    expect(calls[5]).toBe("checkpoint:组会定稿:r0004");

    // Diff caching prevents duplicate RPCs
    const d1 = await ctrl.loadDiffForRevision(rev2);
    const d2 = await ctrl.loadDiffForRevision(rev2);
    expect(d1?.changedSlides.length).toBe(1);
    expect(d2).toEqual(d1);
    expect(diffCalls).toBe(1);
  });

  test("useSlideEditHistory handles REVISION_CONFLICT refresh, cross-deck race guard, and deterministic native exportPptx", async () => {
    setLanguage("zh");
    const deckId = signal<string | null>("deck-a");
    const snapshot = signal<SlideDeckSnapshot | null>(makeSnapshot("deck-a", "r0002"));
    const currentIndex = signal(1);
    const deckAResolvers: Array<() => void> = [];
    let refreshedSnapshots = 0;

    const mockClient = {
      driverKind: "mock",
      events: { subscribe: () => () => {} },
      slides: {
        listHistory: async (input: { readonly deckId: string }) => {
          if (input.deckId === "deck-a") {
            await new Promise<void>((r) => { deckAResolvers.push(r); });
            return { headRevId: "r0099-stale-a", undoCursorRevId: "r0099-stale-a", canUndo: true, canRedo: false, revisions: [], userEditGuards: {} };
          }
          return { headRevId: "r0001-b", undoCursorRevId: "r0001-b", canUndo: false, canRedo: false, revisions: [], userEditGuards: {} };
        },
        getDeckSnapshot: async (input: { readonly deckId: string }) => {
          refreshedSnapshots += 1;
          return makeSnapshot(input.deckId, "r0005");
        },
        readSlidePreview: async (input: { readonly deckId: string }): Promise<SlidePagePreviewResult> => ({
          deckId: input.deckId, index: 1, svgRelativePath: "svg_output/slide_01.svg",
          svgContent: "<svg/>", noteContent: "", noteSource: "none", revision: 5,
        }),
        readSlideThumbnail: async () => ({ dataUrl: null, fallbackTitle: "Cover" }),
        patchElements: async () => {
          const err = new Error("REVISION_CONFLICT: head changed") as Error & { code?: string };
          err.code = "REVISION_CONFLICT";
          throw err;
        },
        exportPptx: async (): Promise<SlideExportNativeResult> => ({
          ok: true,
          outputPath: "/tmp/deck-b/exports/talk.pptx",
          relativePath: "exports/talk.pptx",
          fileSizeBytes: 51200,
          mode: "native",
          nativeObjects: { tables: 2, charts: 1, formulas: 1 },
          warnings: ["Tier 2 path kept as vector group"],
          durationMs: 120,
        }),
      },
    } as unknown as DroneClient;

    const ctrl = createSlideEditHistory({
      client: () => mockClient,
      active: () => true,
      deckId,
      snapshot,
      currentIndex,
      onSnapshotUpdated: (s) => snapshot.set(s),
    });

    // Cross-deck switch race: start deck-a slow load, switch to deck-b, then resolve deck-a
    const pA = ctrl.refreshHistory("deck-a");
    deckId.set("deck-b");
    snapshot.set(makeSnapshot("deck-b", "r0001-b"));
    await ctrl.refreshHistory("deck-b");
    expect(ctrl.headRevId()).toBe("r0001-b");
    for (const r of deckAResolvers) r();
    await pA;
    await flush();
    expect(ctrl.headRevId()).toBe("r0001-b");

    // REVISION_CONFLICT auto-refreshes snapshot & shows Warm Alabaster warning notice
    await ctrl.patchElements({ slideIndex: 1, ops: [{ op: "delete", elementId: "el_1" }] });
    expect(ctrl.notice()?.tone).toBe("warn");
    expect(ctrl.notice()?.title).toContain("更新");
    expect(refreshedSnapshots).toBeGreaterThan(0);

    // Deterministic exportPptx formats filename, native object counts, and warnings
    const exp = await ctrl.exportPptx();
    expect(exp?.ok).toBe(true);
    expect(formatExportFilename(exp!)).toBe("talk.pptx");
    expect(formatNativeObjectsSummary(exp!.nativeObjects)).toBe("原生对象：2 表格 · 1 图表 · 1 公式");
    expect(ctrl.notice()?.title).toContain("talk.pptx");
    expect(ctrl.notice()?.detail).toBe("原生对象：2 表格 · 1 图表 · 1 公式");
    expect(ctrl.notice()?.canOpenPptx).toBe(true);
    expect(ctrl.notice()?.warnings).toEqual(["Tier 2 path kept as vector group"]);
  });

  test("P1-2 & P2-2: cross-deck mutation/export/diff isolation and USER_EDIT_PROTECTED / SLIDE_LOCKED_BY_USER handling", async () => {
    setLanguage("zh");
    const deckId = signal<string | null>("deck-a");
    const snapshot = signal<SlideDeckSnapshot | null>(makeSnapshot("deck-a", "r0002"));
    const currentIndex = signal(1);
    const rejectDeckAExports: Array<(e: Error) => void> = [];
    const resolveDeckADiffs: Array<() => void> = [];
    const resolveDeckBExports: Array<() => void> = [];
    let historyCalls = 0;
    let snapshotCalls = 0;
    let nextPatchErrorCode: "USER_EDIT_PROTECTED" | "SLIDE_LOCKED_BY_USER" = "USER_EDIT_PROTECTED";

    const mockClient = {
      driverKind: "mock",
      events: { subscribe: () => () => {} },
      slides: {
        listHistory: async (input: { readonly deckId: string }) => {
          historyCalls += 1;
          return { headRevId: `${input.deckId}-r2`, undoCursorRevId: `${input.deckId}-r2`, canUndo: true, canRedo: false, revisions: [], userEditGuards: {} };
        },
        getDeckSnapshot: async (input: { readonly deckId: string }) => {
          snapshotCalls += 1;
          return makeSnapshot(input.deckId, `${input.deckId}-r2`);
        },
        readSlidePreview: async (input: { readonly deckId: string }): Promise<SlidePagePreviewResult> => ({
          deckId: input.deckId, index: 1, svgRelativePath: "svg_output/slide_01.svg",
          svgContent: "<svg/>", noteContent: "", noteSource: "none", revision: 2,
        }),
        readSlideThumbnail: async () => ({ dataUrl: null, fallbackTitle: "Cover" }),
        diffRevisions: async (input: { readonly deckId: string }): Promise<SlideRevisionDiffResult> => {
          if (input.deckId === "deck-a") await new Promise<void>((r) => { resolveDeckADiffs.push(r); });
          return { fromRev: "r0001", toRev: "r0002", addedSlides: [], removedSlides: [], changedSlides: [] };
        },
        patchElements: async () => {
          const err = new Error(`${nextPatchErrorCode}: blocked`) as Error & { code?: string };
          err.code = nextPatchErrorCode;
          throw err;
        },
        exportPptx: async (input: { readonly deckId: string }): Promise<SlideExportNativeResult> => {
          if (input.deckId === "deck-a") {
            await new Promise<void>((_r, rej) => { rejectDeckAExports.push(rej); });
          } else {
            await new Promise<void>((r) => { resolveDeckBExports.push(r); });
          }
          return {
            ok: true, outputPath: `/tmp/${input.deckId}/exports/out.pptx`, relativePath: "exports/out.pptx",
            fileSizeBytes: 1024, mode: "native", nativeObjects: { tables: 0, charts: 0, formulas: 0 }, warnings: [], durationMs: 50,
          };
        },
      },
    } as unknown as DroneClient;

    const ctrl = createSlideEditHistory({
      client: () => mockClient,
      active: () => true,
      deckId,
      snapshot,
      currentIndex,
    });
    await flush();

    // Start slow Deck A export + diff, switch to Deck B -> Deck B is NOT locked and can export
    const pExportA = ctrl.exportPptx();
    const pDiffA = ctrl.loadDiffForRevision({ revId: "r0002", parentRevId: "r0001", actor: "user", source: "canvas_edit", summary: "s", touchedSlides: [], createdAt: 1 });
    deckId.set("deck-b");
    snapshot.set(makeSnapshot("deck-b", "r0001"));
    await flush();
    expect(ctrl.exporting()).toBe(false);
    expect(ctrl.diffLoadingRev()).toBeNull();

    const pExportB = ctrl.exportPptx();
    expect(ctrl.exporting()).toBe(true);
    // Reject Deck A's stale export & resolve Deck A's stale diff -> MUST NOT pollute Deck B's notice or clear Deck B's exporting!
    for (const rej of rejectDeckAExports) rej(new Error("deck-a failed"));
    for (const r of resolveDeckADiffs) r();
    await Promise.all([pExportA, pDiffA]);
    expect(ctrl.notice()).toBeNull();
    expect(ctrl.exporting()).toBe(true);

    for (const r of resolveDeckBExports) r();
    await pExportB;
    expect(ctrl.exporting()).toBe(false);
    expect(ctrl.notice()?.tone).toBe("ok");

    // P2-2: USER_EDIT_PROTECTED shows warn notice + refreshes history & snapshot
    const hBefore = historyCalls;
    const sBefore = snapshotCalls;
    nextPatchErrorCode = "USER_EDIT_PROTECTED";
    await ctrl.patchElements({ slideIndex: 1, ops: [{ op: "delete", elementId: "el_1" }] });
    expect(ctrl.notice()?.tone).toBe("warn");
    expect(ctrl.notice()?.title).toContain("手动修改");
    expect(historyCalls).toBeGreaterThan(hBefore);
    expect(snapshotCalls).toBeGreaterThan(sBefore);

    // P2-2: SLIDE_LOCKED_BY_USER shows warn notice + refreshes history
    const hBeforeLock = historyCalls;
    nextPatchErrorCode = "SLIDE_LOCKED_BY_USER";
    await ctrl.patchElements({ slideIndex: 1, ops: [{ op: "delete", elementId: "el_1" }] });
    expect(ctrl.notice()?.tone).toBe("warn");
    expect(ctrl.notice()?.title).toContain("锁定");
    expect(historyCalls).toBeGreaterThan(hBeforeLock);
  });

  test("SlideHistoryDrawer renders human/AI/system badges, saves milestone, expands diff, and triggers slide/deck rollback", async () => {
    const app = await open(HARNESS, { width: 1080, height: 760, host: { params: { mode: "drawer" } } });
    await app.waitFor("id:slide-history-drawer");
    await app.waitFor("id:slide-history-actor-r0003");
    await app.waitFor("id:slide-history-actor-r0002");
    await app.waitFor("id:slide-history-actor-r0001");

    const initialText = app.texts().join("\n");
    expect(initialText).toContain("我");
    expect(initialText).toContain("AI 助手");
    expect(initialText).toContain("系统");
    expect(initialText).toContain("组会初稿");

    // Save milestone checkpoint
    await app.type("id:slide-history-checkpoint-input", "答辩前定稿");
    await app.press("id:slide-history-checkpoint-btn");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("checkpoint:答辩前定稿");

    // Expand r0002 -> shows structured diff and triggers slide & deck rollback
    await app.press("id:slide-history-row-r0002");
    await app.waitFor("id:slide-history-detail-r0002");
    const expandedText = app.texts().join("\n");
    expect(expandedText).toContain("slide_02");
    expect(expandedText).toContain("el_t01 (文本变更)");
    expect(expandedText).not.toContain("el_t01 (text)");
    expect(expandedText).toContain("含备注变动");
    expect(formatSlideElementChangeLabel("added", "zh")).toBe("新增");
    expect(formatSlideElementChangeLabel("modified", "zh")).toBe("修改");
    expect(formatSlideElementChangeLabel("removed", "zh")).toBe("删除");
    expect(formatSlideElementChangeLabel("added", "en")).toBe("Added");
    expect(formatSlideElementChangeLabel("modified", "en")).toBe("Modified");
    expect(formatSlideElementChangeLabel("removed", "en")).toBe("Removed");

    await app.press("id:slide-history-rollback-slide-r0002");
    await app.press("id:slide-history-rollback-deck-r0002");
    await app.wait(30);
    const finalText = app.texts().join("\n");
    expect(finalText).toContain("rollback:r0002:slide");
    expect(finalText).toContain("rollback:r0002:deck");
  });

  test("SlideStudioScreen wires Undo/Redo toolbar buttons, History drawer toggle, and deterministic export (no chat prompt)", async () => {
    const app = await open(HARNESS, { width: 1280, height: 820, host: { params: { mode: "studio" } } });
    await app.waitFor("id:slide-deck-open-deck-w2b");
    await app.press("id:slide-deck-open-deck-w2b");
    await app.waitFor("id:slide-studio-workbench");
    await app.waitFor("id:slide-undo-btn");
    await app.waitFor("id:slide-redo-btn");
    await app.waitFor("id:slide-history-toggle-btn");

    // Toolbar displays current headRevId
    expect(app.texts().join("\n")).toContain("历史 (r0003)");

    // Undo -> advances to r0002 and enables Redo -> Redo back to r0003
    await app.press("id:slide-undo-btn");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("undo:r0003");
    await app.press("id:slide-redo-btn");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("redo:r0002");

    // Open & close History drawer
    await app.press("id:slide-history-toggle-btn");
    await app.waitFor("id:slide-history-drawer");
    await app.press("id:slide-history-close-btn");
    await app.wait(30);
    expect(app.shows("id:slide-history-drawer")).toBe(false);

    // Deterministic export button calls slides.exportPptx directly (ZERO chat-send / build-prompt)
    await app.press("id:slide-export-pptx-btn");
    await app.waitFor("id:slide-history-notice-banner");
    await app.waitFor("id:slide-notice-open-pptx-btn");
    const afterExport = app.texts().join("\n");
    expect(afterExport).toContain("export:1:native:true");
    expect(afterExport).toContain("w2b-native.pptx");
    expect(afterExport).toContain("原生对象：2 表格 · 1 图表 · 1 公式");
    expect(afterExport).not.toContain("chat-send:");
    expect(afterExport).not.toContain("build-prompt:");
  });
});
