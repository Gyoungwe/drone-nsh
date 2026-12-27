import { cleanup, effect, keymap, PanResponder, reduceMotion, signal, untracked, windowSize } from "nsh";
import type {
  LiteratureAnnotation, LiteratureAnnotationColor, LiteratureOutlineItem,
  LiteratureSearchHit, LiteratureTranslationTerm, ModelInfo, ProviderAuthInfo,
} from "../../client";
import { connectedModels, modelOptions as buildModelOptions } from "../../client/model-options";
import { actionError } from "../../i18n/feedback";
import type { PendingAnnotationDraft } from "./AnnotationFloatingBar";
import { loadPaperAnnotations } from "./annotations";
import { hasValidPaperYear, normalizeTerms } from "./bibtex";
import type { LazyArtifactWebViewHandle } from "./LazyArtifactWebView";
import type { LiteratureReaderViewProps, ReaderRightTab, TranslationDirection } from "./LiteratureReaderView";
import type { PdfZoomPreset } from "./LiteratureReaderToolbar";
import { createReaderActions } from "./reader-actions";
import { buildContinuousReaderShellHtml } from "./reader-continuous-pdf";
import { ContinuousPageScheduler, resolveAdaptiveRailLayout } from "./reader-pdf-perf";
import {
  buildMountPageJs, buildScrollToPageJs, buildSearchHighlightJs, buildSetAnnotationsJs,
  buildSetToolJs, buildSetZoomJs, parseReaderBridgeMessage,
  type ReaderAnchorPoint, type ReaderAnnotationTool,
} from "./reader-webview-annotations";
import { lt } from "./strings";
import { cleanLiteratureTitle } from "./text-clean";

const LAST_PAGE_DEBOUNCE_MS = 800;

