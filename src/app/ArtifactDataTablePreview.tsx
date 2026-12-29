import { Clipboard, computed, effect, signal, Text, View } from "nsh";
import { DataTable, type DataTableColumn, type DataTableSort } from "nsh/base";
import { Bar, Dot, Grid, Plot, PlotAxis } from "nsh/base/plot";
import { language } from "../i18n";
import { MetaTag, StatusChip, V2Button } from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import {
  buildBioPlotSpec,
  formatSelectedRowsMarkdown,
  isTabDelimitedText,
  parseBioTable,
  sortBioTableRows,
  type BioPlotSpec,
  type BioTableParsed,
} from "./artifact-bio-table";

export {
  buildBioPlotSpec,
  formatSelectedRowsMarkdown,
  isTabDelimitedText,
  parseBioTable,
  sortBioTableRows,
  type BioPlotSpec,
  type BioTableParsed,
};

export interface ArtifactDataTablePreviewProps {
  readonly path: string;
  readonly title?: string;
  readonly content: string;
  readonly delimiter?: "," | "\t";
  readonly maxHeight?: number;
  readonly fontScale?: number;
  readonly onCiteSelection?: (markdown: string) => void;
  readonly onTableContextMenu?: (info: {
    readonly rowIdx?: number;
    readonly pagePosition: { readonly x: number; readonly y: number };
    readonly selectionMarkdown: string;
  }) => void;
  readonly testID?: string;
}

