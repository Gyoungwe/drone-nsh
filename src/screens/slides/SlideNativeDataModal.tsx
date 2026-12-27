import { effect, signal, View } from "nsh";
import type { SlideNativePayloadKind } from "../../client/protocol.generated";
import { EditorialModal } from "../../primitives";
import { SPACE } from "../../theme";
import { NATIVE_2D_CHART_TYPES, type Native2DChartType } from "./slide-chart-labels";
import { SlideChartDataEditor, SlideFormulaDataEditor, SlideTableDataEditor } from "./SlideNativeDataEditor";
import { st } from "./slide-strings";

export { NATIVE_2D_CHART_TYPES, type Native2DChartType };

const CHART_PRESET_MAP: Record<Native2DChartType, { readonly type: string; readonly grouping?: string }> = {
  clustered_column: { type: "column", grouping: "clustered" },
  stacked_column: { type: "column", grouping: "stacked" },
  bar: { type: "bar", grouping: "clustered" },
  stacked_bar: { type: "bar", grouping: "stacked" },
  line: { type: "line" },
  area: { type: "area" },
  stacked_area: { type: "area", grouping: "stacked" },
  pie: { type: "pie" },
  doughnut: { type: "doughnut" },
  of_pie: { type: "of_pie" },
  radar: { type: "radar" },
  funnel: { type: "funnel" },
  pareto: { type: "pareto" },
  waterfall: { type: "waterfall" },
  sunburst: { type: "sunburst" },
  treemap: { type: "treemap" },
};

export function buildTableNativeJson(
  all: readonly (readonly string[])[],
  hasHeader: boolean,
): Readonly<Record<string, unknown>> {
  if (hasHeader) {
    return {
      schema: "ppt-master.semantic-table.v2",
      columns: all.length > 0 ? [...all[0]!] : [],
      rows: all.slice(1).map((r) => [...r]),
    };
  }
  return {
    schema: "ppt-master.semantic-table.v2",
    header_rows: 0,
    rows: all.map((r) => [...r]),
  };
}

export function buildChartNativeJson(
  preset: Native2DChartType,
  title: string,
  categories: readonly string[],
  series: readonly { readonly name: string; readonly values: readonly string[] }[],
): Readonly<Record<string, unknown>> {
  const spec = CHART_PRESET_MAP[preset] ?? CHART_PRESET_MAP.clustered_column;
  return {
    type: spec.type,
    ...(spec.grouping ? { grouping: spec.grouping } : {}),
    title: title.trim(),
    categories: categories.map((c) => c.trim()),
    series: series.map((s) => ({ name: s.name.trim(), values: s.values.map((v) => Number(v.trim())) })),
  };
}

export interface SlideNativeDataModalProps {
  readonly open: boolean;
  readonly kind: SlideNativePayloadKind;
  readonly elementId: string | null;
  readonly initialJson?: Readonly<Record<string, unknown>>;
  readonly saving?: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (payload: {
    readonly elementId: string | null;
    readonly kind: SlideNativePayloadKind;
    readonly nativeJson: Readonly<Record<string, unknown>>;
  }) => void;
}

export function validateTableData(
  rows: readonly (readonly string[])[],
  hasHeader: boolean,
): { readonly ok: boolean; readonly errorKey?: "native.table.errEmpty" } {
  const dataRows = hasHeader ? rows.slice(1) : rows;
  if (dataRows.length === 0) return { ok: false, errorKey: "native.table.errEmpty" };
  const hasNonEmptyCell = dataRows.some((r) => r.some((c) => c.trim().length > 0));
  return hasNonEmptyCell ? { ok: true } : { ok: false, errorKey: "native.table.errEmpty" };
}

export function validateChartData(
  categories: readonly string[],
  series: readonly { readonly name: string; readonly values: readonly string[] }[],
): { readonly ok: boolean; readonly errorKey?: "native.chart.errInvalid" } {
  if (categories.length === 0 || series.length === 0) return { ok: false, errorKey: "native.chart.errInvalid" };
  if (categories.some((c) => c.trim().length === 0)) return { ok: false, errorKey: "native.chart.errInvalid" };
  for (const s of series) {
    if (s.name.trim().length === 0) return { ok: false, errorKey: "native.chart.errInvalid" };
    for (let i = 0; i < categories.length; i += 1) {
      const raw = (s.values[i] ?? "").trim();
      if (raw.length === 0 || !Number.isFinite(Number(raw))) return { ok: false, errorKey: "native.chart.errInvalid" };
    }
  }
  return { ok: true };
}

