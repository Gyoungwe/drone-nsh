import { cleanup, effect, signal, untracked } from "nsh";
import { extractSlideErrorCode, sanitizeSlideError, subscribeSlideDeckUpdated, type DroneClient } from "../../client";
import type {
  SlideDeckSnapshot, SlideElementOp, SlideExportNativeResult, SlideManageOp,
  SlideMutationResult, SlidePagePreviewResult, SlideRevisionDiffResult,
  SlideRevisionManifest, SlideRevisionSource, SlideRevisionSummary,
} from "../../client/protocol.generated";
import { st } from "./slide-strings";

export interface SlideHistoryNotice {
  readonly tone: "warn" | "ok" | "err" | "info";
  readonly title: string;
  readonly detail?: string;
  readonly warnings?: readonly string[];
  readonly canOpenPptx?: boolean;
}

export interface UseSlideEditHistoryOptions {
  readonly client: () => DroneClient;
  readonly active: () => boolean;
  readonly deckId: () => string | null;
  readonly snapshot: () => SlideDeckSnapshot | null;
  readonly currentIndex: () => number;
  readonly onSnapshotUpdated?: (snapshot: SlideDeckSnapshot) => void;
  readonly onPreviewUpdated?: (preview: SlidePagePreviewResult) => void;
  readonly onSvgPatched?: (svgContent: string, slideIndex: number) => void;
  readonly onThumbnailUpdated?: (index: number, dataUrl: string | null) => void;
  readonly onCurrentIndexAdjusted?: (index: number) => void;
}

export function diffCacheKey(fromRev: string, toRev: string): string {
  return `${fromRev}->${toRev}`;
}

export function formatExportFilename(res: Pick<SlideExportNativeResult, "relativePath" | "outputPath">): string {
  const parts = (res.relativePath || res.outputPath || "deck.pptx").split(/[\\/]/);
  return parts[parts.length - 1] || "deck.pptx";
}

export function formatNativeObjectsSummary(nativeObjects: SlideExportNativeResult["nativeObjects"]): string {
  return st("export.nativeStats", { tables: nativeObjects.tables, charts: nativeObjects.charts, formulas: nativeObjects.formulas });
}