export function useLiteratureReader(props: LiteratureReaderViewProps) {
  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const railLayout = () => resolveAdaptiveRailLayout(effectiveWidth(), railWidth());
  const isWide = () => railLayout().isWide;
  const clampedRailWidth = () => railLayout().clampedRailWidth;

  const rightTab = signal<ReaderRightTab>(props.initialTab ?? "translate");
  const railWidth = signal<number>(390);
  const railOpen = signal<boolean>(resolveAdaptiveRailLayout(props.stageWidth ?? windowSize().width, 390).isWide);
  const documentReady = signal<boolean>(Boolean(props.pdfPage?.html));

  const currentPage = signal<number>(Math.max(1, props.pdfPage?.number ?? props.paper.lastPage ?? 1));
  const totalPages = signal<number>(Math.max(1, props.pdfPage?.pages ?? props.paper.pageCount ?? 1));
  const shellHtml = signal<string | undefined>(undefined);

  const zoom = signal<PdfZoomPreset>("fit");
  const annotationTool = signal<ReaderAnnotationTool>("select");
  const searchOpen = signal<boolean>(false);
  const searchQuery = signal<string>("");
  const searching = signal<boolean>(false);
  const searchHits = signal<readonly LiteratureSearchHit[]>([]);
  const activeHitIndex = signal<number>(0);

  const annotations = signal<readonly LiteratureAnnotation[]>([]);
  const activeAnnColor = signal<LiteratureAnnotationColor>("yellow");
  const pendingDraft = signal<PendingAnnotationDraft | null>(null);
  const editingAnnotationId = signal<string | null>(null);
  const editingAnnotation = (): LiteratureAnnotation | null => {
    const id = editingAnnotationId();
    return id ? (annotations().find((a) => a.id === id) ?? null) : null;
  };
  const editingAnchor = signal<ReaderAnchorPoint | null>(null);

  const outlineItems = signal<readonly LiteratureOutlineItem[]>([]);
  const outlineLoading = signal<boolean>(false);

  const autoTranslate = signal<boolean>(true);
  const targetLang = signal<TranslationDirection>("zh");
  const selectionText = signal<string>("");
  const translating = signal<boolean>(false);
  const translatedText = signal<string | null>(null);
  const translatedModel = signal<string | null>(null);
  const translatedTerms = signal<readonly LiteratureTranslationTerm[]>([]);
  const translateError = signal<string | null>(null);
  const copyFeedback = signal<string | null>(null);

  const models = signal<readonly ModelInfo[]>([]);
  const selectedTranslationModel = signal<string>("");
  const savingVault = signal<boolean>(false);
  const vaultBanner = signal<{ tone: "ok" | "warn"; text: string; path?: string } | null>(null);

  let webViewHandle: LazyArtifactWebViewHandle | null = null;
  let scheduler: ContinuousPageScheduler | null = null;
  let activeBridgeToken = "";
  let translateSeq = 0;
  let modelPatchSeq = 0;
  let autoTimer: ReturnType<typeof setTimeout> | undefined;
  let lastPageTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingPersistPage: { paperId: string; page: number } | null = null;
  let outlineSeq = 0;
  let annotationSeq = 0;
  let shellSeq = 0;
  let dragStartWidth = 390;

  const flushLastPage = () => {
    if (lastPageTimer !== undefined) { clearTimeout(lastPageTimer); lastPageTimer = undefined; }
    if (!pendingPersistPage) return;
    const { paperId, page } = pendingPersistPage;
    pendingPersistPage = null;
    props.onPersistLastPage?.(paperId, page);
    void props.client.literature.update?.(paperId, { lastPage: page }).catch(() => {});
  };

  const schedulePersistLastPage = (paperId: string, page: number) => {
    pendingPersistPage = { paperId, page };
    if (lastPageTimer !== undefined) clearTimeout(lastPageTimer);
    lastPageTimer = setTimeout(() => { flushLastPage(); }, LAST_PAGE_DEBOUNCE_MS);
  };

  const scrollToPage = (page: number, pulseAnnotationId?: string) => {
    const clamped = Math.max(1, Math.min(totalPages(), Math.floor(page)));
    currentPage.set(clamped);
    schedulePersistLastPage(props.paper.id, clamped);
    scheduler?.focusPage(clamped);
    webViewHandle?.injectJavaScript(
      buildScrollToPageJs(clamped, { pulseAnnotationId, reduceMotion: reduceMotion() }),
    );
  };

  let prevWideState: boolean = railOpen();
  effect(() => {
    const wide = isWide();
    if (wide === prevWideState) return;
    prevWideState = wide;
    railOpen.set(wide);
  });

  const headerStatus = (): "err" | "working" | "ok" =>
    props.previewError ? "err" : !documentReady() && props.previewLoading ? "working" : "ok";

  const actions = createReaderActions({
    getClient: () => props.client, getPaper: () => props.paper, scrollToPage,
    onSearchHighlight: (q) => webViewHandle?.injectJavaScript(buildSearchHighlightJs(q)),
    currentPage, totalPages, selectionText, annotations, activeAnnColor,
    savingVault, vaultBanner, searchQuery, searching, searchHits, activeHitIndex,
  });

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => { dragStartWidth = clampedRailWidth(); },
    onPanResponderMove: (_, gesture) => {
      if (!Number.isFinite(gesture.dx)) return;
      railWidth.set(resolveAdaptiveRailLayout(effectiveWidth(), dragStartWidth - gesture.dx).clampedRailWidth);
    },
  });

  effect(() => {
    const bindings: Record<string, () => void> = { "mod+f": () => searchOpen.set(true) };
    if (pendingDraft() || editingAnnotationId()) {
      bindings.escape = () => { pendingDraft.set(null); editingAnnotationId.set(null); editingAnchor.set(null); };
    }
    const unbind = keymap.bind(bindings, { when: "always", overFocused: true });
    return () => { if (typeof unbind === "function") unbind(); };
  });

  effect(() => {
    const activeClient = props.client;
    let cancelled = false;
    void Promise.all([
      activeClient.settings.listModels().catch(() => [] as ModelInfo[]),
      activeClient.settings.listProviders().catch(() => [] as ProviderAuthInfo[]),
      activeClient.settings.get().catch(() => null),
    ]).then(([modelList, providerList, snap]) => {
      if (cancelled) return;
      const connected = connectedModels(modelList, providerList);
      models.set(connected);
      const enabledOptions = buildModelOptions(connected);
      const preferred = snap?.translationModel ?? snap?.defaultModel ?? "";
      selectedTranslationModel.set(enabledOptions.find((o) => o.value === preferred)?.value ?? enabledOptions[0]?.value ?? "");
    });
    return () => { cancelled = true; };
  });

  // Mount-Once Continuous Shell + Scheduler initialization per paper (tracks ONLY paperId)
  let prevReaderPaperId: string | null = null;
  effect(() => {
    const paperId = props.paper?.id ?? null;
    if (paperId === prevReaderPaperId) return;
    flushLastPage();
    scheduler?.dispose();
    scheduler = null;
    webViewHandle = null;
    prevReaderPaperId = paperId;
    if (!paperId) return;

    untracked(() => {
      const paper = props.paper;
      const activeClient = props.client;
      translateSeq++; actions.resetSearchSeq();
      if (autoTimer !== undefined) clearTimeout(autoTimer);
      selectionText.set(""); translating.set(false); translatedText.set(null);
      translatedModel.set(null); translatedTerms.set([]); translateError.set(null);
      copyFeedback.set(null); vaultBanner.set(null); searchHits.set([]); activeHitIndex.set(0);
      pendingDraft.set(null); editingAnnotationId.set(null); editingAnchor.set(null); annotationTool.set("select");
      activeBridgeToken = `br_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
      const initPage = Math.max(1, props.pdfPage?.number ?? paper.lastPage ?? 1);
      currentPage.set(initPage); documentReady.set(false); shellHtml.set(undefined);

      const annSeq = ++annotationSeq;
      void loadPaperAnnotations(activeClient, paperId)
        .then((loaded) => {
          if (annSeq === annotationSeq && props.paper.id === paperId) annotations.set(loaded);
        })
        .catch(() => {});

      const seq = ++outlineSeq;
      outlineLoading.set(true);
      void (activeClient.literature.outline ? activeClient.literature.outline(paperId) : Promise.resolve([]))
        .then((items) => { if (seq === outlineSeq && props.paper.id === paperId) outlineItems.set(items); })
        .catch(() => { if (seq === outlineSeq && props.paper.id === paperId) outlineItems.set([]); })
        .finally(() => { if (seq === outlineSeq && props.paper.id === paperId) outlineLoading.set(false); });

      const sSeq = ++shellSeq;
      void (activeClient.literature.pageMetrics ? activeClient.literature.pageMetrics(paperId).catch(() => null) : Promise.resolve(null))
        .then((metrics) => {
          if (sSeq !== shellSeq || props.paper.id !== paperId) return;
          const count = Math.max(1, metrics?.pageCount ?? props.pdfPage?.pages ?? paper.pageCount ?? 1);
          totalPages.set(count);
          const target = Math.max(1, Math.min(count, initPage));
          currentPage.set(target);
          shellHtml.set(buildContinuousReaderShellHtml({
            totalPages: count, pageDimensions: metrics?.pages, initialPage: target, zoom: zoom(), bridgeToken: activeBridgeToken,
          }));
          documentReady.set(true);
          if (activeClient.literature.previewPage) {
            scheduler = new ContinuousPageScheduler({
              paperId, totalPages: count,
              fetchPage: (id, p) => activeClient.literature.previewPage!(id, p),
              onPageReady: (p, safeInnerHtml) => { webViewHandle?.injectJavaScript(buildMountPageJs(p, safeInnerHtml)); },
            });
            const seeded = untracked(() => props.pdfPage);
            if (seeded?.html) scheduler.seedPage(seeded.number, seeded.html, seeded.text);
          }
        });
    });
  });

  // Seed late-arriving initial pdfPage into an already-live scheduler without disposing it
  effect(() => {
    const page = props.pdfPage;
    if (!page?.html || !scheduler) return;
    if (untracked(() => props.paper?.id ?? null) !== prevReaderPaperId) return;
    scheduler.seedPage(page.number, page.html, page.text);
  });

  // Unmount-only disposal for scheduler and timers
  cleanup(() => { if (autoTimer !== undefined) clearTimeout(autoTimer); flushLastPage(); scheduler?.dispose(); scheduler = null; });

  // Zero-reload hot updates via injectJavaScript
  effect(() => { const list = annotations(); webViewHandle?.injectJavaScript(buildSetAnnotationsJs(list)); });
  effect(() => { const tool = annotationTool(); webViewHandle?.injectJavaScript(buildSetToolJs(tool)); });
  effect(() => { const z = zoom(); webViewHandle?.injectJavaScript(buildSetZoomJs(z)); });

  const syncWebViewBridge = (handle?: LazyArtifactWebViewHandle | null) => {
    const active = handle ?? webViewHandle;
    if (!active) return;
    webViewHandle = active;
    active.injectJavaScript(buildSetZoomJs(zoom()));
    active.injectJavaScript(buildSetToolJs(annotationTool()));
    active.injectJavaScript(buildSetAnnotationsJs(annotations()));
    scheduler?.resetMounted();
    const seeded = untracked(() => props.pdfPage);
    if (seeded?.html) scheduler?.seedPage(seeded.number, seeded.html, seeded.text);
    scheduler?.focusPage(currentPage());
  };
  const handleWebViewReady = (handle: LazyArtifactWebViewHandle) => { syncWebViewBridge(handle); };

  const handleTranslate = (overrideText?: string) => {
    const raw = (overrideText ?? selectionText()).trim();
    if (!raw) { translateError.set(lt("lit.translateEmptyError")); return; }
    if (overrideText !== undefined) selectionText.set(overrideText);
    const seq = ++translateSeq;
    const lang = targetLang();
    const paperId = props.paper.id;
    const activeClient = props.client;
    translating.set(true); translateError.set(null); copyFeedback.set(null);

    void (async () => {
      try {
        const res = await activeClient.literature.translateSelection(raw, lang);
        if (seq !== translateSeq || props.paper.id !== paperId || props.client !== activeClient) return;
        translatedText.set(res.translatedText ?? res.translated);
        translatedModel.set(res.model || selectedTranslationModel() || null);
        translatedTerms.set(normalizeTerms(res.terms));
      } catch (err) {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) {
          translateError.set(actionError(err, "翻译未完成，请重新选择文本后再试。", "Select the text again and retry translation."));
        }
      } finally {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) translating.set(false);
      }
    })();
  };

  const handleBridgeMessage = (raw: unknown) => {
    const msg = parseReaderBridgeMessage(raw, activeBridgeToken || undefined);
    if (!msg) return;
    if (msg.type === "reader_ready") {
      syncWebViewBridge();
      return;
    }
    if (msg.type === "viewport" || msg.type === "page") {
      const target = msg.type === "viewport" ? msg.visiblePage : msg.page;
      const clamped = Math.max(1, Math.min(totalPages(), target));
      if (currentPage() !== clamped) { currentPage.set(clamped); schedulePersistLastPage(props.paper.id, clamped); }
      scheduler?.focusPage(clamped);
      return;
    }
    if (msg.type === "selection_ready") {
      selectionText.set(msg.quote); translateError.set(null); editingAnnotationId.set(null);
      pendingDraft.set({ kind: "highlight", page: msg.page, quote: msg.quote, rects: msg.rects, anchor: msg.anchor });
      if (rightTab() === "translate" && autoTranslate()) {
        if (autoTimer !== undefined) clearTimeout(autoTimer);
        autoTimer = setTimeout(() => { handleTranslate(msg.quote); }, 300);
      }
      return;
    }
    if (msg.type === "area_ready" || msg.type === "pin_ready") {
      editingAnnotationId.set(null);
      pendingDraft.set({ kind: msg.type === "area_ready" ? "area" : "note", page: msg.page, quote: "", rects: msg.rects, anchor: msg.anchor });
      return;
    }
    if (msg.type === "annotation_click") {
      pendingDraft.set(null);
      editingAnnotationId.set(annotations().some((a) => a.id === msg.id) ? msg.id : null);
      editingAnchor.set(msg.anchor);
      return;
    }
    if (msg.type === "selection") {
      selectionText.set(msg.text);
      if (rightTab() === "translate" && autoTranslate()) {
        if (autoTimer !== undefined) clearTimeout(autoTimer);
        autoTimer = setTimeout(() => { handleTranslate(msg.text); }, 300);
      }
    }
  };

  const handleCreateDraftWithColor = (color: LiteratureAnnotationColor, comment?: string) => {
    const draft = pendingDraft();
    if (!draft) return;
    actions.handleCreateAnnotation({
      page: draft.page, kind: draft.kind, color, rects: draft.rects, quote: draft.quote,
      ...(comment ? { comment, note: comment } : {}),
    });
    pendingDraft.set(null);
    if (draft.kind !== "highlight") annotationTool.set("select");
  };

  const handleAskAiFromBar = (quote: string, page: number) => {
    if (quote) selectionText.set(quote);
    currentPage.set(page);
    rightTab.set("ask");
    if (!railOpen()) railOpen.set(true);
  };

  const handleTranslationModelChange = (modelRef: string) => {
    if (!buildModelOptions(models()).some((o) => o.value === modelRef)) return;
    const prev = selectedTranslationModel();
    const seq = ++modelPatchSeq;
    selectedTranslationModel.set(modelRef);
    translateError.set(null);
    void props.client.settings.patch({ translationModel: modelRef }).catch((err) => {
      if (seq !== modelPatchSeq) return;
      selectedTranslationModel.set(prev);
      translateError.set(actionError(err, "保存翻译模型失败，请重试。", "Failed to save translation model."));
    });
  };

  const modelOptions = () => buildModelOptions(models());
  const paperOptions = () =>
    props.records.map((rec) => {
      const title = cleanLiteratureTitle(rec.title);
      return { value: rec.id, label: hasValidPaperYear(rec.year) ? `${rec.year} · ${title}` : title };
    });

  return {
    rightTab, railOpen, railWidth, clampedRailWidth, headerStatus,
    zoom, annotationTool, shellHtml,
    searchOpen, searchQuery, searching, searchHits, activeHitIndex,
    annotations, activeAnnColor, pendingDraft, editingAnnotationId, editingAnnotation, editingAnchor,
    outlineItems, outlineLoading,
    autoTranslate, targetLang, selectionText, translating, translatedText, translatedModel,
    translatedTerms, translateError, copyFeedback, selectedTranslationModel, savingVault, vaultBanner,
    pan, isWide, currentPage, totalPages, modelOptions, paperOptions,
    handleWebViewReady, handleBridgeMessage, handleTranslate, handleCreateDraftWithColor, handleAskAiFromBar,
    handleUpdateAnnotationColor: (ann: LiteratureAnnotation, color: LiteratureAnnotationColor) =>
      actions.handleUpdateAnnotation(ann, { color }),
    handleUpdateAnnotationComment: (ann: LiteratureAnnotation, comment: string) =>
      actions.handleUpdateAnnotation(ann, { comment, note: comment }),
    handleDeleteAnnotation: actions.handleDeleteAnnotation,
    handleAddBookmark: actions.handleAddBookmark,
    handleJumpToPage: actions.handleJumpToPage,
    handleSaveToVault: actions.handleSaveToVault,
    handleExportAnnotationsToVault: actions.handleExportAnnotationsToVault,
    handleTranslationModelChange,
    handleInPaperSearch: actions.handleInPaperSearch,
    handleStepHit: actions.handleStepHit,
    handleClearSearchHighlight: () => webViewHandle?.injectJavaScript(buildSearchHighlightJs("")),
    flushLastPage,
  };
}
