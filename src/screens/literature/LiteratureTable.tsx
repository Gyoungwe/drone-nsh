import { Text, View } from "nsh";
import {
  DataTable,
  type DataTableCell,
  type DataTableColumn,
  type DataTableSort,
} from "nsh/base";
import type { LiteratureRecord } from "../../client";
import { StatusChip, type StatusTone } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { lt } from "./strings";

export type YearSortDirection = "desc" | "asc";

export interface LiteratureTableProps {
  records: readonly LiteratureRecord[];
  selectedId: string | null;
  yearSort: YearSortDirection;
  onSelect: (record: LiteratureRecord) => void;
  onYearSortChange: (direction: YearSortDirection) => void;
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
 * Compact, high-density academic literature table built on NSH native `<DataTable>`.
 */
export function LiteratureTable(props: LiteratureTableProps) {
  const columns = (): DataTableColumn[] => [
    {
      key: "title",
      title: lt("lit.colTitle"),
      width: 184,
      minWidth: 132,
      grow: 2,
    },
    {
      key: "authors",
      title: lt("lit.colAuthors"),
      width: 98,
      minWidth: 72,
      grow: 1,
    },
    {
      key: "journal",
      title: lt("lit.colJournal"),
      width: 100,
      minWidth: 74,
      grow: 1,
    },
    {
      key: "year",
      title: lt("lit.colYear"),
      width: 72,
      minWidth: 68,
      align: "end",
      sortable: true,
    },
    {
      key: "verification",
      title: lt("lit.colStatus"),
      width: 76,
      minWidth: 70,
    },
  ];

  const selectedRowIndex = (): number | null => {
    if (!props.selectedId) return null;
    const idx = props.records.findIndex((r) => r.id === props.selectedId);
    return idx >= 0 ? idx : null;
  };

  const sortSpec = (): DataTableSort => ({
    key: "year",
    direction: props.yearSort === "asc" ? "ascending" : "descending",
  });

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
        rowHeight={42}
        headerHeight={34}
        stripe={true}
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
          if (rec) props.onSelect(rec);
        }}
        onSelectionChange={(e) => {
          if (e.selection?.row !== null && e.selection?.row !== undefined) {
            const rec = props.records[e.selection.row];
            if (rec && rec.id !== props.selectedId) props.onSelect(rec);
          }
        }}
        empty={
          <View style={{ paddingVertical: 32, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
              {lt("lit.emptyTable")}
            </Text>
          </View>
        }
        renderCell={(cell: DataTableCell) => {
          const rec = props.records[cell.row];
          if (!rec) {
            return <Text style={{ fontSize: 12, color: palette().inkMuted }}>{cell.text}</Text>;
          }

          if (cell.key === "verification") {
            return (
              <View
                testID={`lit-status-${rec.id}`}
                style={{ justifyContent: "center", paddingHorizontal: 6 }}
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
                style={{ justifyContent: "center", alignItems: "flex-end", paddingHorizontal: 6 }}
              >
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontWeight: "600",
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                    color: palette().ink,
                  }}
                >
                  {String(rec.year)}
                </Text>
              </View>
            );
          }

          if (cell.key === "title") {
            return (
              <View
                testID={`lit-row-${rec.id}`}
                style={{ justifyContent: "center", paddingHorizontal: 8 }}
              >
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    fontWeight: cell.selected ? "600" : "500",
                    color: palette().ink,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {rec.title}
                </Text>
              </View>
            );
          }

          return (
            <View style={{ justifyContent: "center", paddingHorizontal: 8 }}>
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
