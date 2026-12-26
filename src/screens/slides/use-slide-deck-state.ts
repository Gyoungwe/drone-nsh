import { SystemOs } from "drone-host-nshm";
import { cleanup, effect, signal, untracked } from "nsh";
import { sanitizeSlideError, subscribeSlideDeckUpdated, subscribeSlideRuntimeProgress, type DroneClient } from "../../client";
import type {
  CreateSlideDeckInput, SlideDeckRecord, SlideDeckSnapshot, SlidePagePreviewResult,
  SlidePageSummary, SlideRuntimeProgressEvent, SlideRuntimeStatus, SlideTemplateInfo,
} from "../../client/protocol.generated";
import { syncStandaloneSlideSessionIds } from "../shell/sidebar-session-filter";
import { st } from "./slide-strings";

const PPTX_EXT_RE = /\.pptx$/i;

async function pickTemplatePptxPath(client: DroneClient): Promise<{ path?: string; cancelled?: boolean; invalidExt?: boolean }> {
  if (client.driverKind === "rust-pipe" && typeof SystemOs?.pickAttachmentPaths === "function") {
    try {
      const parsed = JSON.parse(await SystemOs.pickAttachmentPaths());
      const paths = Array.isArray(parsed)
        ? parsed.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        : [];
      if (paths.length === 0) return { cancelled: true };
      const pptx = paths.find((p) => PPTX_EXT_RE.test(p));
      return pptx ? { path: pptx } : { invalidExt: true };
    } catch { /* fall through to workspace.pickAttachment */ }
  }
  if (typeof client.workspace.pickAttachment === "function") {
    const picked = await client.workspace.pickAttachment();
    if (!picked?.path) return { cancelled: true };
    return PPTX_EXT_RE.test(picked.path) ? { path: picked.path } : { invalidExt: true };
  }
  return { cancelled: true };
}

export interface UseSlideDeckStateOptions {
  readonly client: () => DroneClient;
  readonly active: () => boolean;
}

export function selectThumbnailWindow(slides: readonly SlidePageSummary[], focusIndex: number): SlidePageSummary[] {
  if (slides.length === 0) return [];
  const focusPos = Math.max(0, slides.findIndex((s) => s.index === focusIndex));
  const start = Math.max(0, focusPos - 6);
  const windowSlides = slides.slice(start, Math.min(slides.length, focusPos + 18));
  if (start > 0 && slides[0]) windowSlides.unshift(slides[0]);
  return windowSlides;
}

