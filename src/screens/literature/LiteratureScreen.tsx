import { effect, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureRecord } from "../../client";
import {
  ActionChip,
  CountBadge,
  FilterPillGroup,
  InlineBanner,
  V2Button,
  type FilterPillItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { LiteratureDetailPane, type AbstractViewMode } from "./LiteratureDetailPane";
import { LiteratureTable, type YearSortDirection } from "./LiteratureTable";
import { lt } from "./strings";

export type VerificationFilter = "all" | "verified" | "pending" | "conflict";

export interface LiteratureScreenProps {
  client: DroneClient;
  onAskDroneAboutPaper?: (paper: LiteratureRecord) => void;
  testID?: string;
}

/**
 * Drone NSH Literature wing:
 * Live search + verification pills | Compact DataTable | Bilingual abstract & zero-idle WebView.
 */
export function LiteratureScreen(props: LiteratureScreenProps) {
  const allRecords = signal<LiteratureRecord[]>([]);
  const searchQuery = signal<string>("");
  const verificationFilter = signal<VerificationFilter>("all");
  const yearSort = signal<YearSortDirection>("desc");
  const selectedId = signal<string | null>(null);
  const inspectedPaper = signal<LiteratureRecord | null>(null);
  const loadingDetail = signal<boolean>(false);
  const abstractMode = signal<AbstractViewMode>("bilingual");
  const loadError = signal<string | null>(null);

  // Zero-idle WebView state: strictly closed at rest
  const previewOpen = signal<boolean>(false);
  const previewUrl = signal<string | null>(null);
  const previewLoading = signal<boolean>(false);
  const previewError = signal<string | null>(null);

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
        loadError.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (seq === inspectSeq && props.client === activeClient) loadingDetail.set(false);
    }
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

    void activeClient.literature
      .list()
      .then((list) => {
        if (cancelled) return;
        allRecords.set(list);
        syncSelection(list);
      })
      .catch((err) => {
        if (cancelled) return;
        loadError.set(err instanceof Error ? err.message : String(err));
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
          loadError.set(err instanceof Error ? err.message : String(err));
        }
      }
    })();
  };

  const visibleRecords = (): LiteratureRecord[] => {
    const filter = verificationFilter();
    const filtered = filter === "all" ? allRecords() : allRecords().filter((r) => r.verification === filter);
    const dir = yearSort() === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => (a.year - b.year) * dir);
  };

  const filterItems = (): FilterPillItem[] => {
    const base = allRecords();
    const active = verificationFilter();
    return [
      { id: "all", label: lt("lit.filterAll"), count: base.length, active: active === "all" },
      { id: "verified", label: lt("lit.filterVerified"), count: base.filter((r) => r.verification === "verified").length, active: active === "verified" },
      { id: "pending", label: lt("lit.filterPending"), count: base.filter((r) => r.verification === "pending").length, active: active === "pending" },
      { id: "conflict", label: lt("lit.filterConflict"), count: base.filter((r) => r.verification === "conflict").length, active: active === "conflict" },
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
          previewError.set(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (seq === previewSeq && props.client === activeClient) previewLoading.set(false);
      }
    })();
  };

  const isWide = () => windowSize().width >= 860;

  return (
    <View
      testID={props.testID ?? "literature-screen"}
      style={{ flex: 1, backgroundColor: palette().canvas, padding: 16, gap: 12 }}
    >
      <View style={{ gap: 10, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
              {lt("lit.title")}
            </Text>
            <CountBadge count={visibleRecords().length} testID="lit-visible-count" />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, minWidth: 240 }}>
            <Input
              testID="lit-search-input"
              value={searchQuery()}
              placeholder={lt("lit.searchPlaceholder")}
              onChange={(e) => handleSearchChange(e.value)}
              style={{
                flex: 1,
                height: 32,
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
        </View>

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
            loading={loadingDetail()}
            abstractMode={abstractMode()}
            previewOpen={previewOpen()}
            previewUrl={previewUrl()}
            previewLoading={previewLoading()}
            previewError={previewError()}
            onAbstractModeChange={(mode) => abstractMode.set(mode)}
            onOpenPreview={handleOpenPreview}
            onClosePreview={closePreview}
            onAskDroneAboutPaper={props.onAskDroneAboutPaper}
          />
        </View>
      </View>
    </View>
  );
}