export function validateFormulaLatex(source: string): { readonly ok: boolean; readonly errorKey?: "native.formula.errEmpty" | "native.formula.errBraces" | "native.formula.errUnsafe" } {
  const trimmed = source.trim();
  if (!trimmed) return { ok: false, errorKey: "native.formula.errEmpty" };
  if (/<\/?(?:script|iframe|foreignObject|object|embed)\b/i.test(trimmed)) return { ok: false, errorKey: "native.formula.errUnsafe" };
  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === "\\" && i + 1 < trimmed.length) { i += 1; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") depth -= 1;
    if (depth < 0) return { ok: false, errorKey: "native.formula.errBraces" };
  }
  return depth === 0 ? { ok: true } : { ok: false, errorKey: "native.formula.errBraces" };
}

export function parseTableInitial(json?: Readonly<Record<string, unknown>>): { rows: string[][]; hasHeader: boolean } {
  const headerDisabled = json?.header_rows === 0 || json?.hasHeader === false;
  const rawColumns = Array.isArray(json?.columns) ? json.columns.map(String) : null;
  const rawLegacyHeaders = Array.isArray(json?.headers) ? json.headers.map(String) : null;
  const rawRows = Array.isArray(json?.rows) ? json.rows.map((r) => (Array.isArray(r) ? r.map(String) : [String(r ?? "")])) : null;
  if (!headerDisabled && rawColumns && rawColumns.length > 0) return { rows: [rawColumns, ...(rawRows ?? [])], hasHeader: true };
  if (headerDisabled && rawRows && rawRows.length > 0) return { rows: rawRows, hasHeader: false };
  if (!headerDisabled && rawLegacyHeaders && rawLegacyHeaders.length > 0 && rawRows) return { rows: [rawLegacyHeaders, ...rawRows], hasHeader: true };
  if (rawRows && rawRows.length > 0) return { rows: rawRows, hasHeader: !headerDisabled };
  return { rows: [["Group", "Mean", "SD"], ["Control", "1.00", "0.12"], ["Treated", "2.45", "0.18"]], hasHeader: true };
}

function resolveChartTypePreset(rawType: string, rawGrouping?: string): Native2DChartType {
  const t = rawType.trim().toLowerCase();
  const g = rawGrouping?.trim().toLowerCase();
  if (t === "column" || t === "col" || t === "clustered_column") return g === "stacked" ? "stacked_column" : "clustered_column";
  if (t === "stacked_column") return "stacked_column";
  if (t === "bar") return g === "stacked" ? "stacked_bar" : "bar";
  if (t === "stacked_bar") return "stacked_bar";
  if (t === "area") return g === "stacked" ? "stacked_area" : "area";
  if (t === "stacked_area") return "stacked_area";
  return (NATIVE_2D_CHART_TYPES as readonly string[]).includes(t) ? (t as Native2DChartType) : "clustered_column";
}

export function parseChartInitial(json?: Readonly<Record<string, unknown>>) {
  const rawType = typeof json?.type === "string"
    ? json.type
    : typeof json?.chart_type === "string"
      ? json.chart_type
      : typeof json?.chartType === "string"
        ? json.chartType
        : "column";
  const rawGrouping = typeof json?.grouping === "string"
    ? json.grouping
    : typeof json?.chart_grouping === "string"
      ? json.chart_grouping
      : json?.stacked === true
        ? "stacked"
        : undefined;
  const chartType = resolveChartTypePreset(rawType, rawGrouping);
  const title = typeof json?.title === "string" ? json.title : "Expression Comparison";
  const categories = Array.isArray(json?.categories) && json.categories.length > 0 ? json.categories.map(String) : ["Ctrl", "KO-1", "KO-2"];
  const rawSeries = Array.isArray(json?.series) ? json.series : [];
  const series = rawSeries.length > 0
    ? rawSeries.map((s, idx) => {
        const obj = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
        const vals = Array.isArray(obj.values) ? obj.values.map((v) => String(v ?? "0")) : categories.map(() => "0");
        return { name: typeof obj.name === "string" ? obj.name : `Series ${idx + 1}`, values: vals };
      })
    : [{ name: "TPM", values: ["12.4", "28.6", "34.1"] }];
  return { chartType, title, categories, series };
}