export function createSlideDeckState(options: UseSlideDeckStateOptions) {
  const runtime = signal<SlideRuntimeStatus | null>(null);
  const runtimeLoading = signal(false);
  const installing = signal(false);
  const upgrading = signal(false);
  const progress = signal<SlideRuntimeProgressEvent | null>(null);
  const error = signal<string | null>(null);
  const decks = signal<readonly SlideDeckRecord[]>([]);
  const templates = signal<readonly SlideTemplateInfo[]>([]);
  const creatingDeck = signal(false);
  const activeDeckId = signal<string | null>(null);
  const snapshot = signal<SlideDeckSnapshot | null>(null);
  const currentIndex = signal(1);
  const preview = signal<SlidePagePreviewResult | null>(null);
  const previewLoading = signal(false);
  const thumbnails = signal<Readonly<Record<number, string | null>>>({});
  const coverUrls = signal<Readonly<Record<string, string | null>>>({});
  const pageCounts = signal<Readonly<Record<string, number>>>({});
  const noteDraft = signal("");
  const noteDirty = signal(false);
  const noteSaving = signal(false);
  const noteSaved = signal(false);
  const exporting = signal(false);

  let previewReqSeq = 0;
  let snapshotReqSeq = 0;
  let initialized = false;
  let disposed = false;
  let thumbUpdatedAt = new Map<number, number>();
  const inFlightCovers = new Set<string>();
  const slidesApi = () => options.client().slides;

  effect(() => { cleanup(() => { disposed = true; }); });

  const setNoteDraft = (next: string) => { noteDraft.set(next); noteDirty.set(true); noteSaved.set(false); };
  const setDecks = (next: readonly SlideDeckRecord[]) => {
    decks.set(next);
    syncStandaloneSlideSessionIds(next.filter((d) => d.bindingMode === "standalone" && d.sessionId).map((d) => d.sessionId));
  };
  const prefetchCovers = (api: NonNullable<ReturnType<typeof slidesApi>>, list: readonly SlideDeckRecord[]) => {
    const q = list.filter((d) => !d.archived && !untracked(() => coverUrls())[d.id] && !inFlightCovers.has(d.id));
    let cursor = 0;
    const worker = async () => {
      while (!disposed && cursor < q.length) {
        const id = q[cursor++]!.id;
        if (inFlightCovers.has(id)) continue;
        inFlightCovers.add(id);
        try {
          const r = await api.readSlideThumbnail({ deckId: id, index: 1 });
          if (!disposed && r?.dataUrl) coverUrls.set({ ...untracked(() => coverUrls()), [id]: r.dataUrl });
        } catch { /* ignore cover prefetch errors */ } finally { inFlightCovers.delete(id); }
      }
    };
    for (let w = 0; w < Math.min(3, q.length); w += 1) void worker();
  };
  const loadRuntimeAndCatalog = async () => {
    const api = slidesApi();
    if (!api) return;
    runtimeLoading.set(true);
    error.set(null);
    try {
      const status = await api.getRuntimeStatus();
      runtime.set(status);
      if (status.installed) {
        const [deckList, templateList] = await Promise.all([
          api.listDecks().catch(() => [] as SlideDeckRecord[]),
          api.listTemplates().catch(() => [] as SlideTemplateInfo[]),
        ]);
        setDecks(deckList);
        templates.set(templateList);
        prefetchCovers(api, deckList);
      }
    } catch (err) { error.set(sanitizeSlideError(err)); }
    finally { runtimeLoading.set(false); }
  };

  const loadSlidePreview = async (deckId: string, index: number, silent = false) => {
    const api = slidesApi();
    if (!api || !deckId || index < 1) return;
    const seq = ++previewReqSeq;
    if (!silent) previewLoading.set(true);
    try {
      const res = await api.readSlidePreview({ deckId, index });
      if (seq !== previewReqSeq || untracked(() => activeDeckId()) !== deckId) return;
      preview.set(res);
      if (!silent || !untracked(() => noteDirty())) {
        noteDraft.set(res.noteContent ?? "");
        noteDirty.set(false);
        noteSaved.set(false);
      }
    } catch (err) {
      if (seq === previewReqSeq) error.set(sanitizeSlideError(err));
    } finally {
      if (seq === previewReqSeq) previewLoading.set(false);
    }
  };

  const loadThumbnailsWindow = (deckId: string, slides: readonly SlidePageSummary[], focusIndex: number) => {
    const api = slidesApi();
    if (!api) return;
    for (const slide of selectThumbnailWindow(slides, focusIndex)) {
      if (thumbUpdatedAt.get(slide.index) === slide.updatedAt) continue;
      thumbUpdatedAt.set(slide.index, slide.updatedAt);
      void api.readSlideThumbnail({ deckId, index: slide.index }).then((res) => {
        if (untracked(() => activeDeckId()) !== deckId) return;
        thumbnails.set({ ...untracked(() => thumbnails()), [slide.index]: res.dataUrl });
        if (slide.index === 1 && res.dataUrl) coverUrls.set({ ...untracked(() => coverUrls()), [deckId]: res.dataUrl });
      }).catch(() => { thumbUpdatedAt.delete(slide.index); });
    }
  };

  const loadSnapshot = async (deckId: string, watch: boolean, silent = false) => {
    const api = slidesApi();
    if (!api) return;
    const seq = ++snapshotReqSeq;
    try {
      const snap = await api.getDeckSnapshot({ deckId, watch });
      if (seq !== snapshotReqSeq || untracked(() => activeDeckId()) !== deckId) return;
      snapshot.set(snap);
      pageCounts.set({ ...untracked(() => pageCounts()), [deckId]: snap.slides.length });
      if (snap.slides.length > 0) {
        const cur = untracked(() => currentIndex());
        const target = snap.slides.some((s) => s.index === cur) ? cur : snap.slides[0]!.index;
        currentIndex.set(target);
        void loadSlidePreview(deckId, target, silent);
        loadThumbnailsWindow(deckId, snap.slides, target);
      } else {
        preview.set(null);
        noteDraft.set("");
        noteDirty.set(false);
      }
    } catch (err) {
      if (seq === snapshotReqSeq) error.set(sanitizeSlideError(err));
    }
  };

  const flushDirtyNote = (deckId: string, index: number) => {
    const api = slidesApi();
    if (!api || !untracked(() => noteDirty())) return;
    const content = untracked(() => noteDraft());
    noteDirty.set(false);
    void api.saveSlideNote({ deckId, index, content }).catch(() => undefined);
  };

  const openDeck = async (deckId: string) => {
    const prev = activeDeckId();
    if (prev && prev !== deckId) {
      flushDirtyNote(prev, untracked(() => currentIndex()));
      void slidesApi()?.unwatchDeck({ deckId: prev }).catch(() => undefined);
    }
    activeDeckId.set(deckId); snapshot.set(null); preview.set(null);
    thumbnails.set({}); thumbUpdatedAt = new Map();
    noteDraft.set(""); noteDirty.set(false); currentIndex.set(1); error.set(null);
    await loadSnapshot(deckId, true, false);
  };

  const closeDeck = () => {
    const prev = activeDeckId();
    if (prev) {
      flushDirtyNote(prev, untracked(() => currentIndex()));
      void slidesApi()?.unwatchDeck({ deckId: prev }).catch(() => undefined);
    }
    activeDeckId.set(null); snapshot.set(null); preview.set(null);
    thumbnails.set({}); thumbUpdatedAt = new Map();
    noteDraft.set(""); noteDirty.set(false);
    previewReqSeq += 1; snapshotReqSeq += 1;
  };

  const selectSlide = (index: number) => {
    const deckId = activeDeckId();
    if (!deckId || index < 1) return;
    const prevIdx = untracked(() => currentIndex());
    if (prevIdx !== index) flushDirtyNote(deckId, prevIdx);
    currentIndex.set(index);
    noteDirty.set(false);
    void loadSlidePreview(deckId, index, false);
    const slides = snapshot()?.slides;
    if (slides) loadThumbnailsWindow(deckId, slides, index);
  };

  const stepSlide = (delta: -1 | 1) => {
    const list = snapshot()?.slides ?? [];
    if (list.length === 0) return;
    const pos = list.findIndex((s) => s.index === currentIndex());
    const nextSlide = list[Math.max(0, Math.min(list.length - 1, (pos < 0 ? 0 : pos) + delta))];
    if (nextSlide && nextSlide.index !== currentIndex()) selectSlide(nextSlide.index);
  };

  const installRuntime = async () => {
    const api = slidesApi();
    if (!api || installing()) return;
    installing.set(true);
    error.set(null);
    progress.set({ type: "slide_runtime_progress", phase: "downloading", percent: 5, message: "" });
    try {
      const next = await api.installRuntime();
      runtime.set(next);
      if (next.installed) await loadRuntimeAndCatalog();
    } catch (err) { error.set(sanitizeSlideError(err)); }
    finally { installing.set(false); }
  };

  const upgradeRuntime = async () => {
    const api = slidesApi();
    if (!api || upgrading()) return;
    upgrading.set(true);
    error.set(null);
    try { runtime.set(await api.upgradeRuntime()); }
    catch (err) { error.set(sanitizeSlideError(err)); }
    finally { upgrading.set(false); }
  };

  const importTemplate = async (sourcePathOverride?: string): Promise<SlideTemplateInfo | null> => {
    const api = slidesApi();
    if (!api) return null;
    try {
      let sourcePath = sourcePathOverride?.trim();
      if (sourcePath) {
        if (!PPTX_EXT_RE.test(sourcePath)) {
          error.set(st("settings.importTemplateInvalidExt"));
          return null;
        }
      } else {
        const picked = await pickTemplatePptxPath(options.client());
        if (picked.cancelled) return null;
        if (picked.invalidExt || !picked.path) {
          error.set(st("settings.importTemplateInvalidExt"));
          return null;
        }
        sourcePath = picked.path;
      }
      error.set(null);
      const imported = await api.importTemplate({ sourcePath });
      templates.set([...templates().filter((t) => t.id !== imported.id), imported]);
      return imported;
    } catch (err) { error.set(sanitizeSlideError(err)); return null; }
  };

  const createDeck = async (input: CreateSlideDeckInput): Promise<SlideDeckRecord | null> => {
    const api = slidesApi();
    if (!api || creatingDeck()) return null;
    creatingDeck.set(true);
    error.set(null);
    try {
      const res = await api.createDeck(input);
      setDecks([res.deck, ...decks().filter((d) => d.id !== res.deck.id)]);
      await openDeck(res.deck.id);
      if (res.initialPrompt && res.deck.sessionId) {
        void options.client().sessions.send(res.deck.sessionId, res.initialPrompt).catch(() => undefined);
      }
      return res.deck;
    } catch (err) { error.set(sanitizeSlideError(err)); return null; }
    finally { creatingDeck.set(false); }
  };

  const renameDeck = async (deckId: string, title: string) => {
    const api = slidesApi();
    if (!api) return;
    try {
      const updated = await api.updateDeck({ deckId, title });
      setDecks(decks().map((d) => (d.id === deckId ? updated : d)));
      const snap = snapshot();
      if (snap && snap.deck.id === deckId) snapshot.set({ ...snap, deck: updated });
    } catch (err) { error.set(sanitizeSlideError(err)); }
  };

  const archiveDeck = async (deckId: string) => {
    const api = slidesApi();
    if (!api) return;
    try {
      await api.updateDeck({ deckId, archived: true });
      setDecks(decks().filter((d) => d.id !== deckId));
      if (activeDeckId() === deckId) closeDeck();
    } catch (err) { error.set(sanitizeSlideError(err)); }
  };

  const saveSlideNote = async () => {
    const api = slidesApi();
    const deckId = activeDeckId();
    if (!api || !deckId || noteSaving()) return;
    noteSaving.set(true);
    try {
      await api.saveSlideNote({ deckId, index: currentIndex(), content: noteDraft() });
      noteDirty.set(false);
      noteSaved.set(true);
    } catch (err) { error.set(sanitizeSlideError(err)); }
    finally { noteSaving.set(false); }
  };

  const exportPptx = async () => {
    const api = slidesApi();
    const deck = snapshot()?.deck;
    if (!api || !deck || exporting()) return;
    exporting.set(true);
    try {
      const { prompt } = await api.buildActionPrompt({ deckId: deck.id, action: "export_pptx" });
      await options.client().sessions.send(deck.sessionId, prompt);
    } catch (err) { error.set(sanitizeSlideError(err)); }
    finally { exporting.set(false); }
  };

  const openPptx = async (revealOnly = false, deckIdOverride?: string) => {
    const api = slidesApi();
    const deckId = deckIdOverride ?? activeDeckId();
    if (!api || !deckId) return;
    try { await api.openPptx({ deckId, revealOnly }); }
    catch (err) { error.set(sanitizeSlideError(err)); }
  };

  const revealDeckFolder = async (deckId: string) => {
    const deck = decks().find((d) => d.id === deckId) ?? snapshot()?.deck;
    if (!deck) return;
    try { await options.client().workspace.revealInFolder?.(deck.deckDir, deck.workspaceCwd); }
    catch (err) { error.set(sanitizeSlideError(err)); }
  };

  effect(() => {
    if (!options.active()) return;
    if (!initialized) {
      initialized = true;
      queueMicrotask(() => { void loadRuntimeAndCatalog(); });
    } else {
      const openId = untracked(() => activeDeckId());
      if (openId) queueMicrotask(() => { void loadSnapshot(openId, true, true); });
    }
    const client = options.client();
    const unsubProgress = subscribeSlideRuntimeProgress(client, (ev) => progress.set(ev));
    const unsubDeck = subscribeSlideDeckUpdated(client, (ev) => {
      if (untracked(() => activeDeckId()) === ev.deckId) void loadSnapshot(ev.deckId, true, true);
    });
    cleanup(() => {
      unsubProgress();
      unsubDeck();
      const openId = untracked(() => activeDeckId());
      if (openId) void slidesApi()?.unwatchDeck({ deckId: openId }).catch(() => undefined);
    });
  });

  return {
    runtime, runtimeLoading, installing, upgrading, progress, error,
    decks, templates, creatingDeck, activeDeckId, snapshot, currentIndex,
    preview, previewLoading, thumbnails, coverUrls, pageCounts,
    noteDraft, noteDirty, noteSaving, noteSaved, exporting, setNoteDraft,
    loadRuntimeAndCatalog, installRuntime, upgradeRuntime, importTemplate,
    createDeck, renameDeck, archiveDeck, openDeck, closeDeck,
    selectSlide, stepSlide, saveSlideNote, exportPptx, openPptx, revealDeckFolder,
  };
}

export type SlideDeckStateController = ReturnType<typeof createSlideDeckState>;