/** Native `<DataTable>` + GPU `<Plot>` preview for bioinformatics CSV/TSV tables. */
export function ArtifactDataTablePreview(props: ArtifactDataTablePreviewProps) {
  const isZh = () => language() === "zh";
  const viewMode = signal<"table" | "plot">("table");
  const sort = signal<DataTableSort | null>(null);
  const selectedRows = signal<number[]>([]);
  const citedFlash = signal(false);
  let citedTimer: ReturnType<typeof setTimeout> | null = null;

  effect(() => () => {
    if (citedTimer !== null) {
      clearTimeout(citedTimer);
      citedTimer = null;
    }
  });

  effect(() => {
    void props.path;
    viewMode.set("table");
    sort.set(null);
    selectedRows.set([]);
    citedFlash.set(false);
    if (citedTimer !== null) {
      clearTimeout(citedTimer);
      citedTimer = null;
    }
  });

  const parsed = computed(() => parseBioTable(props.content, props.delimiter));
  const sortedRows = computed(() => {
    const p = parsed();
    const s = sort();
    if (!s) return p.rows;
    const colIdx = Number(s.key);
    if (!Number.isInteger(colIdx) || colIdx < 0 || colIdx >= p.totalCols) return p.rows;
    return sortBioTableRows(p.rows, colIdx, s.direction ?? "ascending", Boolean(p.numericCols[colIdx]));
  });
  const plotSpec = computed(() => buildBioPlotSpec(parsed()));

  const columns = computed<DataTableColumn[]>(() =>
    parsed().headers.map((h, i) => ({
      key: String(i),
      title: h,
      width: i === 0 ? 132 : 108,
      minWidth: 64,
      align: parsed().numericCols[i] ? "end" : "start",
      sortable: true,
      resizable: true,
    })),
  );

  const toggleRowSelection = (rowIdx: number) => {
    selectedRows.update((prev) =>
      prev.includes(rowIdx) ? prev.filter((r) => r !== rowIdx) : [...prev, rowIdx].sort((a, b) => a - b),
    );
  };

  const buildRowsMarkdown = (indices: readonly number[]): string => {
    const rows = sortedRows();
    const picked = indices.map((i) => rows[i]).filter((r): r is string[] => Boolean(r));
    if (picked.length === 0) return "";
    return formatSelectedRowsMarkdown(parsed().headers, picked, props.title || props.path);
  };

  const handleCite = () => {
    const indices = selectedRows();
    if (indices.length === 0) return;
    const md = buildRowsMarkdown(indices);
    if (!md) return;
    props.onCiteSelection?.(md);
    void Clipboard.writeText(md).catch(() => {});
    citedFlash.set(true);
    if (citedTimer !== null) clearTimeout(citedTimer);
    citedTimer = setTimeout(() => {
      citedTimer = null;
      citedFlash.set(false);
    }, 1800);
  };

  const tableHeight = () => Math.max(240, (props.maxHeight ?? 420) - 44);
  const scaledTableFont = () => Math.max(11, Math.round(TYPOGRAPHY.fontSize.xs * (props.fontScale ?? 1)));
  const scaledRowHeight = () => Math.max(24, Math.round(28 * (props.fontScale ?? 1)));

  return (
    <View testID={props.testID ?? "artifact-preview-table"} style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().stageCard, overflow: "hidden" }}>
      <View testID="artifact-table-toolbar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <MetaTag testID="artifact-table-dims">
            {isZh()
              ? `${parsed().totalRows}${parsed().truncated ? "+" : ""} 行 × ${parsed().totalCols} 列`
              : `${parsed().totalRows}${parsed().truncated ? "+" : ""}×${parsed().totalCols}`}
          </MetaTag>
          <If when={selectedRows().length > 0}>
            <StatusChip tone="ok" testID="artifact-table-selected-count">{isZh() ? `已选 ${selectedRows().length} 行` : `${selectedRows().length} selected`}</StatusChip>
          </If>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <If when={plotSpec().kind !== "none"}>
            <V2Button testID="artifact-table-plot-toggle" variant={viewMode() === "plot" ? "secondary" : "ghost"} size="xs" onPress={() => viewMode.set(viewMode() === "table" ? "plot" : "table")}>
              {viewMode() === "table" ? (isZh() ? "分布 / 散点快览" : "Quick Plot") : (isZh() ? "返回数据表" : "Back to Table")}
            </V2Button>
          </If>
          <V2Button testID="artifact-table-cite-btn" variant="primary" size="xs" disabled={selectedRows().length === 0} onPress={handleCite}>
            {citedFlash() ? (isZh() ? "已引用" : "Cited") : (isZh() ? "引用选中行给 AI 分析" : "Cite Selected for AI")}
          </V2Button>
        </View>
      </View>

      <If when={parsed().totalCols === 0}>
        <View
          onContextMenu={props.onTableContextMenu ? (e) => props.onTableContextMenu?.({ pagePosition: e.pagePosition, selectionMarkdown: "" }) : undefined}
          style={{ padding: SPACE.lg }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "(空数据表)" : "(Empty table)"}</Text>
        </View>
      </If>

      <If when={parsed().totalCols > 0 && viewMode() === "table"}>
        <DataTable<string[]>
          testID="artifact-bio-data-table"
          columns={columns()} data={sortedRows()}
          rowHeight={scaledRowHeight()} headerHeight={Math.max(26, scaledRowHeight() + 2)} stripe={true} rowHeader={true} rowSelectable={true} resizableColumns={true}
          sort={sort()} onSortChange={(e) => { sort.set(e.sort); selectedRows.set([]); }} onRowPress={(e) => toggleRowSelection(e.row)}
          onContextMenu={props.onTableContextMenu ? (e) => {
            const rowIdx = typeof e.row === "number" && e.row >= 0 ? e.row : undefined;
            const targetRows = selectedRows().length > 0 ? selectedRows() : rowIdx !== undefined ? [rowIdx] : [];
            props.onTableContextMenu?.({
              rowIdx,
              pagePosition: { x: e.x, y: e.y },
              selectionMarkdown: buildRowsMarkdown(targetRows),
            });
          } : undefined}
          fontSize={scaledTableFont()} style={{ width: "100%", height: tableHeight() }}
        />
      </If>

      <If when={parsed().totalCols > 0 && viewMode() === "plot"}>
        <View
          testID="artifact-table-plot-panel"
          onContextMenu={props.onTableContextMenu ? (e) => props.onTableContextMenu?.({ pagePosition: e.pagePosition, selectionMarkdown: buildRowsMarkdown(selectedRows()) }) : undefined}
          style={{ padding: 12, gap: 6, backgroundColor: palette().stageCard }}
        >
          <Text testID="artifact-table-plot-title" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{`${plotSpec().xLabel} vs ${plotSpec().yLabel}`}</Text>
          <If when={(plotSpec().kind === "volcano" || plotSpec().kind === "scatter") && Boolean(plotSpec().points?.length)}>
            <Plot
              testID="artifact-table-scatter-plot"
              data={plotSpec().points ?? []} x="x" y="y"
              xScale={{ type: "linear" }} yScale={{ type: "linear" }}
              colorScale={{ type: "ordinal", domain: ["up", "down", "ns", "pt"], range: [palette().chartSeries[3], palette().chartSeries[1], palette().inkSubtle, palette().primary] }}
              style={{ height: Math.max(200, tableHeight() - 36) }}
            >
              <Grid ticks={4} style={{ stroke: palette().border }} />
              <PlotAxis placement="bottom" ticks={5} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }} />
              <PlotAxis placement="left" ticks={5} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }} />
              <Dot value="y" r={3} color="group" />
            </Plot>
          </If>
          <If when={plotSpec().kind === "histogram" && Boolean(plotSpec().bins?.length)}>
            <Plot testID="artifact-table-hist-plot" data={plotSpec().bins ?? []} y="count" xScale={{ type: "band", paddingInner: 0.18 }} yScale={{ type: "linear" }} style={{ height: Math.max(200, tableHeight() - 36) }}>
              <Grid ticks={4} style={{ stroke: palette().border }} />
              <PlotAxis placement="bottom" ticks={6} format={(_, i) => plotSpec().bins?.[i]?.label ?? ""} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }} />
              <PlotAxis placement="left" ticks={4} labelStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }} />
              <Bar value="count" cornerRadii={3} style={{ fill: palette().primary }} />
            </Plot>
          </If>
        </View>
      </If>
    </View>
  );
}
