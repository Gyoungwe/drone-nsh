import { SystemOs } from "drone-host-nshm";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { effect, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import type { DroneClient, InstitutionLoginStatus, LiteratureRecord } from "../../client";
import {
  ActionChip,
  CountBadge,
  EditorialModal,
  FilterPillGroup,
  InlineBanner,
  StatusChip,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { LiteratureDetailPane, type AbstractViewMode } from "./LiteratureDetailPane";
import { LiteratureReaderView, type PaperQaTurn } from "./LiteratureReaderView";
import { LiteratureTable, type YearSortDirection } from "./LiteratureTable";
import { lt } from "./strings";

export type VerificationFilter = "all" | "verified" | "pending" | "conflict";

export interface LiteratureScreenProps {
  client: DroneClient;
  onAskDroneAboutPaper?: (paper: LiteratureRecord) => void;
  testID?: string;
}

const DEFAULT_CATEGORIES = [
  "单细胞与空间转录组",
  "宏病毒组与微生物组",
  "方法学与基准评测",
] as const;

/**
 * Drone NSH Literature wing:
 * Category & verification filters + DOI/PDF import + Institution cookie capsule +
 * 5-column table + bilingual detail pane + immersive dual-column PDF reader (strict zero-idle WebView).
 */
export function LiteratureScreen(props: LiteratureScreenProps) {
  const allRecords = signal<LiteratureRecord[]>([]);
  const searchQuery = signal<string>("");
  const categoryFilter = signal<string>("all");
  const verificationFilter = signal<VerificationFilter>("all");
  const yearSort = signal<YearSortDirection>("desc");
  const selectedId = signal<string | null>(null);
  const inspectedPaper = signal<LiteratureRecord | null>(null);
  const loadingDetail = signal<boolean>(false);
  const abstractMode = signal<AbstractViewMode>("bilingual");
  const loadError = signal<string | null>(null);

  // Zero-idle WebView state: strictly closed at rest, unmounted immediately on close/switch/unmount
  const previewOpen = signal<boolean>(false);
  const previewUrl = signal<string | null>(null);
  const previewLoading = signal<boolean>(false);
  const previewError = signal<string | null>(null);

  // In-page Ask Dragonfly state (per-paper isolated history, never leaks across papers/projects)
  const inlineAskOpen = signal<boolean>(false);
  const qaByPaper = signal<Record<string, readonly PaperQaTurn[]>>({});

  // Import DOI / Local PDF modal state
  const importOpen = signal<boolean>(false);
  const zh = () => language() === "zh";
  const paths = signal<string[]>([]);
  function selectPaths(next: string[]) {
    if (!next.length) return;
    paths.set([...new Set(next)]);
    importQuery.set(next[0]!);
    importError.set(null);
  }
  function choosePaths(folder: boolean) {
    try {
      selectPaths(JSON.parse(SystemOs.chooseLiteraturePaths(folder)));
    } catch {
      importError.set(zh() ? "无法打开选择窗口，请拖入文件或输入路径。" : "Drop files here or enter a path.");
    }
  }
  const importQuery = signal<string>("");
  const importCategory = signal<string>("");
  const importSubmitting = signal<boolean>(false);
  const importError = signal<string | null>(null);

  // Institution Cookie Login capsule & modal state
  const institutionStatus = signal<InstitutionLoginStatus>({ loggedIn: false });
  const institutionModalOpen = signal<boolean>(false);
  const institutionDraft = signal<string>("");
  const institutionBusy = signal<boolean>(false);
  const institutionError = signal<string | null>(null);

  let inspectSeq = 0;
  let searchSeq = 0;
  let previewSeq = 0;

  const closePreview = () => {
    previewSeq++;
    previewOpen.set(false);
    previewUrl.set(null);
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
        loadError.set(actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."));
      }
    } finally {
      if (seq === inspectSeq && props.client === activeClient) loadingDetail.set(false);
    }
  };

  const recordCategory = (rec: LiteratureRecord): string =>
    rec.category?.trim() || lt("lit.categoryUncategorized");

  const categoryScopedRecords = (): LiteratureRecord[] => {
    const cat = categoryFilter();
    if (cat === "all") return allRecords();
    return allRecords().filter((r) => recordCategory(r) === cat);
  };

  const visibleRecords = (): LiteratureRecord[] => {
    const filter = verificationFilter();
    const scoped = categoryScopedRecords();
    const filtered = filter === "all" ? scoped : scoped.filter((r) => r.verification === filter);
    const dir = yearSort() === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => (a.year - b.year) * dir);
  };

  const syncSelection = (list: LiteratureRecord[]) => {
    const currentId = selectedId();
    if (currentId && list.some((r) => r.id === currentId)) return;
    if (list.length > 0) {
      void inspectRecord(list[0].id);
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
    categoryFilter.set("all");
    verificationFilter.set("all");

    void activeClient.literature
      .list()
      .then((list) => {
        if (cancelled) return;
        allRecords.set(list);
        syncSelection(list);
      })
      .catch((err) => {
        if (cancelled) return;
        loadError.set(actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."));
      });

    void activeClient.literature
      .institutionStatus()
      .then((status) => {
        if (cancelled) return;
        institutionStatus.set(status);
        institutionDraft.set(status.institution ?? "");
      })
      .catch(() => {
        if (cancelled) return;
        institutionStatus.set({ loggedIn: false });
      });

    return () => {
      cancelled = true;
      closePreview();
    };
  });

  const handleSearchChange = (query: string) => {
    searchQuery.set(query);
    const seq = ++searchSeq;
    const activeClient = props.client;
    void (async () => {
      try {
        const trimmed = query.trim();
        const hits = trimmed
          ? await activeClient.literature.search(trimmed)
          : await activeClient.literature.list();
        if (seq !== searchSeq || props.client !== activeClient) return;
        allRecords.set(hits);
        syncSelection(visibleRecords());
      } catch (err) {
        if (seq === searchSeq && props.client === activeClient) {
          loadError.set(actionError(err, "暂时无法读取文献，请重试。", "Could not load the literature. Try again."));
        }
      }
    })();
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
    const base = allRecords();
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

  const handleOpenPreview = (paper: LiteratureRecord) => {
    const seq = ++previewSeq;
    const activeClient = props.client;
    previewOpen.set(true);
    previewUrl.set(null);
    previewLoading.set(true);
    previewError.set(null);
    void (async () => {
      try {
        const url = await activeClient.literature.previewUrl(paper.id);
        if (seq === previewSeq && props.client === activeClient) previewUrl.set(url);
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
    const list = prev[paperId] ?? [];
    qaByPaper.set({
      ...prev,
      [paperId]: [...list, turn],
    });
  };

  const openImportModal = () => {
    paths.set([]);
    importQuery.set("");
    importCategory.set(categoryFilter() !== "all" ? categoryFilter() : "");
    importError.set(null);
    importOpen.set(true);
  };

  const handleImportSubmit = () => {
    const raw = importQuery().trim();
    if (!raw) {
      importError.set(lt("lit.importEmptyError"));
      return;
    }
    // Never pass a private filesystem path to the online title/DOI search.
    const local = paths().length > 0 || /^(?:\/|~\/|\.{1,2}\/|file:|[a-z]:[\\/])|\.pdf$/i.test(raw);
    const chosenCategory = importCategory().trim() || undefined;
    const activeClient = props.client;
    importSubmitting.set(true);
    importError.set(null);

    void (async () => {
      try {
        const created = local
          ? (await activeClient.literature.importPaths?.({
              paths: paths().length ? paths() : [raw], category: chosenCategory,
            }))?.[0]
          : await activeClient.literature.importRecord({ queryOrDoi: raw, category: chosenCategory });
        if (!created) throw new Error("No records imported");
        if (props.client !== activeClient) return;
        const freshList = await activeClient.literature.list();
        if (props.client !== activeClient) return;
        searchQuery.set("");
        allRecords.set(freshList);
        // Ensure newly imported record is visible under active filters
        if (categoryFilter() !== "all" && recordCategory(created) !== categoryFilter()) {
          categoryFilter.set("all");
        }
        if (verificationFilter() !== "all" && created.verification !== verificationFilter()) {
          verificationFilter.set("all");
        }
        importOpen.set(false);
        void inspectRecord(created.id);
      } catch (err) {
        if (props.client === activeClient) {
          if (local) {
            importError.set(zh() ? "未导入文件，请检查路径和后台的本地 PDF 导入支持。" : "Check paths and local PDF import support.");
            return;
          }
          importError.set(actionError(err, "导入失败，请核对标题或 DOI。", "Check the title or DOI and try importing again."));
        }
      } finally {
        if (props.client === activeClient) importSubmitting.set(false);
      }
    })();
  };

  const openInstitutionModal = () => {
    institutionError.set(null);
    institutionDraft.set(institutionStatus().institution ?? "");
    institutionModalOpen.set(true);
  };

  const handleInstitutionAction = (institutionArg?: string) => {
    const activeClient = props.client;
    institutionBusy.set(true);
    institutionError.set(null);
    void (async () => {
      try {
        const next = await activeClient.literature.toggleInstitutionLogin(institutionArg);
        if (props.client !== activeClient) return;
        institutionStatus.set(next);
        institutionDraft.set(next.institution ?? "");
        institutionModalOpen.set(false);
      } catch (err) {
        if (props.client === activeClient) {
          institutionError.set(actionError(err, "请检查机构登录状态后重试。", "Check your institutional sign-in and try again."));
        }
      } finally {
        if (props.client === activeClient) institutionBusy.set(false);
      }
    })();
  };

  const isWide = () => windowSize().width >= 860;
  const inReaderMode = () => previewOpen() && inspectedPaper() !== null;
  const activeQaHistory = (): readonly PaperQaTurn[] => {
    const paper = inspectedPaper();
    if (!paper) return [];
    return qaByPaper()[paper.id] ?? [];
  };

  const importQuickCategories = (): string[] => {
    const existing = availableCategories();
    const merged = new Set<string>([...existing, ...DEFAULT_CATEGORIES]);
    return [...merged];
  };

  return (
    <View
      testID={props.testID ?? "literature-screen"}
      style={{ flex: 1, backgroundColor: palette().canvas, padding: 16, gap: 12, minHeight: 0 }}
    >
      {/* Immersive Dual-Column PDF Reader Mode */}
      <If when={inReaderMode()}>
        <LiteratureReaderView
          client={props.client}
          paper={inspectedPaper()!}
          records={visibleRecords()}
          previewUrl={previewUrl()}
          previewLoading={previewLoading()}
          previewError={previewError()}
          qaHistory={activeQaHistory()}
          onAppendQaTurn={handleAppendQaTurn}
          onSelectPaper={(rec) => void inspectRecord(rec.id)}
          onClose={closePreview}
          testID="literature-reader-view"
        />
      </If>

      {/* Library List + Detail Stage (strictly 0 WebView instances at rest) */}
      <If when={!inReaderMode()}>
        <View style={{ flex: 1, gap: 10, minHeight: 0 }}>
          {/* Top Header & Filters */}
          <View style={{ gap: 8, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
                  {lt("lit.title")}
                </Text>
                <CountBadge count={visibleRecords().length} testID="lit-visible-count" />
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 220 }}>
                  <Input
                    testID="lit-search-input"
                    value={searchQuery()}
                    placeholder={lt("lit.searchPlaceholder")}
                    onChange={(e) => handleSearchChange(e.value)}
                    style={{
                      flex: 1,
                      height: 30,
                      paddingHorizontal: 10,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().surface,
                      color: palette().ink,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                    }}
                  />
                  <If when={searchQuery().trim().length > 0}>
                    <V2Button variant="ghost" size="xs" testID="lit-search-clear" onPress={() => handleSearchChange("")}>
                      {lt("lit.searchClear")}
                    </V2Button>
                  </If>
                </View>

                <V2Button
                  variant="primary"
                  size="xs"
                  testID="lit-import-open-btn"
                  onPress={openImportModal}
                >
                  {lt("lit.btnImport")}
                </V2Button>

                {/* Lightweight Top-Right Institution Login Status Capsule */}
                <Button
                  testID="lit-institution-capsule"
                  onPress={openInstitutionModal}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    height: 30,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.pill,
                    borderWidth: 1,
                    borderColor: institutionStatus().loggedIn ? palette().borderStrong : palette().border,
                    backgroundColor: palette().surface,
                    maxWidth: 240,
                  }}
                >
                  <View
                    testID="lit-institution-dot"
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: RADIUS.pill,
                      backgroundColor: institutionStatus().loggedIn ? palette().ok : palette().idle,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: "500",
                      color: institutionStatus().loggedIn ? palette().ink : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {institutionStatus().loggedIn
                      ? lt("lit.instConnected", {
                          institution: institutionStatus().institution ?? "Institution",
                        })
                      : lt("lit.instLogin")}
                  </Text>
                </Button>
              </View>
            </View>

            {/* Row 2: Dynamic Literature Category Bar */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <FilterPillGroup
                testID="lit-category-filters"
                mode="single"
                ariaLabel={lt("lit.categoryLabel")}
                items={categoryFilterItems()}
                onToggle={(id) => {
                  categoryFilter.set(id);
                  syncSelection(visibleRecords());
                }}
              />
            </View>

            {/* Row 3: Verification Filter + Year Sort */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <FilterPillGroup
                testID="lit-verification-filters"
                mode="single"
                ariaLabel={lt("lit.filterLabel")}
                items={filterItems()}
                onToggle={(id) => {
                  verificationFilter.set(id as VerificationFilter);
                  syncSelection(visibleRecords());
                }}
              />
              <ActionChip
                testID="lit-year-sort-chip"
                label={yearSort() === "desc" ? lt("lit.sortYearDesc") : lt("lit.sortYearAsc")}
                onPress={() => yearSort.set(yearSort() === "desc" ? "asc" : "desc")}
              />
            </View>
          </View>

          <If when={loadError() !== null}>
            <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>
              {loadError() ?? ""}
            </InlineBanner>
          </If>

          {/* 5-Column Literature Table + Clean Detail Pane */}
          <View style={{ flex: 1, flexDirection: isWide() ? "row" : "column", gap: 14, minHeight: 0 }}>
            <View style={{ flex: isWide() ? 1.28 : 1, minWidth: 0 }}>
              <LiteratureTable
                records={visibleRecords()}
                selectedId={selectedId()}
                yearSort={yearSort()}
                onSelect={(rec) => void inspectRecord(rec.id)}
                onYearSortChange={(dir) => yearSort.set(dir)}
              />
            </View>

            <View style={{ flex: 1, minWidth: 0 }}>
              <LiteratureDetailPane
                paper={inspectedPaper()}
                client={props.client}
                loading={loadingDetail()}
                abstractMode={abstractMode()}
                inlineAskOpen={inlineAskOpen()}
                qaHistory={activeQaHistory()}
                onAbstractModeChange={(mode) => abstractMode.set(mode)}
                onOpenPreview={handleOpenPreview}
                onOpenInlineAsk={() => inlineAskOpen.set(true)}
                onAppendQaTurn={handleAppendQaTurn}
                onAskDroneAboutPaper={props.onAskDroneAboutPaper}
              />
            </View>
          </View>
        </View>
      </If>

      {/* Import Literature Modal (DOI / Title / Local PDF, zero Zotero) */}
      <EditorialModal
        open={importOpen()}
        title={lt("lit.importModalTitle")}
        subtitle={lt("lit.importModalSubtitle")}
        size="md"
        testID="lit-import-modal"
        onClose={() => importOpen.set(false)}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              variant="ghost"
              size="sm"
              testID="lit-import-cancel-btn"
              onPress={() => importOpen.set(false)}
            >
              {lt("lit.importCancel")}
            </V2Button>
            <V2Button
              variant="primary"
              size="sm"
              testID="lit-import-submit-btn"
              disabled={importSubmitting()}
              onPress={handleImportSubmit}
            >
              {importSubmitting() ? lt("lit.importSubmitting") : lt("lit.importSubmit")}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }} onFileDrop={(event) => {
          const files: string[] = [];
          for (const uri of event.uris) {
            if (!/^file:\/\/(localhost)?\//i.test(uri)) continue;
            try { files.push(decodeURIComponent(uri.replace(/^file:\/\/(localhost)?/i, ""))); } catch { continue; }
          }
          selectPaths(files);
        }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderRadius: 8, backgroundColor: palette().canvas }}>
            <V2Button size="sm" variant="secondary" testID="lit-pick-pdf" onPress={() => choosePaths(false)}>{zh() ? "选择 PDF" : "Select PDFs"}</V2Button>
            <V2Button size="sm" variant="secondary" testID="lit-pick-folder" onPress={() => choosePaths(true)}>{zh() ? "选择文件夹" : "Select folder"}</V2Button>
            <Text style={{fontSize: 12, color: palette().inkMuted}}>{paths().length ? String(paths().length) + (zh() ? " 项已选择" : " selected") : zh() ? "或拖放到这里" : "or drop here"}</Text>
          </View>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {zh() ? "路径、标题或 DOI" : "Path, title or DOI"}
            </Text>
            <Input
              testID="lit-import-query-input"
              value={importQuery()}
              placeholder={lt("lit.importQueryPlaceholder")}
              onChange={(e) => {
                paths.set([]);
                importQuery.set(e.value);
                if (importError()) importError.set(null);
              }}
              onSubmit={handleImportSubmit}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
              }}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {lt("lit.importCategoryLabel")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Each of={importQuickCategories()} key={(cat) => cat}>
                {(cat) => (
                  <ActionChip
                    testID={`lit-import-cat-${cat()}`}
                    label={cat()}
                    onPress={() => importCategory.set(cat())}
                  />
                )}
              </Each>
            </View>
            <Input
              testID="lit-import-category-input"
              value={importCategory()}
              placeholder={lt("lit.importCategoryPlaceholder")}
              onChange={(e) => importCategory.set(e.value)}
              style={{
                height: 32,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
              }}
            />
          </View>

          <If when={importError() !== null}>
            <InlineBanner tone="err" title={lt("lit.importModalTitle")} testID="lit-import-error">
              {importError() ?? ""}
            </InlineBanner>
          </If>
        </View>
      </EditorialModal>

      {/* Institution Login Lightweight Modal */}
      <EditorialModal
        open={institutionModalOpen()}
        title={lt("lit.instModalTitle")}
        subtitle={
          institutionStatus().loggedIn
            ? lt("lit.instModalSubtitleConnected")
            : lt("lit.instModalSubtitleDisconnected")
        }
        size="sm"
        testID="lit-institution-modal"
        onClose={() => institutionModalOpen.set(false)}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <If when={institutionStatus().loggedIn}>
              <V2Button
                variant="secondary"
                size="sm"
                testID="lit-institution-switch-btn"
                disabled={institutionBusy() || institutionDraft().trim().length === 0}
                onPress={() => handleInstitutionAction(institutionDraft().trim())}
              >
                {lt("lit.instBtnSwitch")}
              </V2Button>
            </If>
            <V2Button
              variant={institutionStatus().loggedIn ? "destructive" : "primary"}
              size="sm"
              testID="lit-institution-toggle-btn"
              disabled={institutionBusy()}
              onPress={() => {
                if (institutionStatus().loggedIn) {
                  handleInstitutionAction(undefined);
                } else {
                  const trimmed = institutionDraft().trim();
                  handleInstitutionAction(trimmed || undefined);
                }
              }}
            >
              {institutionStatus().loggedIn ? lt("lit.instBtnDisconnect") : lt("lit.instBtnConnect")}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <StatusChip
            tone={institutionStatus().loggedIn ? "ok" : "idle"}
            testID="lit-institution-modal-status"
          >
            {institutionStatus().loggedIn
              ? lt("lit.instConnected", {
                  institution: institutionStatus().institution ?? "Institution",
                })
              : lt("lit.instLogin")}
          </StatusChip>

          <If when={Boolean(institutionStatus().accountHint)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {`${lt("lit.instAccountLabel")}：${institutionStatus().accountHint ?? ""}`}
            </Text>
          </If>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {lt("lit.instNameLabel")}
            </Text>
            <Input
              testID="lit-institution-input"
              value={institutionDraft()}
              placeholder={lt("lit.instNamePlaceholder")}
              onChange={(e) => institutionDraft.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                color: palette().ink,
                fontSize: TYPOGRAPHY.fontSize.sm,
              }}
            />
          </View>

          <If when={institutionError() !== null}>
            <InlineBanner tone="err" title={lt("lit.instModalTitle")}>
              {institutionError() ?? ""}
            </InlineBanner>
          </If>
        </View>
      </EditorialModal>
    </View>
  );
}
