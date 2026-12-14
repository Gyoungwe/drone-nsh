import { effect, keymap, PanResponder, signal, windowSize } from "nsh";
import type {
  LiteratureAnnotation,
  LiteratureAnnotationColor,
  LiteratureOutlineItem,
  LiteratureSearchHit,
  LiteratureTranslationTerm,
  ModelInfo,
  ProviderAuthInfo,
} from "../../client";
import { connectedModels, modelOptions as buildModelOptions } from "../../client/model-options";
import { actionError } from "../../i18n/feedback";
import { loadPaperAnnotations } from "./annotations";
import { hasValidPaperYear, normalizeTerms } from "./bibtex";
import type {
  LiteratureReaderViewProps,
  ReaderRightTab,
  TranslationDirection,
} from "./LiteratureReaderView";
import type { PdfScrollMode, PdfViewMode, PdfZoomPreset } from "./LiteratureReaderToolbar";
import { createReaderActions } from "./reader-actions";
import {
  computeContinuousWindow,
  stitchContinuousPdfHtml,
  type ContinuousPdfPage,
} from "./reader-continuous-pdf";
import type { RefinedFontSize } from "./RefinedTextView";
import { lt } from "./strings";

export function useLiteratureReader(props: LiteratureReaderViewProps) {
  const rightTab = signal<ReaderRightTab>(props.initialTab ?? "translate");
  const railOpen = signal<boolean>(true);
  const railWidth = signal<number>(390);

  // PDF viewer toolbar state
  const zoom = signal<PdfZoomPreset>("fit");
  const scrollMode = signal<PdfScrollMode>("single");
  const viewMode = signal<PdfViewMode>("original");
  const refinedFontSize = signal<RefinedFontSize>("md");
  const continuousFetched = signal<{ pages: ContinuousPdfPage[]; activeHtml: string; activePage: number; totalPages: number } | null>(null);
  const continuousWindow = signal<{ start: number; end: number; total: number } | null>(null);
  const continuousExpand = signal<{ extraBefore: number; extraAfter: number }>({
    extraBefore: 0,
    extraAfter: 0,
  });
  const searchOpen = signal<boolean>(false);
  const searchQuery = signal<string>("");
  const searching = signal<boolean>(false);
  const searchHits = signal<readonly LiteratureSearchHit[]>([]);
  const activeHitIndex = signal<number>(0);

  // Annotations state
  const annotations = signal<readonly LiteratureAnnotation[]>([]);
  const noteComposerOpen = signal<boolean>(false);
  const noteDraft = signal<string>("");
  const activeAnnColor = signal<LiteratureAnnotationColor>("yellow");

  // Outline state
  const outlineItems = signal<readonly LiteratureOutlineItem[]>([]);
  const outlineLoading = signal<boolean>(false);

  // Translation state
  const autoTranslate = signal<boolean>(true);
  const targetLang = signal<TranslationDirection>("zh");
  const selectionText = signal<string>("");
  const translating = signal<boolean>(false);
  const translatedText = signal<string | null>(null);
  const translatedModel = signal<string | null>(null);
  const translatedTerms = signal<readonly LiteratureTranslationTerm[]>([]);
  const translateError = signal<string | null>(null);
  const copyFeedback = signal<string | null>(null);

  // Model selector state
  const models = signal<readonly ModelInfo[]>([]);
  const selectedTranslationModel = signal<string>("");

  // Vault save feedback
  const savingVault = signal<boolean>(false);
  const vaultBanner = signal<{ tone: "ok" | "warn"; text: string } | null>(null);

  let translateSeq = 0;
  let modelPatchSeq = 0;
  let autoTimer: number | undefined;
  let outlineSeq = 0;
  let annotationSeq = 0;
  let continuousSeq = 0;
  let dragStartWidth = 390;

  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveWidth() >= 820;
  const currentPage = () => props.pdfPage?.number ?? props.paper.lastPage ?? 1;
  const totalPages = () => props.pdfPage?.pages ?? props.paper.pageCount ?? 1;

  const actions = createReaderActions({
    getClient: () => props.client,
    getPaper: () => props.paper,
    getPdfPageNumber: () => props.pdfPage?.number,
    onPage: (page) => props.onPage?.(page),
    currentPage,
    totalPages,
    selectionText,
    annotations,
    activeAnnColor,
    noteComposerOpen,
    noteDraft,
    continuousExpand,
    savingVault,
    vaultBanner,
    searchQuery,
    searching,
    searchHits,
    activeHitIndex,
  });

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      dragStartWidth = railWidth();
    },
    onPanResponderMove: (_, gesture) => {
      const maxW = Math.max(
        340,
        Math.min(560, Math.floor((props.stageWidth ?? windowSize().width) * 0.52)),
      );
      const next = Math.max(300, Math.min(maxW, dragStartWidth - gesture.dx));
      railWidth.set(next);
    },
  });

  // Bind ⌘F for in-paper full-text search while reader is mounted
  effect(() => {
    const unbind = keymap.bind({
      "mod+f": () => {
        searchOpen.set(true);
      },
    });
    return () => {
      if (typeof unbind === "function") unbind();
    };
  });

  // Load available models & current translationModel setting (strictly enabled & connected only)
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
      const valid =
        enabledOptions.find((o) => o.value === preferred)?.value ?? enabledOptions[0]?.value ?? "";
      selectedTranslationModel.set(valid);
    });
    return () => {
      cancelled = true;
    };
  });

  // Reset per-paper state & fetch PDF outline only when switching to a different paper ID
  let prevReaderPaperId: string | null = null;
  effect(() => {
    const paperId = props.paper.id;
    const activeClient = props.client;
    if (paperId === prevReaderPaperId) return;
    prevReaderPaperId = paperId;
    translateSeq++;
    actions.resetSearchSeq();
    continuousSeq++;
    if (autoTimer !== undefined) clearTimeout(autoTimer);
    selectionText.set("");
    translating.set(false);
    translatedText.set(null);
    translatedModel.set(null);
    translatedTerms.set([]);
    translateError.set(null);
    copyFeedback.set(null);
    vaultBanner.set(null);
    searchHits.set([]);
    activeHitIndex.set(0);
    continuousFetched.set(null);
    continuousWindow.set(null);
    continuousExpand.set({ extraBefore: 0, extraAfter: 0 });
    noteComposerOpen.set(false);
    noteDraft.set("");

    const annSeq = ++annotationSeq;
    void loadPaperAnnotations(activeClient, paperId).then((loaded) => {
      if (annSeq === annotationSeq && props.paper.id === paperId) {
        annotations.set(loaded);
      }
    });

    const seq = ++outlineSeq;
    outlineLoading.set(true);
    void (async () => {
      try {
        const items = activeClient.literature.outline
          ? await activeClient.literature.outline(paperId)
          : [];
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineItems.set(items);
        }
      } catch {
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineItems.set([]);
        }
      } finally {
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineLoading.set(false);
        }
      }
    })();

    return () => {
      if (autoTimer !== undefined) clearTimeout(autoTimer);
    };
  });

  // Invalidate pending/in-flight auto-translation on page flip to prevent stale cross-page races
  let prevPageNumber: number | undefined;
  effect(() => {
    const nextPage = props.pdfPage?.number;
    if (prevPageNumber === undefined) {
      prevPageNumber = nextPage;
      return;
    }
    if (nextPage === prevPageNumber) return;
    prevPageNumber = nextPage;
    if (autoTimer !== undefined) {
      clearTimeout(autoTimer);
      autoTimer = undefined;
    }
    translateSeq++;
    translating.set(false);
  });

  // Build continuous-scroll page window around current target page (decoupled from annotations)
  effect(() => {
    const mode = scrollMode();
    const pageInfo = props.pdfPage;
    const paperId = props.paper.id;
    const activeClient = props.client;
    const expand = continuousExpand();
    if (mode !== "continuous" || !pageInfo || !activeClient.literature.previewPage) {
      continuousFetched.set(null);
      continuousWindow.set(null);
      return;
    }
    const seq = ++continuousSeq;
    const totalPagesCount = Math.max(1, pageInfo.pages);
    const baseWindow = computeContinuousWindow(pageInfo.number, totalPagesCount);
    const startPage = Math.max(1, baseWindow.start - expand.extraBefore);
    const endPage = Math.min(totalPagesCount, baseWindow.end + expand.extraAfter);
    continuousWindow.set({ start: startPage, end: endPage, total: totalPagesCount });

    void (async () => {
      try {
        const fetched: ContinuousPdfPage[] = [];
        for (let p = startPage; p <= endPage; p += 2) {
          if (seq !== continuousSeq || props.paper.id !== paperId) return;
          const batchNums = p + 1 <= endPage ? [p, p + 1] : [p];
          const batchPages = await Promise.all(
            batchNums.map(async (pageNum): Promise<ContinuousPdfPage> => {
              if (pageNum === pageInfo.number && pageInfo.html) {
                return { page: pageNum, html: pageInfo.html };
              }
              const html = await activeClient.literature
                .previewPage!(paperId, pageNum)
                .then((res) => res.html)
                .catch(() => "");
              return { page: pageNum, html };
            }),
          );
          fetched.push(...batchPages);
        }
        if (seq !== continuousSeq || props.paper.id !== paperId) return;
        continuousFetched.set({ pages: fetched, activeHtml: pageInfo.html, activePage: pageInfo.number, totalPages: totalPagesCount });
      } catch {
        if (seq === continuousSeq) continuousFetched.set(null);
      }
    })();
    return () => {
      continuousSeq++;
    };
  });

  const modelOptions = () => buildModelOptions(models());
  const paperOptions = () =>
    props.records.map((rec) => ({
      value: rec.id,
      label: hasValidPaperYear(rec.year) ? `${rec.year} · ${rec.title}` : rec.title,
    }));
  const effectivePdfHtml = () => {
    const fetched = scrollMode() === "continuous" ? continuousFetched() : null;
    return fetched
      ? stitchContinuousPdfHtml(fetched.pages, fetched.activeHtml, fetched.activePage, annotations(), fetched.totalPages)
      : props.pdfPage?.html;
  };

  const handleTranslate = (overrideText?: string) => {
    const raw = (overrideText ?? selectionText()).trim();
    if (!raw) {
      translateError.set(lt("lit.translateEmptyError"));
      return;
    }
    if (overrideText !== undefined) selectionText.set(overrideText);
    const seq = ++translateSeq;
    const lang = targetLang();
    const paperId = props.paper.id;
    const activeClient = props.client;
    translating.set(true);
    translateError.set(null);
    copyFeedback.set(null);

    void (async () => {
      try {
        const res = await activeClient.literature.translateSelection(raw, lang);
        if (seq !== translateSeq || props.paper.id !== paperId || props.client !== activeClient) return;
        translatedText.set(res.translatedText ?? res.translated);
        translatedModel.set(res.model || selectedTranslationModel() || null);
        translatedTerms.set(normalizeTerms(res.terms));
      } catch (err) {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) {
          translateError.set(
            actionError(
              err,
              "翻译未完成，请重新选择文本后再试。",
              "Select the text again and retry translation.",
            ),
          );
        }
      } finally {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) {
          translating.set(false);
        }
      }
    })();
  };

  const handleSelectionFromPdf = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    selectionText.set(clean);
    translateError.set(null);
    rightTab.set("translate");
    if (!railOpen()) railOpen.set(true);

    if (autoTimer !== undefined) clearTimeout(autoTimer);
    if (!autoTranslate()) {
      translateSeq++;
      translating.set(false);
      translatedText.set(null);
      translatedModel.set(null);
      translatedTerms.set([]);
      return;
    }
    autoTimer = setTimeout(() => {
      handleTranslate(clean);
    }, 300) as unknown as number;
  };

  const handleSelectionFromRefined = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    selectionText.set(clean);
    translateError.set(null);
    if (rightTab() === "translate" && autoTranslate()) {
      if (autoTimer !== undefined) clearTimeout(autoTimer);
      autoTimer = setTimeout(() => {
        handleTranslate(clean);
      }, 300) as unknown as number;
    }
  };

  const handleTranslationModelChange = (modelRef: string) => {
    if (!modelOptions().some((o) => o.value === modelRef)) return;
    const prev = selectedTranslationModel();
    const seq = ++modelPatchSeq;
    selectedTranslationModel.set(modelRef);
    translateError.set(null);
    void props.client.settings.patch({ translationModel: modelRef }).catch((err) => {
      if (seq !== modelPatchSeq) return;
      selectedTranslationModel.set(prev);
      translateError.set(
        actionError(err, "保存翻译模型失败，请重试。", "Failed to save translation model."),
      );
    });
  };

  return {
    rightTab,
    railOpen,
    railWidth,
    zoom,
    scrollMode,
    viewMode,
    refinedFontSize,
    continuousWindow,
    continuousExpand,
    searchOpen,
    searchQuery,
    searching,
    searchHits,
    activeHitIndex,
    annotations,
    noteComposerOpen,
    noteDraft,
    activeAnnColor,
    outlineItems,
    outlineLoading,
    autoTranslate,
    targetLang,
    selectionText,
    translating,
    translatedText,
    translatedModel,
    translatedTerms,
    translateError,
    copyFeedback,
    selectedTranslationModel,
    savingVault,
    vaultBanner,
    pan,
    isWide,
    currentPage,
    totalPages,
    modelOptions,
    paperOptions,
    effectivePdfHtml,
    handleTranslate,
    handleSelectionFromPdf,
    handleSelectionFromRefined,
    handleCreateAnnotation: actions.handleCreateAnnotation,
    handleUpdateAnnotationNote: actions.handleUpdateAnnotationNote,
    handleDeleteAnnotation: actions.handleDeleteAnnotation,
    handleJumpToPage: actions.handleJumpToPage,
    handleSaveToVault: actions.handleSaveToVault,
    handleExportAnnotationsToVault: actions.handleExportAnnotationsToVault,
    handleTranslationModelChange,
    handleInPaperSearch: actions.handleInPaperSearch,
    handleStepHit: actions.handleStepHit,
  };
}
