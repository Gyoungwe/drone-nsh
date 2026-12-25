import { cleanup, effect, signal, untracked } from "nsh";
import {
  sanitizeSlideError,
  subscribeSlideDeckUpdated,
  subscribeSlideRuntimeProgress,
  type DroneClient,
} from "../../client";
import type {
  CreateSlideDeckInput,
  SlideDeckRecord,
  SlideDeckSnapshot,
  SlidePagePreviewResult,
  SlideRuntimeProgressEvent,
  SlideRuntimeStatus,
  SlideTemplateInfo,
} from "../../client/protocol.generated";

export interface UseSlideDeckStateOptions {
  readonly client: () => DroneClient;
  readonly active: () => boolean;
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
  const noteSaving = signal(false);
  const noteSaved = signal(false);
  const exporting = signal(false);

  let previewReqSeq = 0;
  let snapshotReqSeq = 0;
  let initialized = false;

  const slidesApi = () => options.client().slides;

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
        decks.set(deckList);
        templates.set(templateList);
      }
    } catch (err) {
      error.set(sanitizeSlideError(err));
    } finally {
      runtimeLoading.set(false);
    }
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
      noteDraft.set(res.noteContent ?? "");
      noteSaved.set(false);
    } catch (err) {
      if (seq === previewReqSeq) error.set(sanitizeSlideError(err));
    } finally {
      if (seq === previewReqSeq) previewLoading.set(false);
    }
  };

  const loadThumbnailsFor = (deckId: string, slideIndices: readonly number[]) => {
    const api = slidesApi();
    if (!api) return;
    for (const idx of slideIndices.slice(0, 24)) {
      void api.readSlideThumbnail({ deckId, index: idx }).then((res) => {
        if (untracked(() => activeDeckId()) !== deckId) return;
        thumbnails.set({ ...untracked(() => thumbnails()), [idx]: res.dataUrl });
        if (idx === 1 && res.dataUrl) {
          coverUrls.set({ ...untracked(() => coverUrls()), [deckId]: res.dataUrl });
        }
      }).catch(() => undefined);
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
      const slides = snap.slides;
      if (slides.length > 0) {
        const cur = untracked(() => currentIndex());
        const target = slides.some((s) => s.index === cur) ? cur : slides[0]!.index;
        currentIndex.set(target);
        void loadSlidePreview(deckId, target, silent);
        loadThumbnailsFor(deckId, slides.map((s) => s.index));
      } else {
        preview.set(null);
        noteDraft.set("");
      }
    } catch (err) {
      if (seq === snapshotReqSeq) error.set(sanitizeSlideError(err));
    }
  };

  const openDeck = async (deckId: string) => {
    const prev = activeDeckId();
    if (prev && prev !== deckId) void slidesApi()?.unwatchDeck({ deckId: prev }).catch(() => undefined);
    activeDeckId.set(deckId);
    snapshot.set(null);
    preview.set(null);
    thumbnails.set({});
    currentIndex.set(1);
    error.set(null);
    await loadSnapshot(deckId, true, false);
  };

  const closeDeck = () => {
    const prev = activeDeckId();
    if (prev) void slidesApi()?.unwatchDeck({ deckId: prev }).catch(() => undefined);
    activeDeckId.set(null);
    snapshot.set(null);
    preview.set(null);
    thumbnails.set({});
    previewReqSeq += 1;
    snapshotReqSeq += 1;
  };

  const selectSlide = (index: number) => {
    const deckId = activeDeckId();
    if (!deckId || index < 1) return;
    currentIndex.set(index);
    void loadSlidePreview(deckId, index, false);
  };

  const stepSlide = (delta: -1 | 1) => {
    const list = snapshot()?.slides ?? [];
    if (list.length === 0) return;
    const pos = list.findIndex((s) => s.index === currentIndex());
    const nextPos = Math.max(0, Math.min(list.length - 1, (pos < 0 ? 0 : pos) + delta));
    const nextSlide = list[nextPos];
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
    } catch (err) {
      error.set(sanitizeSlideError(err));
    } finally {
      installing.set(false);
    }
  };

  const upgradeRuntime = async () => {
    const api = slidesApi();
    if (!api || upgrading()) return;
    upgrading.set(true);
    error.set(null);
    try {
      runtime.set(await api.upgradeRuntime());
    } catch (err) {
      error.set(sanitizeSlideError(err));
    } finally {
      upgrading.set(false);
    }
  };

  const importTemplate = async (): Promise<SlideTemplateInfo | null> => {
    const api = slidesApi();
    if (!api) return null;
    try {
      const imported = await api.importTemplate();
      templates.set([...templates().filter((t) => t.id !== imported.id), imported]);
      return imported;
    } catch (err) {
      error.set(sanitizeSlideError(err));
      return null;
    }
  };

  const createDeck = async (input: CreateSlideDeckInput): Promise<SlideDeckRecord | null> => {
    const api = slidesApi();
    if (!api || creatingDeck()) return null;
    creatingDeck.set(true);
    error.set(null);
    try {
      const res = await api.createDeck(input);
      decks.set([res.deck, ...decks().filter((d) => d.id !== res.deck.id)]);
      await openDeck(res.deck.id);
      if (res.initialPrompt && res.deck.sessionId) {
        void options.client().sessions.send(res.deck.sessionId, res.initialPrompt).catch(() => undefined);
      }
      return res.deck;
    } catch (err) {
      error.set(sanitizeSlideError(err));
      return null;
    } finally {
      creatingDeck.set(false);
    }
  };

  const renameDeck = async (deckId: string, title: string) => {
    const api = slidesApi();
    if (!api) return;
    try {
      const updated = await api.updateDeck({ deckId, title });
      decks.set(decks().map((d) => (d.id === deckId ? updated : d)));
      const snap = snapshot();
      if (snap && snap.deck.id === deckId) snapshot.set({ ...snap, deck: updated });
    } catch (err) {
      error.set(sanitizeSlideError(err));
    }
  };

  const archiveDeck = async (deckId: string) => {
    const api = slidesApi();
    if (!api) return;
    try {
      await api.updateDeck({ deckId, archived: true });
      decks.set(decks().filter((d) => d.id !== deckId));
      if (activeDeckId() === deckId) closeDeck();
    } catch (err) {
      error.set(sanitizeSlideError(err));
    }
  };

  const saveSlideNote = async () => {
    const api = slidesApi();
    const deckId = activeDeckId();
    if (!api || !deckId || noteSaving()) return;
    noteSaving.set(true);
    try {
      await api.saveSlideNote({ deckId, index: currentIndex(), content: noteDraft() });
      noteSaved.set(true);
    } catch (err) {
      error.set(sanitizeSlideError(err));
    } finally {
      noteSaving.set(false);
    }
  };

  const exportPptx = async () => {
    const api = slidesApi();
    const deck = snapshot()?.deck;
    if (!api || !deck || exporting()) return;
    exporting.set(true);
    try {
      const { prompt } = await api.buildActionPrompt({ deckId: deck.id, action: "export_pptx" });
      await options.client().sessions.send(deck.sessionId, prompt);
    } catch (err) {
      error.set(sanitizeSlideError(err));
    } finally {
      exporting.set(false);
    }
  };

  const openPptx = async (revealOnly = false, deckIdOverride?: string) => {
    const api = slidesApi();
    const deckId = deckIdOverride ?? activeDeckId();
    if (!api || !deckId) return;
    try {
      await api.openPptx({ deckId, revealOnly });
    } catch (err) {
      error.set(sanitizeSlideError(err));
    }
  };

  effect(() => {
    if (!options.active()) return;
    if (!initialized) {
      initialized = true;
      void loadRuntimeAndCatalog();
    }
    const client = options.client();
    const unsubProgress = subscribeSlideRuntimeProgress(client, (ev) => progress.set(ev));
    const unsubDeck = subscribeSlideDeckUpdated(client, (ev) => {
      if (untracked(() => activeDeckId()) === ev.deckId) {
        void loadSnapshot(ev.deckId, true, true);
      }
    });
    cleanup(() => {
      unsubProgress();
      unsubDeck();
    });
  });

  return {
    runtime, runtimeLoading, installing, upgrading, progress, error,
    decks, templates, creatingDeck, activeDeckId, snapshot, currentIndex,
    preview, previewLoading, thumbnails, coverUrls, pageCounts,
    noteDraft, noteSaving, noteSaved, exporting,
    loadRuntimeAndCatalog, installRuntime, upgradeRuntime, importTemplate,
    createDeck, renameDeck, archiveDeck, openDeck, closeDeck,
    selectSlide, stepSlide, saveSlideNote, exportPptx, openPptx,
  };
}

export type SlideDeckStateController = ReturnType<typeof createSlideDeckState>;
