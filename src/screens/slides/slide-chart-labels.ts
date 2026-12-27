import { language, type Language } from "../../i18n";

/** Supported 2D category-series PowerPoint chart presets compatible with ppt-master v8.2.0 chart_data.py (zero 3D). */
export const NATIVE_2D_CHART_TYPES = [
  "clustered_column", "stacked_column", "bar", "stacked_bar",
  "line", "area", "stacked_area",
  "pie", "doughnut", "of_pie", "radar",
  "funnel", "pareto", "waterfall", "sunburst", "treemap",
] as const;

export type Native2DChartType = (typeof NATIVE_2D_CHART_TYPES)[number];

interface BilingualLabel {
  readonly zh: string;
  readonly en: string;
}

export const SLIDE_2D_CHART_LABELS: Readonly<Record<Native2DChartType, BilingualLabel>> = {
  clustered_column: { zh: "簇状柱形图", en: "Clustered Column" },
  stacked_column: { zh: "堆积柱形图", en: "Stacked Column" },
  bar: { zh: "簇状条形图", en: "Clustered Bar" },
  stacked_bar: { zh: "堆积条形图", en: "Stacked Bar" },
  line: { zh: "折线图", en: "Line" },
  area: { zh: "面积图", en: "Area" },
  stacked_area: { zh: "堆积面积图", en: "Stacked Area" },
  pie: { zh: "饼图", en: "Pie" },
  doughnut: { zh: "圆环图", en: "Doughnut" },
  of_pie: { zh: "复合饼图", en: "Pie of Pie" },
  radar: { zh: "雷达图", en: "Radar" },
  funnel: { zh: "漏斗图", en: "Funnel" },
  pareto: { zh: "帕累托图", en: "Pareto" },
  waterfall: { zh: "瀑布图", en: "Waterfall" },
  sunburst: { zh: "旭日图", en: "Sunburst" },
  treemap: { zh: "树状图", en: "Treemap" },
};

export function formatSlideChartTypeLabel(type: Native2DChartType, lang: Language = language()): string {
  const entry = SLIDE_2D_CHART_LABELS[type];
  if (!entry) return type;
  return lang === "zh" ? entry.zh : entry.en;
}

export const SLIDE_ELEMENT_CHANGE_LABELS: Readonly<Record<string, BilingualLabel>> = {
  added: { zh: "新增", en: "Added" },
  modified: { zh: "修改", en: "Modified" },
  removed: { zh: "删除", en: "Removed" },
  text: { zh: "文本变更", en: "Text" },
  geometry: { zh: "位置尺寸", en: "Geometry" },
  style: { zh: "样式变更", en: "Style" },
  native_payload: { zh: "原生数据", en: "Native Data" },
};

export function formatSlideElementChangeLabel(change: string, lang: Language = language()): string {
  const entry = SLIDE_ELEMENT_CHANGE_LABELS[change];
  if (!entry) return change;
  return lang === "zh" ? entry.zh : entry.en;
}
