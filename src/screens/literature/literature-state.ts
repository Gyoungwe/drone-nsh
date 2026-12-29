import { effect, openUrl, signal, Storage, windowSize } from "nsh";
import type { ViewRef } from "nsh";
import type { DroneClient, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import type { FilterPillItem } from "../../primitives";
import { hasValidPaperYear, type FormattedImportError } from "./bibtex";
import { openCitationsViewerFromLiterature } from "./citations-shortcut";
import { isLocalPdf } from "./LazyArtifactWebView";
import type { AbstractViewMode, AskDronePaperContext, LiteratureNotice } from "./LiteratureDetailPane";
import type { PaperQaTurn, ReaderRightTab } from "./LiteratureReaderView";
import type { YearSortDirection } from "./LiteratureTable";
import {
  createLiteratureImportActions,
  decodeDroppedFileUris,
  importLimitMessage,
  pickerPaths,
} from "./literature-import-actions";
import type { ReaderPdfPageData } from "./refined-blocks";
import { lt } from "./strings";

export { decodeDroppedFileUris, importLimitMessage, pickerPaths };
export type VerificationFilter = "all" | "verified" | "pending" | "conflict";
export type LiteratureViewMode = "table" | "bookshelf";
export type LiteratureSortMode = "year-desc" | "year-asc" | "title-asc" | "imported-desc";

export interface LiteratureScreenProps {
  client: DroneClient;
  stageWidth?: number;
  initialViewMode?: LiteratureViewMode;
  onAskDroneAboutPaper?: (paper: LiteratureRecord, context?: AskDronePaperContext) => void;
  onOpenInKnowledge?: (notePath: string) => void;
  onNotify?: (notice: LiteratureNotice) => void;
  projectCwd?: string;
  sessionId?: string | null;
  onOpenCitationsViewer?: () => Promise<void> | void;
  active?: boolean;
  onCatalogChanged?: () => void;
  testID?: string;
}

const VIEW_PREF_KEY = "drone.literature.viewMode";
const DEFAULT_CATEGORIES = ["单细胞与空间转录组", "宏病毒组与微生物组", "方法学与基准评测"] as const;

export function createLiteratureState(props: LiteratureScreenProps) {
  const allRecords = signal<LiteratureRecord[]>([]);
  const searchQuery = signal<string>("");
  const debouncedQuery = signal<string>("");
  const categoryFilter = signal<string>("all");
  const verificationFilter = signal<VerificationFilter>("all");
  const sortMode = signal<LiteratureSortMode>("year-desc");
  const viewMode = signal<LiteratureViewMode>(props.initialViewMode ?? "table");
  const selectedId = signal<string | null>(null);
  const inspectedPaper = signal<LiteratureRecord | null>(null);
  const loadingDetail = signal<boolean>(false);
  const abstractMode = signal<AbstractViewMode>("bilingual");
  const loadError = signal<string | null>(null);
  const batchMode = signal<boolean>(false);
  const checkedIds = signal<ReadonlySet<string>>(new Set());
  const batchCategoryDraft = signal<string>("");
  const batchFeedback = signal<string | null>(null);
  const previewOpen = signal<boolean>(false);
  const annotationsRefreshSeq = signal<number>(0);
  const readerInitialTab = signal<ReaderRightTab>("translate");
  const pdfPage = signal<ReaderPdfPageData | null>(null);
  const previewLoading = signal<boolean>(false);
  const previewError = signal<string | null>(null);
  const inlineAskOpen = signal<boolean>(false);
  const qaByPaper = signal<Record<string, readonly PaperQaTurn[]>>({});
  const importOpen = signal<boolean>(false);
  const paths = signal<string[]>([]);
  const importQuery = signal<string>("");
  const importCategory = signal<string>("");
  const importSubmitting = signal<boolean>(false);
  const citationsOpening = signal<boolean>(false);
  const importMessage = signal<ViewRef | null>(null);
  const importError = signal<FormattedImportError | null>(null);

  let importButton: ViewRef | undefined;
  let inspectSeq = 0;
  let previewSeq = 0;
  let searchTimer: number | undefined;
  let activePreviewPaper: LiteratureRecord | null = null;
  let activePreviewPage = 1;
  let annotationsRefreshCounter = 0;
  const zh = () => language() === "zh";

  if (!props.initialViewMode) {
    void Storage.getItem(VIEW_PREF_KEY)
      .then((saved) => { if (saved === "bookshelf" || saved === "table") viewMode.set(saved); })
      .catch(() => {});
  }

  const setViewMode = (mode: LiteratureViewMode) => {
    viewMode.set(mode);
    void Storage.setItem(VIEW_PREF_KEY, mode).catch(() => {});
  };

  const persistLastPage = (paper: LiteratureRecord, pageNum: number) => {
    if (pageNum < 1 || paper.lastPage === pageNum) return;
    const updated: LiteratureRecord = { ...paper, lastPage: pageNum };
    allRecords.set(allRecords().map((r) => (r.id === paper.id ? updated : r)));
    if (inspectedPaper()?.id === paper.id) inspectedPaper.set(updated);
    void props.client.literature.update?.(paper.id, { lastPage: pageNum }).catch(() => {});
  };

  const closePreview = () => {
    const wasOpen = activePreviewPaper !== null;
    if (activePreviewPaper && activePreviewPage >= 1) persistLastPage(activePreviewPaper, activePreviewPage);
    activePreviewPaper = null;
    activePreviewPage = 1;
    previewSeq++;
    pdfPage.set(null);
    previewOpen.set(false);
    previewLoading.set(false);
    previewError.set(null);
    if (wasOpen) annotationsRefreshSeq.set(++annotationsRefreshCounter);
  };

  const handlePersistLastPage = (paperId: string, pageNum: number) => {
    if (pageNum < 1) return;
    const target = allRecords().find((r) => r.id === paperId) ?? (inspectedPaper()?.id === paperId ? inspectedPaper() : null);
    if (!target) return;
    const updated: LiteratureRecord = target.lastPage === pageNum ? target : { ...target, lastPage: pageNum };
    if (activePreviewPaper?.id === paperId) {
      activePreviewPaper = updated;
      activePreviewPage = pageNum;
    }
    if (target.lastPage === pageNum) return;
    allRecords.set(allRecords().map((r) => (r.id === paperId ? updated : r)));
    if (inspectedPaper()?.id === paperId) inspectedPaper.set(updated);
  };

  const inspectRecord = async (id: string) => {
    const seq = ++inspectSeq;
    const activeClient = props.client;
    if (selectedId() !== id) closePreview();
    selectedId.set(id);
    loadingDetail.set(true);
    try {
      const rec = await activeClient.literature.inspect(id);
      if (seq === inspectSeq && props.client === activeClient) inspectedPaper.set(rec);
    } catch (err) {
      if (seq === inspectSeq && props.client === activeClient) {
        loadError.set(actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."));
      }
    } finally {
      if (seq === inspectSeq && props.client === activeClient) loadingDetail.set(false);
    }
  };

  const recordCategory = (rec: LiteratureRecord): string => rec.category?.trim() || lt("lit.categoryUncategorized");

  const searchScopedRecords = (): LiteratureRecord[] => {
    const q = debouncedQuery().trim().toLowerCase();
    if (!q) return allRecords();
    return allRecords().filter(
      (r) =>
        r.title.toLowerCase().includes(q) || r.authors.toLowerCase().includes(q) ||
        r.journal.toLowerCase().includes(q) || r.doi.toLowerCase().includes(q) ||
        r.abstractZh.toLowerCase().includes(q) || r.abstractEn.toLowerCase().includes(q) ||
        (r.category?.toLowerCase().includes(q) ?? false),
    );
  };

  const categoryScopedRecords = (): LiteratureRecord[] => {
    const cat = categoryFilter();
    const base = searchScopedRecords();
    return cat === "all" ? base : base.filter((r) => recordCategory(r) === cat);
  };

  const visibleRecords = (): LiteratureRecord[] => {
    const filter = verificationFilter();
    const scoped = categoryScopedRecords();
    const filtered = filter === "all" ? scoped : scoped.filter((r) => r.verification === filter);
    const mode = sortMode();
    return [...filtered].sort((a, b) => {
      const yearA = hasValidPaperYear(a.year) ? a.year : 0;
      const yearB = hasValidPaperYear(b.year) ? b.year : 0;
      if (mode === "year-asc") return yearA - yearB || a.title.localeCompare(b.title);
      if (mode === "title-asc") return a.title.localeCompare(b.title);
      if (mode === "imported-desc") return (b.importedAt ?? 0) - (a.importedAt ?? 0) || yearB - yearA;
      return yearB - yearA || a.title.localeCompare(b.title);
    });
  };

  const syncSelection = (list: LiteratureRecord[]) => {
    const currentId = selectedId();
    if (currentId && list.some((r) => r.id === currentId)) return;
    if (list.length > 0) void inspectRecord(list[0]!.id);
    else { closePreview(); selectedId.set(null); inspectedPaper.set(null); }
  };

  effect(() => {
    const activeClient = props.client;
    let cancelled = false;
    closePreview(); loadError.set(null); searchQuery.set(""); debouncedQuery.set("");
    categoryFilter.set("all"); verificationFilter.set("all"); checkedIds.set(new Set());
    void activeClient.literature.list().then(
      (list) => { if (!cancelled) { allRecords.set(list); syncSelection(visibleRecords()); } },
      (err) => { if (!cancelled) loadError.set(actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again.")); },
    );
    return () => { cancelled = true; if (searchTimer !== undefined) clearTimeout(searchTimer); closePreview(); };
  });

  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    if (!query.trim()) { debouncedQuery.set(""); syncSelection(visibleRecords()); return; }
    searchTimer = setTimeout(() => { debouncedQuery.set(query); syncSelection(visibleRecords()); }, 180) as unknown as number;
  };

  const clearAllFilters = () => {
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    searchQuery.set(""); debouncedQuery.set(""); categoryFilter.set("all"); verificationFilter.set("all");
    syncSelection(visibleRecords());
  };

  const availableCategories = (): string[] => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const rec of allRecords()) {
      const cat = recordCategory(rec);
      if (!seen.has(cat)) { seen.add(cat); ordered.push(cat); }
    }
    return ordered;
  };

  const categoryFilterItems = (): FilterPillItem[] => {
    const base = searchScopedRecords();
    const active = categoryFilter();
    return [
      { id: "all", label: lt("lit.categoryAll"), count: base.length, active: active === "all" },
      ...availableCategories().map((cat) => ({
        id: cat, label: cat, count: base.filter((r) => recordCategory(r) === cat).length, active: active === cat,
      })),
    ];
  };

  const filterItems = (): FilterPillItem[] => {
    const base = categoryScopedRecords();
    const active = verificationFilter();
    return [
      { id: "all", label: lt("lit.filterAll"), count: base.length, active: active === "all" },
      { id: "verified", label: lt("lit.filterVerified"), count: base.filter((r) => r.verification === "verified").length, active: active === "verified" },
      { id: "pending", label: lt("lit.filterPending"), count: base.filter((r) => r.verification === "pending").length, active: active === "pending" },
      { id: "conflict", label: lt("lit.filterConflict"), count: base.filter((r) => r.verification === "conflict").length, active: active === "conflict" },
    ];
  };

  const handleOpenPreview = (paper: LiteratureRecord, number?: number, initialTab: ReaderRightTab = "translate") => {
    if (!isLocalPdf(paper.previewKind, paper.previewPath)) {
      const targetUrl = paper.url && /^https?:\/\//i.test(paper.url) ? paper.url
        : paper.doi.trim() ? `https://doi.org/${encodeURIComponent(paper.doi.trim())}`
        : `https://scholar.google.com/scholar?q=${encodeURIComponent(paper.title)}`;
      void openUrl(targetUrl);
      return;
    }
    if (activePreviewPaper && activePreviewPaper.id !== paper.id && activePreviewPage >= 1) {
      persistLastPage(activePreviewPaper, activePreviewPage);
    }
    const targetPage = Math.max(1, number ?? paper.lastPage ?? 1);
    const seq = ++previewSeq;
    const activeClient = props.client;
    if (inspectedPaper()?.id !== paper.id) { selectedId.set(paper.id); inspectedPaper.set(paper); }
    readerInitialTab.set(initialTab);
    previewOpen.set(true);
    if (number === undefined) pdfPage.set(null);
    previewLoading.set(true);
    previewError.set(null);
    void (async () => {
      try {
        if (!activeClient.literature.previewPage) {
          if (seq === previewSeq && props.client === activeClient) previewError.set(zh() ? "当前后台暂不支持本地 PDF 预览。" : "Local PDF preview is unavailable.");
          return;
        }
        const fetchPage = () => activeClient.literature.previewPage!(paper.id, targetPage);
        let page;
        try { page = await fetchPage(); } catch (firstErr) {
          const msg = firstErr instanceof Error ? firstErr.message : String(firstErr ?? "");
          if (/Pipe disconnected|Host pipe/i.test(msg) && seq === previewSeq && props.client === activeClient && inspectedPaper()?.id === paper.id) {
            await new Promise((r) => setTimeout(r, 800));
            if (seq !== previewSeq || props.client !== activeClient || inspectedPaper()?.id !== paper.id) return;
            page = await fetchPage();
          } else throw firstErr;
        }
        if (seq === previewSeq && props.client === activeClient) {
          if (!page.html) throw new Error();
          const resolvedPage = page.page ?? targetPage;
          activePreviewPaper = paper; activePreviewPage = resolvedPage;
          pdfPage.set({ ...page, number: resolvedPage });
          persistLastPage(paper, resolvedPage);
        }
      } catch (err) {
        if (seq === previewSeq && props.client === activeClient) {
          previewError.set(actionError(err, "无法打开原文，请检查文件是否可用。", "Check that the paper is available."));
        }
      } finally {
        if (seq === previewSeq && props.client === activeClient) previewLoading.set(false);
      }
    })();
  };

  const handleAppendQaTurn = (paperId: string, turn: PaperQaTurn) => {
    const prev = qaByPaper();
    qaByPaper.set({ ...prev, [paperId]: [...(prev[paperId] ?? []), turn] });
  };
  const handlePaperUpdated = (updated: LiteratureRecord) => {
    allRecords.set(allRecords().map((r) => (r.id === updated.id ? updated : r)));
    if (inspectedPaper()?.id === updated.id) inspectedPaper.set(updated);
  };
  const handlePaperDeleted = (paperId: string) => {
    allRecords.set(allRecords().filter((r) => r.id !== paperId));
    props.onCatalogChanged?.();
    const nextChecked = new Set(checkedIds()); nextChecked.delete(paperId); checkedIds.set(nextChecked);
    if (selectedId() === paperId) { selectedId.set(null); inspectedPaper.set(null); }
    syncSelection(visibleRecords());
  };
  const toggleCheck = (id: string) => {
    const next = new Set(checkedIds());
    if (next.has(id)) next.delete(id); else next.add(id);
    checkedIds.set(next); batchFeedback.set(null);
  };
  const selectedRecordsForBatch = () => allRecords().filter((r) => checkedIds().has(r.id));
  const imports = createLiteratureImportActions({
    getClient: () => props.client,
    paths, importQuery, importCategory, importSubmitting, importError, importOpen,
    searchQuery, debouncedQuery, allRecords, categoryFilter, verificationFilter,
    recordCategory, inspectRecord, onCatalogChanged: props.onCatalogChanged,
  });
  const handleBatchCopyBibtex = () => {
    const msg = imports.copyBibtex(selectedRecordsForBatch());
    if (msg) batchFeedback.set(msg);
  };
  const handleBatchCopyRis = () => {
    const msg = imports.copyRis(selectedRecordsForBatch());
    if (msg) batchFeedback.set(msg);
  };
  const handleBatchCategoryApply = () => {
    const cat = batchCategoryDraft().trim(); const list = selectedRecordsForBatch();
    if (!cat || !list.length) return;
    const activeClient = props.client;
    void (async () => {
      for (const rec of list) {
        if (activeClient.literature.update) {
          try { handlePaperUpdated(await activeClient.literature.update(rec.id, { category: cat })); } catch { /* continue */ }
        } else handlePaperUpdated({ ...rec, category: cat });
      }
      batchCategoryDraft.set("");
      batchFeedback.set(zh() ? `已将 ${list.length} 篇文献归入「${cat}」` : `Moved ${list.length} papers to "${cat}"`);
    })();
  };

  const handleOpenCitationsViewer = () => {
    if (citationsOpening()) return;
    citationsOpening.set(true);
    const task = props.onOpenCitationsViewer
      ? Promise.resolve().then(() => props.onOpenCitationsViewer!())
      : openCitationsViewerFromLiterature({
          client: props.client,
          cwd: props.projectCwd,
          sessionId: props.sessionId,
          onNotify: props.onNotify,
        });
    void task.catch(() => {}).finally(() => citationsOpening.set(false));
  };

  const effectiveStageWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveStageWidth() >= 760;
  const tableCompact = () => effectiveStageWidth() < 1040;
  const detailPaneWidth = () => isWide() ? Math.round(effectiveStageWidth() * 0.44) : effectiveStageWidth();
  effect(() => { if (props.active === false) closePreview(); });
  const inReaderMode = () => props.active !== false && previewOpen() && inspectedPaper() !== null;
  const hasActiveFilter = () => debouncedQuery().trim().length > 0 || categoryFilter() !== "all" || verificationFilter() !== "all";
  const activeQaHistory = (): readonly PaperQaTurn[] => { const paper = inspectedPaper(); return paper ? (qaByPaper()[paper.id] ?? []) : []; };
  const importQuickCategories = (): string[] => [...new Set<string>([...availableCategories(), ...DEFAULT_CATEGORIES])];
  const yearSortDirection = (): YearSortDirection => (sortMode() === "year-asc" ? "asc" : "desc");

  return {
    allRecords, searchQuery, categoryFilter, verificationFilter, sortMode, viewMode, setViewMode,
    selectedId, inspectedPaper, loadingDetail, abstractMode, loadError,
    batchMode, checkedIds, batchCategoryDraft, batchFeedback,
    pdfPage, previewLoading, previewError, readerInitialTab, inlineAskOpen, annotationsRefreshSeq,
    importOpen, paths, importQuery, importCategory, importSubmitting, citationsOpening, importMessage, importError,
    handleOpenCitationsViewer,
    setImportButton: (node: ViewRef) => { importButton = node; },
    restoreImportFocus: () => importButton?.focus(),
    visibleRecords, syncSelection, inspectRecord, closePreview, handlePersistLastPage, handleSearchChange, clearAllFilters,
    categoryFilterItems, filterItems, handleOpenPreview, handleAppendQaTurn, handlePaperUpdated,
    handlePaperDeleted, toggleCheck, handleBatchCopyBibtex, handleBatchCopyRis, handleBatchCategoryApply,
    selectPaths: imports.selectPaths, choosePaths: imports.choosePaths,
    openImportModal: imports.openImportModal, handleImportSubmit: imports.handleImportSubmit,
    effectiveStageWidth, isWide, tableCompact, detailPaneWidth, inReaderMode, hasActiveFilter,
    activeQaHistory, importQuickCategories, yearSortDirection,
  };
}