export function createSlideEditHistory(options: UseSlideEditHistoryOptions) {
  const headRevId = signal("");
  const undoCursorRevId = signal("");
  const canUndo = signal(false);
  const canRedo = signal(false);
  const revisions = signal<readonly SlideRevisionSummary[]>([]);
  const userEditGuards = signal<SlideRevisionManifest["userEditGuards"]>({});
  const historyLoading = signal(false);
  const busy = signal(false);
  const exporting = signal(false);
  const notice = signal<SlideHistoryNotice | null>(null);
  const lastExport = signal<SlideExportNativeResult | null>(null);
  const diffs = signal<Readonly<Record<string, SlideRevisionDiffResult>>>({});
  const diffLoadingRev = signal<string | null>(null);

  let disposed = false;
  let historySeq = 0;
  let refreshSeq = 0;
  let mutationSeq = 0;
  let exportSeq = 0;
  let diffSeq = 0;
  let lastDeckId: string | null = null;
  const slidesApi = () => options.client().slides;
  const isDeckLive = (deckId: string) => !disposed && untracked(() => options.deckId()) === deckId;

  effect(() => { cleanup(() => { disposed = true; }); });

  const resetForDeck = () => {
    historySeq += 1; refreshSeq += 1; mutationSeq += 1; exportSeq += 1; diffSeq += 1;
    headRevId.set(""); undoCursorRevId.set(""); canUndo.set(false); canRedo.set(false);
    revisions.set([]); userEditGuards.set({}); diffs.set({}); diffLoadingRev.set(null);
    historyLoading.set(false); busy.set(false); exporting.set(false); notice.set(null); lastExport.set(null);
  };

  const lockedSlideIds = (): Readonly<Record<string, boolean>> => {
    const locks: Record<string, boolean> = {};
    for (const [id, guard] of Object.entries(userEditGuards())) if (guard?.lockedByUser) locks[id] = true;
    return locks;
  };

  const refreshHistory = async (targetDeckId?: string) => {
    const deckId = targetDeckId ?? untracked(() => options.deckId());
    const api = slidesApi();
    if (disposed || !deckId || !api?.listHistory) return;
    const seq = ++historySeq;
    historyLoading.set(true);
    try {
      const res = await api.listHistory({ deckId, limit: 50 });
      if (!isDeckLive(deckId) || seq !== historySeq) return;
      headRevId.set(res.headRevId); undoCursorRevId.set(res.undoCursorRevId);
      canUndo.set(res.canUndo); canRedo.set(res.canRedo);
      revisions.set(res.revisions); userEditGuards.set(res.userEditGuards ?? {});
    } catch { /* retain last known timeline on transient error */ }
    finally { if (isDeckLive(deckId) && seq === historySeq) historyLoading.set(false); }
  };

  const refreshDeckMedia = async (deckId: string, opts?: { readonly skipPreview?: boolean }) => {
    const api = slidesApi();
    if (disposed || !api) return;
    const seq = ++refreshSeq;
    try {
      const snap = await api.getDeckSnapshot({ deckId, watch: true });
      if (!isDeckLive(deckId) || seq !== refreshSeq) return;
      options.onSnapshotUpdated?.(snap);
      if (snap.headRevId) headRevId.set(snap.headRevId);
      if (snap.slides.length === 0) return;
      const cur = untracked(() => options.currentIndex());
      const targetIdx = snap.slides.some((s) => s.index === cur) ? cur : snap.slides[0]!.index;
      if (targetIdx !== cur) options.onCurrentIndexAdjusted?.(targetIdx);
      if (!opts?.skipPreview) {
        const prev = await api.readSlidePreview({ deckId, index: targetIdx });
        if (!isDeckLive(deckId) || seq !== refreshSeq) return;
        options.onPreviewUpdated?.(prev);
      }
      await Promise.all(
        snap.slides.slice(0, 12).map((s) =>
          api.readSlideThumbnail({ deckId, index: s.index })
            .then((r) => { if (isDeckLive(deckId) && seq === refreshSeq) options.onThumbnailUpdated?.(s.index, r.dataUrl); })
            .catch(() => undefined),
        ),
      );
    } catch { /* ignore transient refresh errors */ }
  };

  const currentExpectedHeadRev = (): string | undefined =>
    (untracked(() => headRevId()) || untracked(() => options.snapshot()?.headRevId)) || undefined;

  const runMutation = async (
    exec: (deckId: string, expectedHeadRev: string | undefined) => Promise<SlideMutationResult>,
    opts?: { readonly skipPreviewIfSvg?: boolean },
  ): Promise<SlideMutationResult | null> => {
    const deckId = untracked(() => options.deckId());
    if (disposed || !deckId || busy()) return null;
    const seq = ++mutationSeq;
    busy.set(true);
    notice.set(null);
    try {
      const res = await exec(deckId, currentExpectedHeadRev());
      if (!isDeckLive(deckId) || seq !== mutationSeq) return res;
      if (res.headRevId) headRevId.set(res.headRevId);
      const hasInlineSvg = Boolean(res.svgContent && opts?.skipPreviewIfSvg);
      if (res.svgContent) options.onSvgPatched?.(res.svgContent, res.slideIndex ?? untracked(() => options.currentIndex()));
      await Promise.all([refreshHistory(deckId), refreshDeckMedia(deckId, { skipPreview: hasInlineSvg })]);
      return res;
    } catch (err) {
      if (!isDeckLive(deckId) || seq !== mutationSeq) return null;
      const code = extractSlideErrorCode(err);
      if (code === "REVISION_CONFLICT") {
        notice.set({ tone: "warn", title: st("history.conflictTitle"), detail: st("history.conflictDetail") });
        await Promise.all([refreshHistory(deckId), refreshDeckMedia(deckId)]);
      } else if (code === "USER_EDIT_PROTECTED") {
        notice.set({ tone: "warn", title: st("edit.error.protected") });
        await Promise.all([refreshHistory(deckId), refreshDeckMedia(deckId)]);
      } else if (code === "SLIDE_LOCKED_BY_USER") {
        notice.set({ tone: "warn", title: st("edit.error.locked") });
        await refreshHistory(deckId);
      } else {
        notice.set({ tone: "err", title: sanitizeSlideError(err) });
      }
      return null;
    } finally { if (isDeckLive(deckId) && seq === mutationSeq) busy.set(false); }
  };

  const patchElements = (input: {
    readonly slideIndex: number; readonly ops: readonly SlideElementOp[];
    readonly summary?: string; readonly source?: SlideRevisionSource;
  }) => {
    const api = slidesApi();
    if (!api?.patchElements) return Promise.resolve(null);
    return runMutation(
      (deckId, expectedHeadRev) => api.patchElements({
        deckId, slideIndex: input.slideIndex, ops: input.ops, expectedHeadRev,
        summary: input.summary, actor: "user", source: input.source ?? "canvas_edit",
      }),
      { skipPreviewIfSvg: true },
    );
  };

  const manageSlides = (action: SlideManageOp, summary?: string) => {
    const api = slidesApi();
    if (!api?.manageSlides) return Promise.resolve(null);
    return runMutation((deckId, expectedHeadRev) => api.manageSlides({ deckId, action, expectedHeadRev, summary, actor: "user" }));
  };

  const moveSlide = (index: number, direction: "up" | "down") => {
    const snap = untracked(() => options.snapshot());
    if (!snap) return Promise.resolve(null);
    const ids = snap.slides.map((s) => s.id);
    const pos = snap.slides.findIndex((s) => s.index === index);
    const targetPos = direction === "up" ? pos - 1 : pos + 1;
    if (pos < 0 || targetPos < 0 || targetPos >= ids.length) return Promise.resolve(null);
    const nextOrder = [...ids];
    const [moved] = nextOrder.splice(pos, 1);
    nextOrder.splice(targetPos, 0, moved!);
    return manageSlides({ op: "reorder", order: nextOrder });
  };

  const duplicateSlide = (index: number) => manageSlides({ op: "duplicate", slideIndex: index });
  const deleteSlide = (index: number) => {
    const snap = untracked(() => options.snapshot());
    return !snap || snap.slides.length <= 1 ? Promise.resolve(null) : manageSlides({ op: "delete", slideIndex: index });
  };
  const insertBlankSlide = () => manageSlides({ op: "insert_blank", insertAfter: untracked(() => options.currentIndex()) });

  const setSlideLock = async (slideIndex: number, locked: boolean) => {
    const deckId = untracked(() => options.deckId());
    const api = slidesApi();
    if (disposed || !deckId || !api?.setSlideLock || busy()) return null;
    const seq = ++mutationSeq;
    busy.set(true);
    try {
      const res = await api.setSlideLock({ deckId, slideIndex, locked });
      if (!isDeckLive(deckId) || seq !== mutationSeq) return res;
      const prev = untracked(() => userEditGuards());
      const ex = prev[res.slideId];
      userEditGuards.set({
        ...prev,
        [res.slideId]: {
          lastUserRevId: ex?.lastUserRevId ?? (untracked(() => headRevId()) || "r0001"),
          lastUserAt: ex?.lastUserAt ?? Date.now(), touchedElements: ex?.touchedElements ?? [],
          summary: ex?.summary ?? "", lockedByUser: res.locked,
        },
      });
      return res;
    } catch (err) {
      if (isDeckLive(deckId) && seq === mutationSeq) notice.set({ tone: "err", title: sanitizeSlideError(err) });
      return null;
    } finally { if (isDeckLive(deckId) && seq === mutationSeq) busy.set(false); }
  };

  const checkpoint = (label: string) => {
    const trimmed = label.trim();
    const api = slidesApi();
    if (!trimmed || !api?.checkpoint) return Promise.resolve(null);
    return runMutation((deckId, expectedHeadRev) => api.checkpoint({ deckId, label: trimmed, expectedHeadRev, actor: "user" }));
  };

  const undo = () => {
    const api = slidesApi();
    if (!api?.undo || !untracked(() => canUndo())) return Promise.resolve(null);
    return runMutation((deckId, expectedHeadRev) => api.undo({ deckId, expectedHeadRev }));
  };

  const redo = () => {
    const api = slidesApi();
    if (!api?.redo || !untracked(() => canRedo())) return Promise.resolve(null);
    return runMutation((deckId, expectedHeadRev) => api.redo({ deckId, expectedHeadRev }));
  };

  const rollback = (targetRev: string, scope: "deck" | "slide", slideIndex?: number) => {
    const api = slidesApi();
    if (!api?.rollback) return Promise.resolve(null);
    return runMutation((deckId, expectedHeadRev) => api.rollback({
      deckId, targetRev, scope,
      slideIndex: scope === "slide" ? (slideIndex ?? untracked(() => options.currentIndex())) : undefined,
      expectedHeadRev, actor: "user",
    }));
  };

  const loadDiffForRevision = async (rev: SlideRevisionSummary): Promise<SlideRevisionDiffResult | null> => {
    const deckId = untracked(() => options.deckId());
    const api = slidesApi();
    if (disposed || !deckId || !api?.diffRevisions || !rev.parentRevId) return null;
    const key = diffCacheKey(rev.parentRevId, rev.revId);
    const cached = untracked(() => diffs())[key];
    if (cached) return cached;
    const seq = ++diffSeq;
    diffLoadingRev.set(rev.revId);
    try {
      const res = await api.diffRevisions({ deckId, fromRev: rev.parentRevId, toRev: rev.revId });
      if (!isDeckLive(deckId) || seq !== diffSeq) return null;
      diffs.set({ ...untracked(() => diffs()), [key]: res });
      return res;
    } catch { return null; }
    finally { if (isDeckLive(deckId) && seq === diffSeq) diffLoadingRev.set(null); }
  };

  const exportPptx = async (): Promise<SlideExportNativeResult | null> => {
    const deckId = untracked(() => options.deckId());
    const api = slidesApi();
    if (disposed || !deckId || !api?.exportPptx || exporting()) return null;
    const seq = ++exportSeq;
    exporting.set(true);
    notice.set(null);
    try {
      const res = await api.exportPptx({ deckId, mode: "native", nativeChartsAndTables: true });
      if (!isDeckLive(deckId) || seq !== exportSeq) return res;
      lastExport.set(res);
      notice.set({
        tone: res.warnings.length > 0 ? "warn" : "ok",
        title: st("export.done", { name: formatExportFilename(res) }),
        detail: formatNativeObjectsSummary(res.nativeObjects),
        warnings: res.warnings,
        canOpenPptx: true,
      });
      await refreshDeckMedia(deckId, { skipPreview: true });
      return res;
    } catch (err) {
      if (!isDeckLive(deckId) || seq !== exportSeq) return null;
      const raw = err instanceof Error ? err.message : String(err ?? "");
      const missingRuntime = /ppt-master|not installed|未安装|missing runtime/i.test(raw);
      notice.set({ tone: missingRuntime ? "warn" : "err", title: missingRuntime ? st("export.runtimeMissing") : sanitizeSlideError(err) });
      return null;
    } finally { if (isDeckLive(deckId) && seq === exportSeq) exporting.set(false); }
  };

  effect(() => {
    const deckId = options.deckId();
    const isActive = options.active();
    void options.snapshot()?.revision;
    if (deckId !== lastDeckId) {
      lastDeckId = deckId;
      queueMicrotask(() => { if (!disposed) { resetForDeck(); if (deckId && isActive) void refreshHistory(deckId); } });
      return;
    }
    if (deckId && isActive) queueMicrotask(() => { if (!disposed) void refreshHistory(deckId); });
  });

  effect(() => {
    if (!options.active()) return;
    const unsub = subscribeSlideDeckUpdated(options.client(), (ev) => {
      if (isDeckLive(ev.deckId)) void refreshHistory(ev.deckId);
    });
    cleanup(unsub);
  });

  return {
    headRevId, undoCursorRevId, canUndo, canRedo, revisions, userEditGuards,
    lockedSlideIds, historyLoading, busy, exporting, notice, lastExport, diffs, diffLoadingRev,
    dismissNotice: () => notice.set(null),
    refreshHistory, patchElements, manageSlides, moveSlide, duplicateSlide, deleteSlide,
    insertBlankSlide, setSlideLock, checkpoint, undo, redo, rollback, loadDiffForRevision, exportPptx,
  };
}

export type SlideEditHistoryController = ReturnType<typeof createSlideEditHistory>;