/**
 * Native data editor modal built on `EditorialModal` for Tier 1 PowerPoint objects:
 * semantic tables (`ppt-master.semantic-table.v2`), native 2D category-series charts, and OMML formulas.
 */
export function SlideNativeDataModal(props: SlideNativeDataModalProps) {
  const tableRows = signal<string[][]>(parseTableInitial().rows);
  const tableHasHeader = signal(true);
  const chartType = signal<Native2DChartType>("clustered_column");
  const chartTitle = signal("");
  const chartCategories = signal<string[]>(["Ctrl", "KO-1", "KO-2"]);
  const chartSeries = signal<{ name: string; values: string[] }[]>([{ name: "TPM", values: ["12.4", "28.6", "34.1"] }]);
  const formulaLatex = signal("\\Delta G = \\Delta H - T\\Delta S");

  effect(() => {
    if (!props.open) return;
    const kind = props.kind;
    const init = props.initialJson;
    queueMicrotask(() => {
      if (kind === "table") {
        const p = parseTableInitial(init);
        tableRows.set(p.rows); tableHasHeader.set(p.hasHeader);
      } else if (kind === "chart") {
        const p = parseChartInitial(init);
        chartType.set(p.chartType); chartTitle.set(p.title); chartCategories.set(p.categories); chartSeries.set(p.series);
      } else {
        const src = typeof init?.latex === "string" ? init.latex : typeof init?.formula === "string" ? init.formula : "\\Delta G = \\Delta H - T\\Delta S";
        formulaLatex.set(src);
      }
    });
  });

  const tableCheck = () => validateTableData(tableRows(), tableHasHeader());
  const chartCheck = () => validateChartData(chartCategories(), chartSeries());
  const formulaCheck = () => validateFormulaLatex(formulaLatex());
  const canSubmit = () =>
    !props.saving &&
    (props.kind === "table" ? tableCheck().ok : props.kind === "chart" ? chartCheck().ok : formulaCheck().ok);
  const modalTitle = () => props.kind === "table" ? st("native.table.title") : props.kind === "chart" ? st("native.chart.title") : st("native.formula.title");

  const handleSubmit = () => {
    if (!canSubmit()) return;
    if (props.kind === "table") {
      props.onSubmit({ elementId: props.elementId, kind: "table", nativeJson: buildTableNativeJson(tableRows(), tableHasHeader()) });
      return;
    }
    if (props.kind === "chart") {
      props.onSubmit({ elementId: props.elementId, kind: "chart", nativeJson: buildChartNativeJson(chartType(), chartTitle(), chartCategories(), chartSeries()) });
      return;
    }
    props.onSubmit({ elementId: props.elementId, kind: "formula", nativeJson: { latex: formulaLatex().trim(), format: "latex" } });
  };

  return (
    <EditorialModal
      testID="slide-native-data-modal"
      closeTestID="slide-native-data-modal-close"
      open={props.open}
      title={modalTitle()}
      size="lg"
      onClose={props.onClose}
      actions={[
        { id: "cancel", label: st("gallery.cancel"), variant: "secondary", onPress: props.onClose },
        { id: "save", label: st("gallery.save"), variant: "primary", disabled: !canSubmit(), onPress: handleSubmit },
      ]}
    >
      <View style={{ gap: SPACE.md }}>
        <If when={props.kind === "table"}>
          <SlideTableDataEditor
            rows={tableRows()}
            hasHeader={tableHasHeader()}
            errorKey={tableCheck().ok ? undefined : tableCheck().errorKey}
            onHasHeaderChange={(v) => tableHasHeader.set(v)}
            onRowsChange={(next) => tableRows.set(next)}
          />
        </If>

        <If when={props.kind === "chart"}>
          <SlideChartDataEditor
            chartType={chartType()}
            title={chartTitle()}
            categories={chartCategories()}
            series={chartSeries()}
            errorKey={chartCheck().ok ? undefined : chartCheck().errorKey}
            onChartTypeChange={(v) => chartType.set(v)}
            onTitleChange={(v) => chartTitle.set(v)}
            onCategoriesChange={(next) => chartCategories.set(next)}
            onSeriesChange={(next) => chartSeries.set(next)}
          />
        </If>

        <If when={props.kind === "formula"}>
          <SlideFormulaDataEditor
            latex={formulaLatex()}
            ok={formulaCheck().ok}
            errorKey={formulaCheck().errorKey}
            onLatexChange={(v) => formulaLatex.set(v)}
          />
        </If>
      </View>
    </EditorialModal>
  );
}
