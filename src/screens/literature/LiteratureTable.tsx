import { computed, signal, Text, View } from "nsh";
import {
  DataTable,
  type DataTableCell,
  type DataTableColumn,
  type DataTableSort,
} from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { literatureDragSourceProps } from "../../lib/literature-drag";
import { Checkbox, StatusChip, type StatusTone } from "../../primitives";
import { LiteratureEmptyState } from "./LiteratureEmptyState";
import { CARBON_DENSITY, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatPaperYear } from "./bibtex";
import { toLiteratureDragPayload } from "./drag-payload";
import { lt } from "./strings";
import { cleanLiteratureTitle } from "./text-clean";

export type YearSortDirection = "desc" | "asc";

export const LIT_TITLE_MIN_WIDTH = 180;

export interface LiteratureTableProps {
  records: readonly LiteratureRecord[];
  selectedId: string | null;
  yearSort: YearSortDirection;
  /** Compact mode for narrow/medium stage widths (merges authors+journal under title, zero clipping). */
  compact?: boolean;
  /** Available table width in px for clamping non-title columns so title never clips. */
  tableWidth?: number;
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

/**
 * Build strictly clamped DataTable columns for the literature list:
 * - Every column sets `movable: false` + explicit `minWidth` & `maxWidth`.
 * - Title always keeps `minWidth >= 180px`, and non-title `maxWidth` sum is bounded
 *   against `tableWidth - 180` so dragging any column can never push Title off-screen.
 */
export function buildLiteratureTableColumns(opts: {
  readonly compact?: boolean;
  readonly selectionMode?: boolean;
  readonly tableWidth?: number;
}): DataTableColumn[] {
  const selectWidth = opts.selectionMode ? 34 : 0;
  const checkCol: DataTableColumn[] = opts.selectionMode
    ? [{ key: "select", title: "", width: 34, minWidth: 34, maxWidth: 34, resizable: false, movable: false }]
    : [];

  const nonTitleRaw: DataTableColumn[] = opts.compact
    ? [
        { key: "year", title: lt("lit.colYear"), width: 72, minWidth: 64, maxWidth: 92, align: "end", sortable: true, resizable: true, movable: false },
        { key: "verification", title: lt("lit.colStatus"), width: 78, minWidth: 70, maxWidth: 108, sortable: true, resizable: true, movable: false },
      ]
    : [
        { key: "authors", title: lt("lit.colAuthors"), width: 110, minWidth: 80, maxWidth: 168, grow: 1, sortable: true, resizable: true, movable: false },
        { key: "journal", title: lt("lit.colJournal"), width: 112, minWidth: 80, maxWidth: 176, grow: 1, sortable: true, resizable: true, movable: false },
        { key: "year", title: lt("lit.colYear"), width: 66, minWidth: 60, maxWidth: 88, align: "end", sortable: true, resizable: true, movable: false },
        { key: "verification", title: lt("lit.colStatus"), width: 80, minWidth: 72, maxWidth: 104, sortable: true, resizable: true, movable: false },
      ];

  const minSum = nonTitleRaw.reduce((acc, c) => acc + (c.minWidth ?? 60), 0);
  const maxSum = nonTitleRaw.reduce((acc, c) => acc + (c.maxWidth ?? c.width ?? 100), 0);
  const budget =
    typeof opts.tableWidth === "number" && Number.isFinite(opts.tableWidth) && opts.tableWidth > 0
      ? Math.max(minSum, Math.floor(opts.tableWidth - LIT_TITLE_MIN_WIDTH - selectWidth))
      : maxSum;

  const nonTitle =
    maxSum > budget && maxSum > minSum
      ? nonTitleRaw.map((c) => {
          const minW = c.minWidth ?? 60;
          const maxW = c.maxWidth ?? minW;
          const ratio = (budget - minSum) / (maxSum - minSum);
          const clampedMax = Math.max(minW, Math.floor(minW + (maxW - minW) * ratio));
          return { ...c, maxWidth: clampedMax, width: Math.min(c.width ?? minW, clampedMax) };
        })
      : nonTitleRaw;

  const titleMax =
    typeof opts.tableWidth === "number" && Number.isFinite(opts.tableWidth) && opts.tableWidth > 0
      ? Math.max(LIT_TITLE_MIN_WIDTH, Math.floor(opts.tableWidth - selectWidth - minSum))
      : opts.compact
        ? 460
        : 520;

  const titleCol: DataTableColumn = {
    key: "title",
    title: lt("lit.colTitle"),
    width: Math.min(opts.compact ? 220 : 230, titleMax),
    minWidth: LIT_TITLE_MIN_WIDTH,
    maxWidth: titleMax,
    grow: opts.compact ? 3 : 2.6,
    sortable: true,
    resizable: true,
    movable: false,
  };

  return [...checkCol, titleCol, ...nonTitle];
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

  const columns = (): DataTableColumn[] =>
    buildLiteratureTableColumns({
      compact: props.compact,
      selectionMode: props.selectionMode,
      tableWidth: props.tableWidth,
    });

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
        borderRadius: RADIUS.none,
        backgroundColor: "transparent",
        overflow: "hidden",
      }}
    >
      <DataTable<LiteratureRecord>
        testID="literature-data-table"
        accessibilityLabel={lt("lit.tableLabel")}
        columns={columns()}
        data={displayedRecords()}
        rowHeight={CARBON_DENSITY.medium.row}
        headerHeight={CARBON_DENSITY.medium.header}
        stripe={false}
        resizableColumns={true}
        movableColumns={false}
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
          <LiteratureEmptyState
            testID="lit-table-empty"
            hasActiveFilter={props.hasActiveFilter}
            searchQuery={props.searchQuery}
            onClearFilters={props.onClearFilters}
            onOnlineImport={props.onOnlineImport}
          />
        }
        renderCell={(cell: DataTableCell) => {
          const rec = displayedRecords()[cell.row];
          if (!rec) {
            return <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{cell.text}</Text>;
          }

          const isSelected = rec.id === props.selectedId;
          const rowBg = isSelected ? palette().paperTint : "transparent";
          const dragProps = literatureDragSourceProps(() => toLiteratureDragPayload(rec));

          if (cell.key === "select") {
            const checked = Boolean(props.checkedIds?.has(rec.id));
            return (
              <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: rowBg }}>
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
                hoverStyle={{ backgroundColor: isSelected ? palette().paperTint : palette().surfaceHover }}
                activeStyle={{ backgroundColor: palette().surfaceSubtle }}
                focusVisibleStyle={focusRingStyle({ offset: 0 })}
                style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.sm, backgroundColor: rowBg }}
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
                hoverStyle={{ backgroundColor: isSelected ? palette().paperTint : palette().surfaceHover }}
                activeStyle={{ backgroundColor: palette().surfaceSubtle }}
                focusVisibleStyle={focusRingStyle({ offset: 0 })}
                style={{ flex: 1, justifyContent: "center", alignItems: "flex-end", paddingHorizontal: SPACE.sm, backgroundColor: rowBg }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: isSelected ? "700" : "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().ink }}>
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
                hoverStyle={{ backgroundColor: isSelected ? palette().paperTint : palette().surfaceHover }}
                activeStyle={{ backgroundColor: palette().surfaceSubtle }}
                focusVisibleStyle={focusRingStyle({ offset: 0 })}
                style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: rowBg }}
              >
                <View style={{ width: SPACE.xxs, height: "100%", backgroundColor: isSelected ? palette().accent : "transparent" }} />
                <View style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.sm, gap: SPACE.xxs, minWidth: 0 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: isSelected ? "600" : "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {cleanLiteratureTitle(rec.title)}
                  </Text>
                  <If when={Boolean(props.compact)}>
                    <Text testID={`lit-compact-sub-${rec.id}`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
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
              hoverStyle={{ backgroundColor: isSelected ? palette().paperTint : palette().surfaceHover }}
              activeStyle={{ backgroundColor: palette().surfaceSubtle }}
              focusVisibleStyle={focusRingStyle({ offset: 0 })}
              style={{ flex: 1, justifyContent: "center", paddingHorizontal: SPACE.sm, backgroundColor: rowBg }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: cell.key === "doi" ? palette().inkSubtle : palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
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
