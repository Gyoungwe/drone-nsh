import { fieldStyle } from "../../primitives/fields";
import { SectionActions } from "../../primitives/Frames";
import type { ViewRef } from "nsh";
import { pageStyle, PAGE } from "../../theme/page";
import { SystemOs } from "drone-host-nshm";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { Clipboard, effect, openUrl, signal, Storage, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureRecord } from "../../client";
import {
  CountBadge,
  FilterPillGroup,
  InlineBanner,
  Segmented,
  Select,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  formatBibTeXBatch,
  formatImportError,
  formatRISBatch,
  hasValidPaperYear,
  type FormattedImportError,
} from "./bibtex";
import { isLocalPdf } from "./LazyArtifactWebView";
import { LiteratureBookshelf } from "./LiteratureBookshelf";
import { LiteratureDetailPane, type AbstractViewMode, type AskDronePaperContext, type LiteratureNotice } from "./LiteratureDetailPane";
import { LiteratureImportModal } from "./LiteratureImportModal";
import { LiteratureReaderView, type PaperQaTurn, type ReaderRightTab } from "./LiteratureReaderView";
import { LiteratureTable, type YearSortDirection } from "./LiteratureTable";
import { lt } from "./strings";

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
  active?: boolean;
  onCatalogChanged?: () => void;
  testID?: string;
}

const VIEW_PREF_KEY = "drone.literature.viewMode";

const DEFAULT_CATEGORIES = [
  "单细胞与空间转录组",
  "宏病毒组与微生物组",
  "方法学与基准评测",
] as const;

export function pickerPaths(json: string): string[] {
  const value: unknown = JSON.parse(json);
  if (
    !Array.isArray(value) ||
    !value.every(
      (path) =>
        typeof path === "string" &&
        /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) &&
        !path.includes("\0") &&
        !/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(path),
    )
  ) {
    throw new Error("Invalid picker response");
  }
  return value;
}

export function importLimitMessage(code: unknown, zh: boolean) {
  switch (code) {
    case "IMPORT_COUNT_LIMIT":
      return zh ? "每次最多导入 256 个 PDF，请分批导入。" : "Import up to 256 PDFs at a time.";
    case "IMPORT_BYTES_LIMIT":
      return zh ? "每次导入总量不能超过 256 MiB，请分批导入。" : "Import up to 256 MiB at a time.";
    case "IMPORT_CATEGORY_LIMIT":
      return zh ? "分类名称最多 128 个字符，请缩短后重试。" : "Use up to 128 characters for the category.";
    case "IMPORT_FILE_TOO_LARGE":
      return zh ? "单个 PDF 超过 128 MiB 上限，请压缩后再导入。" : "Single PDF exceeds 128 MiB limit.";
    default:
      return null;
  }
}

/**
 * Drone NSH Literature wing (Paper Light):
 * - Clean 2-row header (no institution login clutter), Bookshelf Grid / List Table toggle,
 *   180ms debounced local search, batch organize + BibTeX/RIS export, zero-swallow PDF import,
 *   responsive 1080×760 narrow layout, and immersive PDF reader with 3-tab right rail.
 */
