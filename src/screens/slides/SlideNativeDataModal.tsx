import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { SlideNativePayloadKind } from "../../client/protocol.generated";
import { Checkbox, EditorialModal, fieldStyle, inputFocusStyle, Select, StatusChip, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

/** Supported 2D category-series PowerPoint chart presets compatible with ppt-master v8.2.0 chart_data.py (zero 3D). */
export const NATIVE_2D_CHART_TYPES = [
  "clustered_column", "stacked_column", "bar", "stacked_bar",
  "line", "area", "stacked_area",
  "pie", "doughnut", "of_pie", "radar",
  "funnel", "pareto", "waterfall", "sunburst", "treemap",
] as const;

export type Native2DChartType = (typeof NATIVE_2D_CHART_TYPES)[number];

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
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Checkbox testID="slide-table-header-toggle" checked={tableHasHeader()} label={st("native.table.headerRow")} onCheckedChange={(v) => tableHasHeader.set(v)} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <V2Button testID="slide-table-add-row" variant="secondary" size="xs" onPress={() => tableRows.set([...tableRows(), Array.from({ length: tableRows()[0]?.length ?? 3 }, () => "")])}>{st("native.table.addRow")}</V2Button>
              <V2Button testID="slide-table-remove-row" variant="ghost" size="xs" onPress={() => tableRows().length > 1 && tableRows.set(tableRows().slice(0, -1))}>{st("native.table.removeRow")}</V2Button>
              <V2Button testID="slide-table-add-col" variant="secondary" size="xs" onPress={() => tableRows.set(tableRows().map((r, i) => [...r, i === 0 ? `Col ${r.length + 1}` : ""]))}>{st("native.table.addCol")}</V2Button>
              <V2Button testID="slide-table-remove-col" variant="ghost" size="xs" onPress={() => (tableRows()[0]?.length ?? 0) > 1 && tableRows.set(tableRows().map((r) => r.slice(0, -1)))}>{st("native.table.removeCol")}</V2Button>
            </View>
          </View>
          <Scroll style={{ maxHeight: 280 }}>
            <View style={{ gap: SPACE.xs }}>
              <Each of={tableRows().map((cells, rIdx) => ({ rIdx, cells }))} key={(r) => String(r.rIdx)}>
                {(rowItem) => (
                  <View style={{ flexDirection: "row", gap: SPACE.xs }}>
                    <Each of={rowItem().cells.map((val, cIdx) => ({ cIdx, val }))} key={(c) => String(c.cIdx)}>
                      {(cell) => (
                        <Input
                          testID={`slide-table-cell-${rowItem().rIdx}-${cell().cIdx}`}
                          value={cell().val}
                          onChange={(e) => tableRows.set(tableRows().map((row, ri) => (ri === rowItem().rIdx ? row.map((c, ci) => (ci === cell().cIdx ? e.value : c)) : row)))}
                          focusVisibleStyle={inputFocusStyle()}
                          focusStyle={inputFocusStyle()}
                          style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 72, height: CONTROL_HEIGHT.sm, fontWeight: tableHasHeader() && rowItem().rIdx === 0 ? "600" : "400" }}
                        />
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
          <If when={!tableCheck().ok}>
            <StatusChip testID="slide-table-status" tone="err">{st(tableCheck().errorKey!)}</StatusChip>
          </If>
        </If>

        <If when={props.kind === "chart"}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.md }}>
            <View style={{ flex: 1, minWidth: 180, gap: SPACE.xs }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.chart.typeLabel")}</Text>
              <Select testID="slide-chart-type-select" label={st("native.chart.typeLabel")} value={chartType()} options={NATIVE_2D_CHART_TYPES.map((t) => ({ value: t, label: t }))} onChange={(v) => chartType.set(v as Native2DChartType)} />
            </View>
            <View style={{ flex: 1, minWidth: 180, gap: SPACE.xs }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.chart.titleLabel")}</Text>
              <Input testID="slide-chart-title-input" value={chartTitle()} onChange={(e) => chartTitle.set(e.value)} focusVisibleStyle={inputFocusStyle()} focusStyle={inputFocusStyle()} style={fieldStyle({ density: "compact" })} />
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: SPACE.xs }}>
            <V2Button testID="slide-chart-add-cat" variant="secondary" size="xs" onPress={() => { chartCategories.set([...chartCategories(), `C${chartCategories().length + 1}`]); chartSeries.set(chartSeries().map((s) => ({ ...s, values: [...s.values, "0"] }))); }}>{st("native.chart.addCategory")}</V2Button>
            <V2Button testID="slide-chart-add-series" variant="secondary" size="xs" onPress={() => chartSeries.set([...chartSeries(), { name: `S${chartSeries().length + 1}`, values: chartCategories().map(() => "0") }])}>{st("native.chart.addSeries")}</V2Button>
          </View>
          <Scroll style={{ maxHeight: 220 }}>
            <View style={{ gap: SPACE.xs }}>
              <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center" }}>
                <Text style={{ width: 96, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>{st("native.chart.category")}</Text>
                <Each of={chartSeries().map((s, sIdx) => ({ sIdx, name: s.name }))} key={(s) => String(s.sIdx)}>
                  {(ser) => (
                    <Input
                      testID={`slide-chart-series-name-${ser().sIdx}`}
                      value={ser().name}
                      onChange={(e) => chartSeries.set(chartSeries().map((s, i) => (i === ser().sIdx ? { ...s, name: e.value } : s)))}
                      focusVisibleStyle={inputFocusStyle()}
                      focusStyle={inputFocusStyle()}
                      style={{ ...fieldStyle({ density: "compact" }), flex: 1, height: CONTROL_HEIGHT.sm }}
                    />
                  )}
                </Each>
              </View>
              <Each of={chartCategories().map((cat, cIdx) => ({ cIdx, cat }))} key={(c) => String(c.cIdx)}>
                {(catRow) => (
                  <View style={{ flexDirection: "row", gap: SPACE.xs }}>
                    <Input
                      testID={`slide-chart-cat-${catRow().cIdx}`}
                      value={catRow().cat}
                      onChange={(e) => chartCategories.set(chartCategories().map((c, i) => (i === catRow().cIdx ? e.value : c)))}
                      focusVisibleStyle={inputFocusStyle()}
                      focusStyle={inputFocusStyle()}
                      style={{ ...fieldStyle({ density: "compact" }), width: 96, height: CONTROL_HEIGHT.sm }}
                    />
                    <Each of={chartSeries().map((s, sIdx) => ({ sIdx, val: s.values[catRow().cIdx] ?? "0" }))} key={(s) => String(s.sIdx)}>
                      {(cell) => (
                        <Input
                          testID={`slide-chart-val-${catRow().cIdx}-${cell().sIdx}`}
                          value={cell().val}
                          onChange={(e) => chartSeries.set(chartSeries().map((s, i) => (i === cell().sIdx ? { ...s, values: s.values.map((old, ci) => (ci === catRow().cIdx ? e.value : old)) } : s)))}
                          focusVisibleStyle={inputFocusStyle()}
                          focusStyle={inputFocusStyle()}
                          style={{ ...fieldStyle({ density: "compact" }), flex: 1, height: CONTROL_HEIGHT.sm, fontFamily: "monospace" }}
                        />
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>
          <If when={!chartCheck().ok}>
            <StatusChip testID="slide-chart-status" tone="err">{st(chartCheck().errorKey!)}</StatusChip>
          </If>
        </If>

        <If when={props.kind === "formula"}>
          <View style={{ gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.formula.label")}</Text>
            <Input
              testID="slide-formula-input"
              multiline={true}
              value={formulaLatex()}
              placeholder={st("native.formula.placeholder")}
              onChange={(e) => formulaLatex.set(e.value)}
              focusVisibleStyle={inputFocusStyle()}
              focusStyle={inputFocusStyle()}
              style={{ ...fieldStyle({ multiline: true }), minHeight: 96, fontFamily: "monospace", borderRadius: RADIUS.control }}
            />
            <StatusChip testID="slide-formula-status" tone={formulaCheck().ok ? "ok" : "err"}>
              {formulaCheck().ok ? st("native.formula.valid") : st(formulaCheck().errorKey!)}
            </StatusChip>
          </View>
        </If>
      </View>
    </EditorialModal>
  );
}
