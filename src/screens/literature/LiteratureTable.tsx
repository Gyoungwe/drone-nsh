import { computed, signal, Text, View } from "nsh";
import {
  DataTable,
  type DataTableCell,
  type DataTableColumn,
  type DataTableSort,
} from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { literatureDragSourceProps } from "../../lib/literature-drag";
import { Checkbox, EmptyState, StatusChip, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatPaperYear } from "./bibtex";
import { toLiteratureDragPayload } from "./drag-payload";
import { lt } from "./strings";
import { cleanLiteratureTitle } from "./text-clean";

export type YearSortDirection = "desc" | "asc";

export interface LiteratureTableProps {
  records: readonly LiteratureRecord[];
  selectedId: string | null;
  yearSort: YearSortDirection;
  /** Compact mode for narrow/medium stage widths (merges authors+journal under title, zero clipping). */
  compact?: boolean;
  /** Show checkboxes for batch operations. */
  selectionMode?: boolean;
  checkedIds?: ReadonlySet<string>;
  hasActiveFilter?: boolean;
  searchQuery?: string;
  onSelect: (record: LiteratureRecord) => void;
  onDoubleSelect?: (record: LiteratureRecord) => void;
  onToggleCheck?: (id: string) => void;
  onYearSortChange: (direction: YearSortDirection) => void;
  onClearFilters?: () => void;
  onOnlineImport?: (query: string) => void;
  testID?: string;
}

export function verificationTone(status: LiteratureRecord["verification"]): StatusTone {
  if (status === "verified") return "ok";
  if (status === "conflict") return "err";
  return "warn";
}

export function verificationLabel(status: LiteratureRecord["verification"]): string {
  if (status === "verified") return lt("lit.filterVerified");
  if (status === "conflict") return lt("lit.filterConflict");
  return lt("lit.filterPending");
}

const VERIFICATION_ORDER: Record<LiteratureRecord["verification"], number> = {
  verified: 0,
  pending: 1,
  conflict: 2,
};

/** Multi-column deterministic sorter for 513+ literature records. */
export function sortLiteratureRecords(
  records: readonly LiteratureRecord[],
  sort: DataTableSort | null,
): LiteratureRecord[] {
  if (!sort) return [...records];
  const sign = sort.direction === "ascending" ? 1 : -1;
  return [...records].sort((a, b) => {
    switch (sort.key) {
      case "year": {
        const ay = a.year > 0 ? a.year : -1;
        const by = b.year > 0 ? b.year : -1;
        return (ay - by) * sign;
      }
      case "authors":
        return (a.authors ?? "").localeCompare(b.authors ?? "") * sign;
      case "journal":
        return (a.journal ?? "").localeCompare(b.journal ?? "") * sign;
      case "verification":
        return ((VERIFICATION_ORDER[a.verification] ?? 9) - (VERIFICATION_ORDER[b.verification] ?? 9)) * sign;
      case "title":
      default:
        return (a.title ?? "").localeCompare(b.title ?? "") * sign;
    }
  });
}

/**
 * Responsive academic literature table built on NSH native `<DataTable>`.
 * - Wide desktop: Title + Authors + Journal + Year + Verification (+ optional checkbox).
 * - Narrow/medium stage (e.g. 1080×760): Merges Authors & Journal under Title so Year & Verification never clip.
 * - High-contrast warm selected row with left ink indicator bar + double-click to open reader.
 */
