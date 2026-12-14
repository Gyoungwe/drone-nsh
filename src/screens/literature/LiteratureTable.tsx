import { EmptyState } from "../../primitives/Frames";
import { Text, View } from "nsh";
import {
  Button,
  DataTable,
  type DataTableCell,
  type DataTableColumn,
  type DataTableSort,
} from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { StatusChip, V2Button, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatPaperYear } from "./bibtex";
import { lt } from "./strings";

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

/**
 * Responsive academic literature table built on NSH native `<DataTable>`.
 * - Wide desktop: Title + Authors + Journal + Year + Verification (+ optional checkbox).
 * - Narrow/medium stage (e.g. 1080×760): Merges Authors & Journal under Title so Year & Verification never clip.
 * - High-contrast warm selected row with left ink indicator bar + double-click to open reader.
 */
export function LiteratureTable(props: LiteratureTableProps) {
  let lastClickId: string | null = null;
  let lastClickAt = 0;

  const columns = (): DataTableColumn[] => {
    const checkCol: DataTableColumn[] = props.selectionMode
      ? [{ key: "select", title: "", width: 34, minWidth: 34 }]
      : [];

    if (props.compact) {
      return [
        ...checkCol,
        {
          key: "title",
          title: lt("lit.colTitle"),
          width: 220,
          minWidth: 150,
          grow: 3,
        },
        {
          key: "year",
          title: lt("lit.colYear"),
          width: 74,
          minWidth: 70,
          align: "end",
          sortable: true,
        },
        {
          key: "verification",
          title: lt("lit.colStatus"),
          width: 78,
          minWidth: 74,
        },
      ];
    }

    return [
      ...checkCol,
      {
        key: "title",
        title: lt("lit.colTitle"),
        width: 210,
        minWidth: 150,
        grow: 2.4,
      },
      {
        key: "authors",
        title: lt("lit.colAuthors"),
        width: 110,
        minWidth: 80,
        grow: 1,
      },
      {
        key: "journal",
        title: lt("lit.colJournal"),
        width: 112,
        minWidth: 80,
        grow: 1,
      },
      {
        key: "year",
        title: lt("lit.colYear"),
        width: 66,
        minWidth: 62,
        align: "end",
        sortable: true,
      },
      {
        key: "verification",
        title: lt("lit.colStatus"),
        width: 80,
        minWidth: 74,
      },
    ];
  };

  const selectedRowIndex = (): number | null => {
    if (!props.selectedId) return null;
    const idx = props.records.findIndex((r) => r.id === props.selectedId);
    return idx >= 0 ? idx : null;
  };

  const sortSpec = (): DataTableSort => ({
    key: "year",
    direction: props.yearSort === "asc" ? "ascending" : "descending",
  });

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
        data={[...props.records]}
        rowHeight={props.compact ? 54 : 46}
        headerHeight={34}
        stripe={false}
        rowSelectable={true}
        columnSelectable={false}
        classes={{ headerCell: "px-2" }}
        sort={sortSpec()}
        selection={
          selectedRowIndex() !== null ? { row: selectedRowIndex() } : null
        }
        onSortChange={(e) => {
          if (!e.sort || e.sort.key !== "year") {
            props.onYearSortChange("desc");
          } else {
            props.onYearSortChange(e.sort.direction === "ascending" ? "asc" : "desc");
          }
        }}
        onRowPress={(e) => {
          const rec = props.records[e.row];
          if (rec) handleRowPress(rec);
        }}
        onSelectionChange={(e) => {
          if (e.selection?.row !== null && e.selection?.row !== undefined) {
            const rec = props.records[e.selection.row];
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
          const rec = props.records[cell.row];
          if (!rec) {
            return <Text style={{ fontSize: 12, color: palette().inkMuted }}>{cell.text}</Text>;
          }

          const isSelected = rec.id === props.selectedId;
          const rowBg = isSelected ? palette().surfaceHover : palette().surface;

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
                <Button
                  testID={`lit-check-${rec.id}`}
                  accessibilityLabel={rec.title}
                  onPress={() => props.onToggleCheck?.(rec.id)}
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: RADIUS.tag,
                    borderWidth: 1,
                    borderColor: checked ? palette().ink : palette().borderStrong,
                    backgroundColor: checked ? palette().ink : palette().surface,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 10,
                      fontWeight: "700",
                      color: checked ? palette().primaryForeground : "transparent",
                    }}
                  >
                    ✓
                  </Text>
                </Button>
              </View>
            );
          }

          if (cell.key === "verification") {
            return (
              <View
                testID={`lit-status-${rec.id}`}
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
                    {rec.title}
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
