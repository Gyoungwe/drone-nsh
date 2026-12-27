import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { Checkbox, fieldStyle, inputFocusStyle, Select, StatusChip, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  formatSlideChartTypeLabel,
  NATIVE_2D_CHART_TYPES,
  type Native2DChartType,
} from "./slide-chart-labels";
import { st } from "./slide-strings";

export interface SlideTableDataEditorProps {
  readonly rows: readonly (readonly string[])[];
  readonly hasHeader: boolean;
  readonly errorKey?: "native.table.errEmpty";
  readonly onHasHeaderChange: (next: boolean) => void;
  readonly onRowsChange: (next: string[][]) => void;
}

export function SlideTableDataEditor(props: SlideTableDataEditorProps) {
  return (
    <View style={{ gap: SPACE.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <Checkbox testID="slide-table-header-toggle" checked={props.hasHeader} label={st("native.table.headerRow")} onCheckedChange={props.onHasHeaderChange} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <V2Button testID="slide-table-add-row" variant="secondary" size="xs" onPress={() => props.onRowsChange([...props.rows.map((r) => [...r]), Array.from({ length: props.rows[0]?.length ?? 3 }, () => "")])}>{st("native.table.addRow")}</V2Button>
          <V2Button testID="slide-table-remove-row" variant="ghost" size="xs" onPress={() => props.rows.length > 1 && props.onRowsChange(props.rows.slice(0, -1).map((r) => [...r]))}>{st("native.table.removeRow")}</V2Button>
          <V2Button testID="slide-table-add-col" variant="secondary" size="xs" onPress={() => props.onRowsChange(props.rows.map((r, i) => [...r, i === 0 ? `Col ${r.length + 1}` : ""]))}>{st("native.table.addCol")}</V2Button>
          <V2Button testID="slide-table-remove-col" variant="ghost" size="xs" onPress={() => (props.rows[0]?.length ?? 0) > 1 && props.onRowsChange(props.rows.map((r) => r.slice(0, -1)))}>{st("native.table.removeCol")}</V2Button>
        </View>
      </View>
      <Scroll style={{ maxHeight: 280 }}>
        <View style={{ gap: SPACE.xs }}>
          <Each of={props.rows.map((cells, rIdx) => ({ rIdx, cells }))} key={(r) => String(r.rIdx)}>
            {(rowItem) => (
              <View style={{ flexDirection: "row", gap: SPACE.xs }}>
                <Each of={rowItem().cells.map((val, cIdx) => ({ cIdx, val }))} key={(c) => String(c.cIdx)}>
                  {(cell) => (
                    <Input
                      testID={`slide-table-cell-${rowItem().rIdx}-${cell().cIdx}`}
                      value={cell().val}
                      onChange={(e) => props.onRowsChange(props.rows.map((row, ri) => (ri === rowItem().rIdx ? row.map((c, ci) => (ci === cell().cIdx ? e.value : c)) : [...row])))}
                      focusVisibleStyle={inputFocusStyle()}
                      focusStyle={inputFocusStyle()}
                      style={{ ...fieldStyle({ density: "compact" }), flex: 1, minWidth: 72, height: CONTROL_HEIGHT.sm, fontWeight: props.hasHeader && rowItem().rIdx === 0 ? "600" : "400" }}
                    />
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </Scroll>
      <If when={Boolean(props.errorKey)}>
        <StatusChip testID="slide-table-status" tone="err">{st(props.errorKey!)}</StatusChip>
      </If>
    </View>
  );
}

export interface SlideChartSeriesRow {
  readonly name: string;
  readonly values: readonly string[];
}

export interface SlideChartDataEditorProps {
  readonly chartType: Native2DChartType;
  readonly title: string;
  readonly categories: readonly string[];
  readonly series: readonly SlideChartSeriesRow[];
  readonly errorKey?: "native.chart.errInvalid";
  readonly onChartTypeChange: (next: Native2DChartType) => void;
  readonly onTitleChange: (next: string) => void;
  readonly onCategoriesChange: (next: string[]) => void;
  readonly onSeriesChange: (next: { name: string; values: string[] }[]) => void;
}

export function SlideChartDataEditor(props: SlideChartDataEditorProps) {
  const chartOptions = () => NATIVE_2D_CHART_TYPES.map((t) => ({ value: t, label: formatSlideChartTypeLabel(t) }));
  return (
    <View style={{ gap: SPACE.md }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: SPACE.md }}>
        <View style={{ flex: 1, minWidth: 180, gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.chart.typeLabel")}</Text>
          <Select testID="slide-chart-type-select" label={st("native.chart.typeLabel")} value={props.chartType} options={chartOptions()} onChange={(v) => props.onChartTypeChange(v as Native2DChartType)} />
        </View>
        <View style={{ flex: 1, minWidth: 180, gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.chart.titleLabel")}</Text>
          <Input testID="slide-chart-title-input" value={props.title} onChange={(e) => props.onTitleChange(e.value)} focusVisibleStyle={inputFocusStyle()} focusStyle={inputFocusStyle()} style={fieldStyle({ density: "compact" })} />
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: SPACE.xs }}>
        <V2Button testID="slide-chart-add-cat" variant="secondary" size="xs" onPress={() => { props.onCategoriesChange([...props.categories, `C${props.categories.length + 1}`]); props.onSeriesChange(props.series.map((s) => ({ name: s.name, values: [...s.values, "0"] }))); }}>{st("native.chart.addCategory")}</V2Button>
        <V2Button testID="slide-chart-add-series" variant="secondary" size="xs" onPress={() => props.onSeriesChange([...props.series.map((s) => ({ name: s.name, values: [...s.values] })), { name: `S${props.series.length + 1}`, values: props.categories.map(() => "0") }])}>{st("native.chart.addSeries")}</V2Button>
      </View>
      <Scroll style={{ maxHeight: 220 }}>
        <View style={{ gap: SPACE.xs }}>
          <View style={{ flexDirection: "row", gap: SPACE.xs, alignItems: "center" }}>
            <Text style={{ width: 96, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>{st("native.chart.category")}</Text>
            <Each of={props.series.map((s, sIdx) => ({ sIdx, name: s.name }))} key={(s) => String(s.sIdx)}>
              {(ser) => (
                <Input
                  testID={`slide-chart-series-name-${ser().sIdx}`}
                  value={ser().name}
                  onChange={(e) => props.onSeriesChange(props.series.map((s, i) => (i === ser().sIdx ? { name: e.value, values: [...s.values] } : { name: s.name, values: [...s.values] })))}
                  focusVisibleStyle={inputFocusStyle()}
                  focusStyle={inputFocusStyle()}
                  style={{ ...fieldStyle({ density: "compact" }), flex: 1, height: CONTROL_HEIGHT.sm }}
                />
              )}
            </Each>
          </View>
          <Each of={props.categories.map((cat, cIdx) => ({ cIdx, cat }))} key={(c) => String(c.cIdx)}>
            {(catRow) => (
              <View style={{ flexDirection: "row", gap: SPACE.xs }}>
                <Input
                  testID={`slide-chart-cat-${catRow().cIdx}`}
                  value={catRow().cat}
                  onChange={(e) => props.onCategoriesChange(props.categories.map((c, i) => (i === catRow().cIdx ? e.value : c)))}
                  focusVisibleStyle={inputFocusStyle()}
                  focusStyle={inputFocusStyle()}
                  style={{ ...fieldStyle({ density: "compact" }), width: 96, height: CONTROL_HEIGHT.sm }}
                />
                <Each of={props.series.map((s, sIdx) => ({ sIdx, val: s.values[catRow().cIdx] ?? "0" }))} key={(s) => String(s.sIdx)}>
                  {(cell) => (
                    <Input
                      testID={`slide-chart-val-${catRow().cIdx}-${cell().sIdx}`}
                      value={cell().val}
                      onChange={(e) => props.onSeriesChange(props.series.map((s, i) => (i === cell().sIdx ? { name: s.name, values: s.values.map((old, ci) => (ci === catRow().cIdx ? e.value : old)) } : { name: s.name, values: [...s.values] })))}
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
      <If when={Boolean(props.errorKey)}>
        <StatusChip testID="slide-chart-status" tone="err">{st(props.errorKey!)}</StatusChip>
      </If>
    </View>
  );
}

export interface SlideFormulaDataEditorProps {
  readonly latex: string;
  readonly ok: boolean;
  readonly errorKey?: "native.formula.errEmpty" | "native.formula.errBraces" | "native.formula.errUnsafe";
  readonly onLatexChange: (next: string) => void;
}

export function SlideFormulaDataEditor(props: SlideFormulaDataEditorProps) {
  return (
    <View style={{ gap: SPACE.sm }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("native.formula.label")}</Text>
      <Input
        testID="slide-formula-input"
        multiline={true}
        value={props.latex}
        placeholder={st("native.formula.placeholder")}
        onChange={(e) => props.onLatexChange(e.value)}
        focusVisibleStyle={inputFocusStyle()}
        focusStyle={inputFocusStyle()}
        style={{ ...fieldStyle({ multiline: true }), minHeight: 96, fontFamily: "monospace", borderRadius: RADIUS.control }}
      />
      <StatusChip testID="slide-formula-status" tone={props.ok ? "ok" : "err"}>
        {props.ok ? st("native.formula.valid") : st(props.errorKey!)}
      </StatusChip>
    </View>
  );
}