export function LiteratureScreen(props: LiteratureScreenProps) {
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

  // Batch selection & BibTeX/RIS export state
  const batchMode = signal<boolean>(false);
  const checkedIds = signal<ReadonlySet<string>>(new Set());
  const batchCategoryDraft = signal<string>("");
  const batchFeedback = signal<string | null>(null);

  // Zero-idle WebView state: strictly closed at rest, unmounted immediately on close/switch/unmount
  const previewOpen = signal<boolean>(false);
  const readerInitialTab = signal<ReaderRightTab>("translate");
  const pdfPage = signal<{ number: number; pages: number; html: string; text?: string } | null>(null);
  const previewLoading = signal<boolean>(false);
  const previewError = signal<string | null>(null);

  // In-page Ask Dragonfly state (per-paper isolated history, never leaks across papers/projects)
  const inlineAskOpen = signal<boolean>(false);
  const qaByPaper = signal<Record<string, readonly PaperQaTurn[]>>({});

  // Import DOI / Local PDF modal state
  let importButton: ViewRef | undefined;
  const importOpen = signal<boolean>(false);
  const zh = () => language() === "zh";
  const paths = signal<string[]>([]);
  const importQuery = signal<string>("");
  const importCategory = signal<string>("");
  const importSubmitting = signal<boolean>(false);
  const importMessage = signal<ViewRef | null>(null);
  const importError = signal<FormattedImportError | null>(null);

  let inspectSeq = 0;
  let previewSeq = 0;
  let searchTimer: number | undefined;
  let activePreviewPaper: LiteratureRecord | null = null;
  let activePreviewPage = 1;

  // Restore persisted view preference (only when no explicit initialViewMode was passed)
  if (!props.initialViewMode) {
    void Storage.getItem(VIEW_PREF_KEY)
      .then((saved) => {
        if (saved === "bookshelf" || saved === "table") {
          viewMode.set(saved);
        }
      })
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
    if (activePreviewPaper && activePreviewPage >= 1) {
      persistLastPage(activePreviewPaper, activePreviewPage);
    }
    activePreviewPaper = null;
    activePreviewPage = 1;
    previewSeq++;
    pdfPage.set(null);
    previewOpen.set(false);
    previewLoading.set(false);
    previewError.set(null);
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
        loadError.set(
          actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."),
        );
      }
    } finally {
      if (seq === inspectSeq && props.client === activeClient) loadingDetail.set(false);
    }
  };

  const recordCategory = (rec: LiteratureRecord): string =>
    rec.category?.trim() || lt("lit.categoryUncategorized");

  const searchScopedRecords = (): LiteratureRecord[] => {
    const q = debouncedQuery().trim().toLowerCase();
    if (!q) return allRecords();
    return allRecords().filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.authors.toLowerCase().includes(q) ||
        r.journal.toLowerCase().includes(q) ||
        r.doi.toLowerCase().includes(q) ||
        r.abstractZh.toLowerCase().includes(q) ||
        r.abstractEn.toLowerCase().includes(q) ||
        (r.category?.toLowerCase().includes(q) ?? false),
    );
  };

  const categoryScopedRecords = (): LiteratureRecord[] => {
    const cat = categoryFilter();
    const base = searchScopedRecords();
    if (cat === "all") return base;
    return base.filter((r) => recordCategory(r) === cat);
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
    if (list.length > 0) {
      void inspectRecord(list[0]!.id);
    } else {
      closePreview();
      selectedId.set(null);
      inspectedPaper.set(null);
    }
  };

  effect(() => {
    const activeClient = props.client;
    let cancelled = false;
    closePreview();
    loadError.set(null);
    searchQuery.set("");
    debouncedQuery.set("");
    categoryFilter.set("all");
    verificationFilter.set("all");
    checkedIds.set(new Set());

    void activeClient.literature
      .list()
      .then((list) => {
        if (cancelled) return;
        allRecords.set(list);
        // Always select the 1st row of the sorted visible list (fixes default selection mismatch)
        syncSelection(visibleRecords());
      })
      .catch((err) => {
        if (cancelled) return;
        loadError.set(
          actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."),
        );
      });

    return () => {
      cancelled = true;
      if (searchTimer !== undefined) clearTimeout(searchTimer);
      closePreview();
    };
  });

  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    if (!query.trim()) {
      debouncedQuery.set("");
      syncSelection(visibleRecords());
      return;
    }
    searchTimer = setTimeout(() => {
      debouncedQuery.set(query);
      syncSelection(visibleRecords());
    }, 180) as unknown as number;
  };

  const clearAllFilters = () => {
    if (searchTimer !== undefined) clearTimeout(searchTimer);
    searchQuery.set("");
    debouncedQuery.set("");
    categoryFilter.set("all");
    verificationFilter.set("all");
    syncSelection(visibleRecords());
  };

  const availableCategories = (): string[] => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    for (const rec of allRecords()) {
      const cat = recordCategory(rec);
      if (!seen.has(cat)) {
        seen.add(cat);
        ordered.push(cat);
      }
    }
    return ordered;
  };

  const categoryFilterItems = (): FilterPillItem[] => {
    const base = searchScopedRecords();
    const active = categoryFilter();
    const cats = availableCategories();
    const items: FilterPillItem[] = [
      { id: "all", label: lt("lit.categoryAll"), count: base.length, active: active === "all" },
    ];
    for (const cat of cats) {
      items.push({
        id: cat,
        label: cat,
        count: base.filter((r) => recordCategory(r) === cat).length,
        active: active === cat,
      });
    }
    return items;
  };

  const filterItems = (): FilterPillItem[] => {
    const base = categoryScopedRecords();
    const active = verificationFilter();
    return [
      { id: "all", label: lt("lit.filterAll"), count: base.length, active: active === "all" },
      {
        id: "verified",
        label: lt("lit.filterVerified"),
        count: base.filter((r) => r.verification === "verified").length,
        active: active === "verified",
      },
      {
        id: "pending",
        label: lt("lit.filterPending"),
        count: base.filter((r) => r.verification === "pending").length,
        active: active === "pending",
      },
      {
        id: "conflict",
        label: lt("lit.filterConflict"),
        count: base.filter((r) => r.verification === "conflict").length,
        active: active === "conflict",
      },
    ];
  };

  const handleOpenPreview = (
    paper: LiteratureRecord,
    number?: number,
    initialTab: ReaderRightTab = "translate",
  ) => {
    // Non-local HTML/DOI records open in system browser rather than failing with a red banner
    if (!isLocalPdf(paper.previewKind, paper.previewPath)) {
      const targetUrl =
        paper.url && /^https?:\/\//i.test(paper.url)
          ? paper.url
          : paper.doi.trim()
            ? `https://doi.org/${encodeURIComponent(paper.doi.trim())}`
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
    if (inspectedPaper()?.id !== paper.id) {
      selectedId.set(paper.id);
      inspectedPaper.set(paper);
    }
    readerInitialTab.set(initialTab);
    previewOpen.set(true);
    if (number === undefined) pdfPage.set(null);
    previewLoading.set(true);
    previewError.set(null);

    void (async () => {
      try {
        if (activeClient.literature.previewPage) {
          const fetchPage = () => activeClient.literature.previewPage!(paper.id, targetPage);
          let page;
          try {
            page = await fetchPage();
          } catch (firstErr) {
            const msg = firstErr instanceof Error ? firstErr.message : String(firstErr ?? "");
            if (
              /Pipe disconnected|Host pipe/i.test(msg) &&
              seq === previewSeq &&
              props.client === activeClient &&
              inspectedPaper()?.id === paper.id
            ) {
              await new Promise((resolve) => setTimeout(resolve, 800));
              if (
                seq !== previewSeq ||
                props.client !== activeClient ||
                inspectedPaper()?.id !== paper.id
              ) {
                return;
              }
              page = await fetchPage();
            } else {
              throw firstErr;
            }
          }
          if (seq === previewSeq && props.client === activeClient) {
            if (!page.html) throw new Error();
            const resolvedPage = page.page ?? targetPage;
            activePreviewPaper = paper;
            activePreviewPage = resolvedPage;
            pdfPage.set({ ...page, number: resolvedPage });
            persistLastPage(paper, resolvedPage);
          }
          return;
        }
        if (seq === previewSeq && props.client === activeClient) {
          previewError.set(zh() ? "当前后台暂不支持本地 PDF 预览。" : "Local PDF preview is unavailable.");
        }
      } catch (err) {
        if (seq === previewSeq && props.client === activeClient) {
          previewError.set(
            actionError(err, "无法打开原文，请检查文件是否可用。", "Check that the paper is available."),
          );
        }
      } finally {
        if (seq === previewSeq && props.client === activeClient) previewLoading.set(false);
      }
    })();
  };

  const handleAppendQaTurn = (paperId: string, turn: PaperQaTurn) => {
    const prev = qaByPaper();
    const list = prev[paperId] ?? [];
    qaByPaper.set({
      ...prev,
      [paperId]: [...list, turn],
    });
  };

  const handlePaperUpdated = (updated: LiteratureRecord) => {
    allRecords.set(allRecords().map((r) => (r.id === updated.id ? updated : r)));
    if (inspectedPaper()?.id === updated.id) inspectedPaper.set(updated);
  };

  const handlePaperDeleted = (paperId: string) => {
    const remaining = allRecords().filter((r) => r.id !== paperId);
    allRecords.set(remaining);
    props.onCatalogChanged?.();
    const nextChecked = new Set(checkedIds());
    nextChecked.delete(paperId);
    checkedIds.set(nextChecked);
    if (selectedId() === paperId) {
      selectedId.set(null);
      inspectedPaper.set(null);
    }
    syncSelection(visibleRecords());
  };

  // Multi-select & batch operations
  const toggleCheck = (id: string) => {
    const next = new Set(checkedIds());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    checkedIds.set(next);
    batchFeedback.set(null);
  };

  const selectedRecordsForBatch = (): LiteratureRecord[] => {
    const ids = checkedIds();
    return allRecords().filter((r) => ids.has(r.id));
  };

  const handleBatchCopyBibtex = () => {
    const list = selectedRecordsForBatch();
    if (!list.length) return;
    void Clipboard.writeText(formatBibTeXBatch(list)).catch(() => {});
    batchFeedback.set(`${lt("lit.copiedBibtex")} (${list.length})`);
  };

  const handleBatchCopyRis = () => {
    const list = selectedRecordsForBatch();
    if (!list.length) return;
    void Clipboard.writeText(formatRISBatch(list)).catch(() => {});
    batchFeedback.set(`${lt("lit.copiedRis")} (${list.length})`);
  };

  const handleBatchCategoryApply = () => {
    const cat = batchCategoryDraft().trim();
    const list = selectedRecordsForBatch();
    if (!cat || !list.length) return;
    const activeClient = props.client;
    void (async () => {
      for (const rec of list) {
        if (activeClient.literature.update) {
          try {
            const updated = await activeClient.literature.update(rec.id, { category: cat });
            handlePaperUpdated(updated);
          } catch {
            // Keep processing remaining items
          }
        } else {
          handlePaperUpdated({ ...rec, category: cat });
        }
      }
      batchCategoryDraft.set("");
      batchFeedback.set(
        zh() ? `已将 ${list.length} 篇文献归入「${cat}」` : `Moved ${list.length} papers to "${cat}"`,
      );
    })();
  };

  // Import modal helpers
  function selectPaths(next: string[]) {
    if (!next.length) return;
    const unique = [...new Set([...paths(), ...next])];
    if (unique.length > 256) {
      paths.set([]);
      importQuery.set("");
      importError.set({ summary: importLimitMessage("IMPORT_COUNT_LIMIT", zh())! });
      return;
    }
    paths.set(unique);
    importQuery.set(unique[0]!);
    importError.set(null);
  }

  async function choosePaths(folder: boolean) {
    try {
      let result: string[];
      try {
        result = pickerPaths(SystemOs.chooseLiteraturePaths(folder));
      } catch (error) {
        if (!props.client.workspace.pickLiterature) throw error;
        result = await props.client.workspace.pickLiterature(folder);
      }
      if (result.length) selectPaths(result);
    } catch (err) {
      importError.set(formatImportError(err, zh()));
    }
  }

  const openImportModal = (prefillQuery?: string) => {
    paths.set([]);
    importQuery.set(prefillQuery ?? "");
    importCategory.set(categoryFilter() !== "all" ? categoryFilter() : "");
    importError.set(null);
    importOpen.set(true);
  };

  const handleImportSubmit = () => {
    const raw = importQuery().trim();
    const selectedFiles = paths();
    if (!raw && selectedFiles.length === 0) {
      importError.set({ summary: lt("lit.importEmptyError") });
      return;
    }
    const rawLooksLocal = /^(?:\/|~[\\/]?|\.{1,2}\/|file:|[a-z]:[\\/])|\.pdf$/i.test(raw);
    const local = selectedFiles.length > 0 || rawLooksLocal;
    const chosenCategory = importCategory().trim() || undefined;
    if (chosenCategory && chosenCategory.length > 128) {
      importError.set({ summary: importLimitMessage("IMPORT_CATEGORY_LIMIT", zh())! });
      return;
    }
    const activeClient = props.client;
    importSubmitting.set(true);
    importError.set(null);

    const effectivePaths = selectedFiles.length > 0
      ? (rawLooksLocal && !selectedFiles.includes(raw) ? [...selectedFiles, raw] : selectedFiles)
      : [raw];

    void (async () => {
      try {
        const created = local
          ? (
              await activeClient.literature.importPaths?.({
                paths: [...effectivePaths],
                category: chosenCategory,
              })
            )?.[0]
          : await activeClient.literature.importRecord({ queryOrDoi: raw, category: chosenCategory });
        if (!created) throw Object.assign(new Error("No records imported"), { code: "PDF_PARSE_FAILED" });
        if (props.client !== activeClient) return;
        const freshList = await activeClient.literature.list();
        if (props.client !== activeClient) return;
        searchQuery.set("");
        debouncedQuery.set("");
        allRecords.set(freshList);
        if (categoryFilter() !== "all" && recordCategory(created) !== categoryFilter()) {
          categoryFilter.set("all");
        }
        if (verificationFilter() !== "all" && created.verification !== verificationFilter()) {
          verificationFilter.set("all");
        }
        importOpen.set(false);
        props.onCatalogChanged?.();
        void inspectRecord(created.id);
      } catch (err) {
        if (props.client === activeClient) {
          importError.set(formatImportError(err, zh()));
        }
      } finally {
        if (props.client === activeClient) importSubmitting.set(false);
      }
    })();
  };

  const effectiveStageWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveStageWidth() >= 760;
  const tableCompact = () => effectiveStageWidth() < 1040;
  const detailPaneWidth = () =>
    isWide() ? Math.round(effectiveStageWidth() * 0.44) : effectiveStageWidth();
  // Strict 0-idle WebView redline: unmount PDF WebView & cancel in-flight loads when hidden in KeepAliveSlot
  effect(() => { if (props.active === false) closePreview(); });
  const inReaderMode = () => props.active !== false && previewOpen() && inspectedPaper() !== null;
  const hasActiveFilter = () => debouncedQuery().trim().length > 0 || categoryFilter() !== "all" || verificationFilter() !== "all";
  const activeQaHistory = (): readonly PaperQaTurn[] => {
    const paper = inspectedPaper();
    return paper ? (qaByPaper()[paper.id] ?? []) : [];
  };
  const importQuickCategories = (): string[] => [...new Set<string>([...availableCategories(), ...DEFAULT_CATEGORIES])];
  const yearSortDirection = (): YearSortDirection => (sortMode() === "year-asc" ? "asc" : "desc");

  return (
    <View testID={props.testID ?? "literature-screen"} style={pageStyle()}>
      {/* Immersive Dual-Column PDF Reader Mode */}
      <If when={inReaderMode()}>
        <LiteratureReaderView
          client={props.client}
          paper={inspectedPaper()!}
          records={visibleRecords()}
          stageWidth={effectiveStageWidth()}
          initialTab={readerInitialTab()}
          pdfPage={pdfPage()}
          onPage={(number) => handleOpenPreview(inspectedPaper()!, number, readerInitialTab())}
          previewLoading={previewLoading()}
          previewError={previewError()}
          onRetryPreview={() => {
            const current = inspectedPaper();
            if (current) {
              handleOpenPreview(
                current,
                pdfPage()?.number ?? current.lastPage ?? 1,
                readerInitialTab(),
              );
            }
          }}
          qaHistory={activeQaHistory()}
          onAppendQaTurn={handleAppendQaTurn}
          onSelectPaper={(rec) => {
            if (isLocalPdf(rec.previewKind, rec.previewPath)) {
              handleOpenPreview(rec, undefined, readerInitialTab());
            } else {
              void inspectRecord(rec.id);
            }
          }}
          onAskDroneAboutPaper={props.onAskDroneAboutPaper}
          onOpenInKnowledge={props.onOpenInKnowledge}
          onNotify={props.onNotify}
          onClose={closePreview}
          testID="literature-reader-view"
        />
      </If>

      {/* Library Stage (Bookshelf Grid or List + Detail, strictly 0 WebViews at rest) */}
      <If when={!inReaderMode()}>
        <View style={{ flex: 1, gap: PAGE.gap, minHeight: 0 }}>
          {/* Compact 2-Row Paper Light Header (Institution Login Removed) */}
          <View
            style={{
              gap: 8,
              paddingBottom: 10,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
            }}
          >
            {/* Row 1: Title + Count + Search + Bookshelf/List + Batch + Import */}
            <SectionActions wrap>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.lg,
                    fontWeight: "600",
                    color: palette().ink,
                  }}
                >
                  {lt("lit.title")}
                </Text>
                <CountBadge count={visibleRecords().length} testID="lit-visible-count" />
              </View>

              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 210 }}>
                  <Input
                    testID="lit-search-input"
                    value={searchQuery()}
                    placeholder={lt("lit.searchPlaceholder")}
                    onChange={(e) => handleSearchChange(e.value)}
                    style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
                  />
                  <If when={searchQuery().trim().length > 0}>
                    <V2Button
                      variant="ghost"
                      size="sm"
                      testID="lit-search-clear"
                      onPress={() => handleSearchChange("")}
                    >
                      {lt("lit.searchClear")}
                    </V2Button>
                  </If>
                </View>

                <Segmented<LiteratureViewMode>
                  testID="lit-view-segmented"
                  label={lt("lit.viewLabel")}
                  size="sm"
                  value={viewMode()}
                  onChange={setViewMode}
                  options={[
                    { value: "bookshelf", label: lt("lit.viewBookshelf") },
                    { value: "table", label: lt("lit.viewTable") },
                  ]}
                />

                <V2Button
                  variant={batchMode() || checkedIds().size > 0 ? "secondary" : "ghost"}
                  size="sm"
                  testID="lit-batch-toggle-btn"
                  onPress={() => {
                    const next = !batchMode();
                    batchMode.set(next);
                    if (!next) {
                      checkedIds.set(new Set());
                      batchFeedback.set(null);
                    }
                  }}
                >
                  {checkedIds().size > 0
                    ? lt("lit.batchSelectedCount", { count: checkedIds().size })
                    : lt("lit.batchToggle")}
                </V2Button>

                <V2Button
                  variant="primary"
                  size="sm"
                  buttonRef={(node) => {
                    importButton = node;
                  }}
                  testID="lit-import-open-btn"
                  onPress={() => openImportModal()}
                >
                  {lt("lit.btnImport")}
                </V2Button>
              </View>
            </SectionActions>

            {/* Row 2: Compact Category + Verification + Sort Selector */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                <FilterPillGroup
                  testID="lit-category-filters"
                  ariaLabel={lt("lit.categoryLabel")}
                  items={categoryFilterItems()}
                  onToggle={(id) => {
                    categoryFilter.set(id);
                    syncSelection(visibleRecords());
                  }}
                />
                <View style={{ width: 1, height: 16, backgroundColor: palette().border }} />
                <FilterPillGroup
                  testID="lit-verification-filters"
                  ariaLabel={lt("lit.filterLabel")}
                  items={filterItems()}
                  onToggle={(id) => {
                    verificationFilter.set(id as VerificationFilter);
                    syncSelection(visibleRecords());
                  }}
                />
              </View>

              <Select
                testID="lit-sort-select"
                label={lt("lit.sortLabel")}
                size="sm"
                triggerWidth={118}
                value={sortMode()}
                onChange={(val) => {
                  sortMode.set(val as LiteratureSortMode);
                  syncSelection(visibleRecords());
                }}
                options={[
                  { value: "year-desc", label: lt("lit.sortYearDesc") },
                  { value: "year-asc", label: lt("lit.sortYearAsc") },
                  { value: "title-asc", label: lt("lit.sortTitleAsc") },
                  { value: "imported-desc", label: lt("lit.sortImportedDesc") },
                ]}
              />
            </View>
          </View>

          {/* Batch Organize & BibTeX / RIS Export Bar */}
          <If when={batchMode() || checkedIds().size > 0}>
            <View
              testID="lit-batch-bar"
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().surface,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                  {lt("lit.batchSelectedCount", { count: checkedIds().size })}
                </Text>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-batch-select-all"
                  onPress={() => checkedIds.set(new Set(visibleRecords().map((r) => r.id)))}
                >
                  {lt("lit.batchSelectAll")}
                </V2Button>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-batch-clear"
                  onPress={() => {
                    checkedIds.set(new Set());
                    batchFeedback.set(null);
                  }}
                >
                  {lt("lit.batchClear")}
                </V2Button>
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <Input
                  testID="lit-batch-category-input"
                  value={batchCategoryDraft()}
                  placeholder={lt("lit.batchCategoryPlaceholder")}
                  onChange={(e) => batchCategoryDraft.set(e.value)}
                  style={{ ...fieldStyle({ density: "compact" }), width: 150 }}
                />
                <V2Button
                  variant="secondary"
                  size="xs"
                  testID="lit-batch-apply-cat-btn"
                  disabled={checkedIds().size === 0 || !batchCategoryDraft().trim()}
                  onPress={handleBatchCategoryApply}
                >
                  {lt("lit.batchApplyCategory")}
                </V2Button>
                <V2Button
                  variant="secondary"
                  size="xs"
                  testID="lit-batch-bibtex-btn"
                  disabled={checkedIds().size === 0}
                  onPress={handleBatchCopyBibtex}
                >
                  {lt("lit.batchCopyBibtex")}
                </V2Button>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID="lit-batch-ris-btn"
                  disabled={checkedIds().size === 0}
                  onPress={handleBatchCopyRis}
                >
                  {lt("lit.batchCopyRis")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={batchFeedback() !== null}>
            <Text
              testID="lit-batch-feedback"
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ok }}
            >
              {batchFeedback() ?? ""}
            </Text>
          </If>

          <If when={loadError() !== null}>
            <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>
              {loadError() ?? ""}
            </InlineBanner>
          </If>

          {/* Bookshelf Grid View */}
          <If when={viewMode() === "bookshelf"}>
            <LiteratureBookshelf
              records={visibleRecords()}
              selectedId={selectedId()}
              checkedIds={checkedIds()}
              stageWidth={effectiveStageWidth()}
              hasActiveFilter={hasActiveFilter()}
              searchQuery={searchQuery()}
              onSelect={(rec) => void inspectRecord(rec.id)}
              onToggleCheck={toggleCheck}
              onOpenPreview={(rec) => handleOpenPreview(rec)}
              onOpenAsk={(rec) => {
                if (isLocalPdf(rec.previewKind, rec.previewPath)) {
                  handleOpenPreview(rec, undefined, "ask");
                } else {
                  setViewMode("table");
                  void inspectRecord(rec.id);
                  inlineAskOpen.set(true);
                }
              }}
              onInspectInList={(rec) => {
                setViewMode("table");
                void inspectRecord(rec.id);
              }}
              onClearFilters={clearAllFilters}
              onOnlineImport={(q) => openImportModal(q)}
            />
          </If>

          {/* List View: Responsive Table + Paper Light Detail Pane */}
          <If when={viewMode() === "table"}>
            <View
              style={{
                flex: 1,
                flexDirection: isWide() ? "row" : "column",
                gap: 14,
                minHeight: 0,
              }}
            >
              <View style={{ flex: isWide() ? 1.24 : 1, minWidth: 0 }}>
                <LiteratureTable
                  records={visibleRecords()}
                  selectedId={selectedId()}
                  yearSort={yearSortDirection()}
                  compact={tableCompact()}
                  selectionMode={batchMode() || checkedIds().size > 0}
                  checkedIds={checkedIds()}
                  hasActiveFilter={hasActiveFilter()}
                  searchQuery={searchQuery()}
                  onSelect={(rec) => void inspectRecord(rec.id)}
                  onDoubleSelect={(rec) => handleOpenPreview(rec)}
                  onToggleCheck={toggleCheck}
                  onYearSortChange={(dir) => {
                    sortMode.set(dir === "asc" ? "year-asc" : "year-desc");
                    syncSelection(visibleRecords());
                  }}
                  onClearFilters={clearAllFilters}
                  onOnlineImport={(q) => openImportModal(q)}
                />
              </View>

              <View style={{ flex: 1, minWidth: 0 }}>
                <LiteratureDetailPane
                  paper={inspectedPaper()}
                  client={props.client}
                  loading={loadingDetail()}
                  paneWidth={detailPaneWidth()}
                  abstractMode={abstractMode()}
                  inlineAskOpen={inlineAskOpen()}
                  qaHistory={activeQaHistory()}
                  onAbstractModeChange={(mode) => abstractMode.set(mode)}
                  onOpenPreview={(paper) => handleOpenPreview(paper)}
                  onOpenInlineAsk={() => inlineAskOpen.set(true)}
                  onAppendQaTurn={handleAppendQaTurn}
                  onAskDroneAboutPaper={props.onAskDroneAboutPaper}
                  onOpenInKnowledge={props.onOpenInKnowledge}
                  onNotify={props.onNotify}
                  onPaperUpdated={handlePaperUpdated}
                  onPaperDeleted={handlePaperDeleted}
                />
              </View>
            </View>
          </If>
        </View>
      </If>

      {/* Zero-Swallow Multi-File PDF / DOI Import Modal */}
      <LiteratureImportModal
        open={importOpen()}
        paths={paths()}
        query={importQuery()}
        category={importCategory()}
        quickCategories={importQuickCategories()}
        submitting={importSubmitting()}
        error={importError()}
        errorRef={(node) => importMessage.set(node)}
        errorMessageRef={importMessage()}
        restoreFocus={() => importButton?.focus()}
        onClose={() => importOpen.set(false)}
        onChoosePaths={(folder) => void choosePaths(folder)}
        onDropFiles={(uris) => {
          const files: string[] = [];
          for (const uri of uris) {
            if (!/^file:\/\/(localhost)?\//i.test(uri)) continue;
            try {
              const decoded = decodeURIComponent(uri.replace(/^file:\/\/(localhost)?/i, ""));
              const normalized = decoded.replace(/^\/([A-Za-z]:\/)/, "$1");
              if (
                normalized.includes("\0") ||
                !/^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(normalized) ||
                /(?:^|[\\/])\.\.(?:[\\/]|$)/.test(normalized)
              ) {
                continue;
              }
              files.push(normalized);
            } catch {
              continue;
            }
          }
          selectPaths(files);
        }}
        onRemovePath={(target) => {
          const next = paths().filter((p) => p !== target);
          paths.set(next);
          if (importQuery() === target) {
            importQuery.set(next[0] ?? "");
          }
        }}
        onClearPaths={() => {
          paths.set([]);
          importQuery.set("");
          importError.set(null);
        }}
        onQueryChange={(val) => {
          importQuery.set(val);
          if (importError()) importError.set(null);
        }}
        onCategoryChange={(val) => importCategory.set(val)}
        onSubmit={handleImportSubmit}
      />
    </View>
  );
}