export function LiteratureTable(props: LiteratureTableProps) {
  let lastClickId: string | null = null;
  let lastClickAt = 0;
  const activeSort = signal<DataTableSort | null>(null);

  const effectiveSort = (): DataTableSort =>
    activeSort() ?? {
      key: "year",
      direction: props.yearSort === "asc" ? "ascending" : "descending",
    };

  const displayedRecords = computed(() => {
    const s = activeSort();
    return s && s.key !== "year" ? sortLiteratureRecords(props.records, s) : [...props.records];
  });

  const columns = (): DataTableColumn[] => {
    const checkCol: DataTableColumn[] = props.selectionMode
      ? [{ key: "select", title: "", width: 34, minWidth: 34, resizable: false }]
      : [];

    if (props.compact) {
      return [
        ...checkCol,
        { key: "title", title: lt("lit.colTitle"), width: 220, minWidth: 150, grow: 3, sortable: true, resizable: true },
        { key: "year", title: lt("lit.colYear"), width: 74, minWidth: 70, align: "end", sortable: true, resizable: true },
        { key: "verification", title: lt("lit.colStatus"), width: 78, minWidth: 74, sortable: true, resizable: true },
      ];
    }

    return [
      ...checkCol,
      { key: "title", title: lt("lit.colTitle"), width: 210, minWidth: 150, grow: 2.4, sortable: true, resizable: true },
      { key: "authors", title: lt("lit.colAuthors"), width: 110, minWidth: 80, grow: 1, sortable: true, resizable: true },
      { key: "journal", title: lt("lit.colJournal"), width: 112, minWidth: 80, grow: 1, sortable: true, resizable: true },
      { key: "year", title: lt("lit.colYear"), width: 66, minWidth: 62, align: "end", sortable: true, resizable: true },
      { key: "verification", title: lt("lit.colStatus"), width: 80, minWidth: 74, sortable: true, resizable: true },
    ];
  };

  const selectedRowIndex = (): number | null => {
    if (!props.selectedId) return null;
    const idx = displayedRecords().findIndex((r) => r.id === props.selectedId);
    return idx >= 0 ? idx : null;
  };

  const handleRowPress = (rec: LiteratureRecord) => {
    const now = Date.now();
    if (lastClickId === rec.id && now - lastClickAt < 380) {
      lastClickId = null;
      lastClickAt = 0;
      props.onDoubleSelect?.(rec);
      return;
    }
    lastClickId = rec.id;
    lastClickAt = now;
    props.onSelect(rec);
  };

  return (
    <View
      testID={props.testID ?? "literature-table-container"}
      style={{
        flex: 1,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      <DataTable<LiteratureRecord>
        testID="literature-data-table"
        accessibilityLabel={lt("lit.tableLabel")}
        columns={columns()}
        data={displayedRecords()}
        rowHeight={props.compact ? 54 : 46}
        headerHeight={34}
        stripe={false}
        resizableColumns={true}
        rowSelectable={true}
        columnSelectable={false}
        classes={{ headerCell: "px-2" }}
        sort={effectiveSort()}
        selection={
          selectedRowIndex() !== null ? { row: selectedRowIndex() } : null
        }
        onSortChange={(e) => {
          if (!e.sort) {
            activeSort.set(null);
            props.onYearSortChange("desc");
          } else if (e.sort.key === "year") {
            activeSort.set(null);
            props.onYearSortChange(e.sort.direction === "ascending" ? "asc" : "desc");
          } else {
            activeSort.set(e.sort);
          }
        }}
        onRowPress={(e) => {
          const rec = displayedRecords()[e.row];
          if (rec) handleRowPress(rec);
        }}
        onSelectionChange={(e) => {
          if (e.selection?.row !== null && e.selection?.row !== undefined) {
            const rec = displayedRecords()[e.selection.row];
            if (rec && rec.id !== props.selectedId) props.onSelect(rec);
          }
        }}
        empty={
          <EmptyState
            testID="lit-table-empty"
            title={lt("lit.emptyTable")}
            hint={props.hasActiveFilter ? lt("lit.emptySearchHint") : undefined}
            action={
              props.hasActiveFilter ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, paddingTop: 6 }}>
                  <If when={Boolean(props.onClearFilters)}>
                    <V2Button
                      variant="secondary"
                      size="sm"
                      testID="lit-empty-clear-btn"
                      onPress={props.onClearFilters}
                    >
                      {lt("lit.emptyClearFilters")}
                    </V2Button>
                  </If>
                  <If when={Boolean(props.searchQuery?.trim()) && Boolean(props.onOnlineImport)}>
                    <V2Button
                      variant="primary"
                      size="sm"
                      testID="lit-empty-online-import-btn"
                      onPress={() => props.onOnlineImport?.(props.searchQuery!.trim())}
                    >
                      {lt("lit.emptyOnlineImport")}
                    </V2Button>
                  </If>
                </View>
              ) : undefined
            }
          />
        }
        renderCell={(cell: DataTableCell) => {
          const rec = displayedRecords()[cell.row];
          if (!rec) {
            return <Text style={{ fontSize: 12, color: palette().inkMuted }}>{cell.text}</Text>;
          }

          const isSelected = rec.id === props.selectedId;
          const rowBg = isSelected ? palette().surfaceHover : palette().surface;
          const dragProps = literatureDragSourceProps(() => toLiteratureDragPayload(rec));

          if (cell.key === "select") {
            const checked = Boolean(props.checkedIds?.has(rec.id));
            return (
              <View
                style={{
                  flex: 1,
                  justifyContent: "center",
                  alignItems: "center",
                  backgroundColor: rowBg,
                }}
              >
                <Checkbox
                  testID={`lit-check-${rec.id}`}
                  size="sm"
                  checked={checked}
                  accessibilityLabel={cleanLiteratureTitle(rec.title)}
                  onCheckedChange={() => props.onToggleCheck?.(rec.id)}
                />
              </View>
            );
          }

          if (cell.key === "verification") {
            return (
              <View
                testID={`lit-status-${rec.id}`}
                {...dragProps}
                style={{
                  flex: 1,
                  justifyContent: "center",
                  paddingHorizontal: 6,
                  backgroundColor: rowBg,
                }}
              >
                <StatusChip tone={verificationTone(rec.verification)}>
                  {verificationLabel(rec.verification)}
                </StatusChip>
              </View>
            );
          }

          if (cell.key === "year") {
            return (
              <View
                testID={`lit-year-${rec.id}`}
                {...dragProps}
                style={{
                  flex: 1,
                  justifyContent: "center",
                  alignItems: "flex-end",
                  paddingHorizontal: 6,
                  backgroundColor: rowBg,
                }}
              >
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontWeight: isSelected ? "700" : "600",
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().ink,
                  }}
                >
                  {formatPaperYear(rec.year)}
                </Text>
              </View>
            );
          }

          if (cell.key === "title") {
            return (
              <View
                testID={`lit-row-${rec.id}`}
                {...dragProps}
                style={{
                  flex: 1,
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: rowBg,
                }}
              >
                {/* Left high-contrast indicator bar on selected row */}
                <View
                  style={{
                    width: 3,
                    height: "100%",
                    backgroundColor: isSelected ? palette().ink : "transparent",
                  }}
                />
                <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: 8, gap: 2, minWidth: 0 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected ? "600" : "500",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {cleanLiteratureTitle(rec.title)}
                  </Text>
                  <If when={Boolean(props.compact)}>
                    <Text
                      testID={`lit-compact-sub-${rec.id}`}
                      style={{
                        fontSize: 11,
                        color: palette().inkMuted,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {`${rec.authors} · ${rec.journal}`}
                    </Text>
                  </If>
                </View>
              </View>
            );
          }

          return (
            <View
              {...dragProps}
              style={{
                flex: 1,
                justifyContent: "center",
                paddingHorizontal: 8,
                backgroundColor: rowBg,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: cell.key === "doi" ? palette().inkSubtle : palette().inkMuted,
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {cell.text}
              </Text>
            </View>
          );
        }}
        style={{ flex: 1, minHeight: 200 }}
      />
    </View>
  );
}
