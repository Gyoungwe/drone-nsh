import { Clipboard, computed, effect, signal, Text, View } from "nsh";
import { DataTable, type DataTableColumn, type DataTableSort } from "nsh/base";
import { Bar, Dot, Grid, Plot, PlotAxis } from "nsh/base/plot";
import { language } from "../i18n";
import { MetaTag, StatusChip, V2Button } from "../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";

export interface BioTableParsed {
  readonly headers: string[];
  readonly rows: string[][];
  readonly numericCols: boolean[];
  readonly totalRows: number;
  readonly totalCols: number;
  readonly delimiter: "," | "\t";
  readonly truncated?: boolean;
}

export interface BioPlotSpec {
  readonly kind: "volcano" | "scatter" | "histogram" | "none";
  readonly xLabel: string;
  readonly yLabel: string;
  readonly points?: { x: number; y: number; group: string; label: string }[];
  readonly bins?: { label: string; count: number }[];
}

export interface ArtifactDataTablePreviewProps {
  readonly path: string;
  readonly title?: string;
  readonly content: string;
  readonly delimiter?: "," | "\t";
  readonly maxHeight?: number;
  readonly onCiteSelection?: (markdown: string) => void;
  readonly testID?: string;
}

const NA_RE = /^(?:na|nan|null|inf|-inf|\.|—|-)$/i;
const FC_RE = /^(?:log2?fc|log2?foldchange|lfc|fold_?change)$/i;
const PVAL_RE = /^(?:padj|p_?adj|fdr|qvalue|q_?val|pvalue|p_?val|p\.adj|p\.value)$/i;
const MAX_PARSE_CHARS = 8_000_000;
const MAX_PARSE_ROWS = 25_000;
const MAX_PARSE_COLS = 200;
const MAX_QUOTED_FIELD_CHARS = 65_536;
const MAX_UNCLOSED_QUOTE_REWINDS = 32;

/** Detects whether plain `.txt` content is actually a tab-delimited bioinformatics table. */
export function isTabDelimitedText(content: string): boolean {
  const firstNl = content.indexOf("\n");
  const head = (firstNl >= 0 ? content.slice(0, firstNl) : content).trim();
  if (!head || head.indexOf("\t") < 0) return false;
  const cols = head.split("\t").length;
  if (cols < 2 || firstNl < 0) return false;
  const secondNl = content.indexOf("\n", firstNl + 1);
  const row1 = (secondNl >= 0 ? content.slice(firstNl + 1, secondNl) : content.slice(firstNl + 1)).trim();
  return Boolean(row1) && Math.abs(row1.split("\t").length - cols) <= 1;
}

/** Fast RFC 4180 CSV/TSV parser supporting 10,000+ rows with truncation guards, malformed-quote recovery, and numeric column auto-detection. */
export function parseBioTable(raw: string, preferredDelimiter?: "," | "\t"): BioTableParsed {
  const text = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
  const firstLineEnd = text.indexOf("\n");
  const firstLine = firstLineEnd >= 0 ? text.slice(0, firstLineEnd) : text;
  const delimiter: "," | "\t" = preferredDelimiter ?? (firstLine.includes("\t") ? "\t" : ",");
  if (!text.trim()) return { headers: [], rows: [], numericCols: [], totalRows: 0, totalCols: 0, delimiter, truncated: false };

  const records: string[][] = [];
  const delimCode = delimiter.charCodeAt(0);
  const maxRecords = MAX_PARSE_ROWS + 1;
  const scanLen = Math.min(text.length, MAX_PARSE_CHARS);
  let truncated = text.length > MAX_PARSE_CHARS;
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let quoteStartPos = -1;
  let unclosedRewinds = 0;

  const pushRow = () => {
    if (row.length < MAX_PARSE_COLS) row.push(field);
    else truncated = true;
    if (row.length > 1 || (row[0] ?? "").trim() !== "") records.push(row);
    row = [];
    field = "";
  };

  for (let i = 0; i < scanLen; i += 1) {
    const ch = text.charCodeAt(i);
    if (inQuotes) {
      if (ch === 34) {
        if (i + 1 < scanLen && text.charCodeAt(i + 1) === 34) {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
          quoteStartPos = -1;
        }
      } else {
        field += text[i];
        if (field.length > MAX_QUOTED_FIELD_CHARS && quoteStartPos >= 0 && unclosedRewinds < MAX_UNCLOSED_QUOTE_REWINDS) {
          // Recover from an unclosed opening quote before it swallows the rest of the file.
          unclosedRewinds += 1;
          inQuotes = false;
          field = '"';
          i = quoteStartPos;
          quoteStartPos = -1;
        }
      }
      continue;
    }
    if (ch === 34 && field.length === 0) {
      inQuotes = true;
      quoteStartPos = i;
    } else if (ch === delimCode) {
      if (row.length < MAX_PARSE_COLS) row.push(field);
      else truncated = true;
      field = "";
    } else if (ch === 13 || ch === 10) {
      if (ch === 13 && i + 1 < scanLen && text.charCodeAt(i + 1) === 10) i += 1;
      pushRow();
      if (records.length >= maxRecords) {
        if (i + 1 < scanLen) truncated = true;
        break;
      }
    } else {
      field += text[i];
    }
  }
  if (inQuotes && quoteStartPos >= 0 && unclosedRewinds < MAX_UNCLOSED_QUOTE_REWINDS) {
    // Rewind malformed unclosed quote at EOF so trailing rows aren't swallowed into one cell.
    inQuotes = false;
    field = '"';
    for (let i = quoteStartPos + 1; i < scanLen; i += 1) {
      const ch = text.charCodeAt(i);
      if (ch === delimCode) {
        if (row.length < MAX_PARSE_COLS) row.push(field);
        else truncated = true;
        field = "";
      } else if (ch === 13 || ch === 10) {
        if (ch === 13 && i + 1 < scanLen && text.charCodeAt(i + 1) === 10) i += 1;
        pushRow();
        if (records.length >= maxRecords) {
          if (i + 1 < scanLen) truncated = true;
          break;
        }
      } else {
        field += text[i];
      }
    }
  }
  if ((field.length > 0 || row.length > 0) && records.length < maxRecords) {
    pushRow();
  }

  if (records.length === 0) return { headers: [], rows: [], numericCols: [], totalRows: 0, totalCols: 0, delimiter, truncated };
  const headers = records[0]!.map((h, i) => h.trim() || `col_${i + 1}`);
  const rows = records.slice(1);
  const sampleLimit = Math.min(rows.length, 200);
  const numericCols = headers.map((_, c) => {
    let seen = 0;
    let num = 0;
    for (let r = 0; r < sampleLimit; r += 1) {
      const v = (rows[r]?.[c] ?? "").trim();
      if (!v || NA_RE.test(v)) continue;
      seen += 1;
      if (Number.isFinite(Number(v))) num += 1;
    }
    return seen > 0 && num / seen >= 0.8;
  });

  return { headers, rows, numericCols, totalRows: rows.length, totalCols: headers.length, delimiter, truncated };
}

/** Sorts rows numerically when `numeric` is true (pushing NA/empty to bottom), else lexicographically. */
export function sortBioTableRows(
  rows: readonly string[][],
  colIdx: number,
  direction: "ascending" | "descending",
  numeric: boolean,
): string[][] {
  const sign = direction === "ascending" ? 1 : -1;
  if (numeric) {
    const keyed = rows.map((r, idx) => {
      const raw = (r[colIdx] ?? "").trim();
      const val = !raw || NA_RE.test(raw) ? Number.NaN : Number(raw);
      return { r, idx, val };
    });
    keyed.sort((a, b) => {
      const aNaN = !Number.isFinite(a.val);
      const bNaN = !Number.isFinite(b.val);
      if (aNaN && bNaN) return a.idx - b.idx;
      if (aNaN) return 1;
      if (bNaN) return -1;
      if (a.val !== b.val) return (a.val - b.val) * sign;
      return a.idx - b.idx;
    });
    return keyed.map((k) => k.r);
  }
  return [...rows].sort((a, b) => (a[colIdx] ?? "").localeCompare(b[colIdx] ?? "") * sign);
}

/** Formats selected rows as a compact Markdown table for AI chat citation. */
export function formatSelectedRowsMarkdown(
  headers: readonly string[],
  rows: readonly string[][],
  title?: string,
): string {
  const esc = (s: string) =>
    s
      .replaceAll(/\r\n|\r|\n/g, " ")
      .replaceAll(/(\\*)\|/g, (_, bs: string) => `${bs}${bs}\\|`)
      .trim();
  const lines: string[] = [];
  if (title) {
    const safeTitle = title.replaceAll(/[\r\n`]+/g, " ").trim();
    if (safeTitle) lines.push(`> Source: \`${safeTitle}\` (${rows.length} rows)`);
  }
  lines.push(`| ${headers.map(esc).join(" | ")} |`);
  lines.push(`| ${headers.map(() => "---").join(" | ")} |`);
  for (const r of rows) {
    lines.push(`| ${headers.map((_, i) => esc(r[i] ?? "")).join(" | ")} |`);
  }
  return lines.join("\n");
}

/** Automatically selects volcano, scatter, or histogram plot data from parsed numeric columns (capped at 1,500 points). */
export function buildBioPlotSpec(parsed: BioTableParsed): BioPlotSpec {
  const numIndices = parsed.numericCols.map((ok, i) => (ok ? i : -1)).filter((i) => i >= 0);
  if (numIndices.length === 0 || parsed.rows.length === 0) {
    return { kind: "none", xLabel: "", yLabel: "" };
  }
  const step = Math.max(1, Math.ceil(parsed.rows.length / 1500));
  const fcIdx = numIndices.find((i) => FC_RE.test(parsed.headers[i] ?? ""));
  const pIdx = numIndices.find((i) => PVAL_RE.test(parsed.headers[i] ?? ""));

  if (fcIdx !== undefined && pIdx !== undefined && fcIdx !== pIdx) {
    const points: { x: number; y: number; group: string; label: string }[] = [];
    for (let i = 0; i < parsed.rows.length; i += step) {
      const r = parsed.rows[i]!;
      const fc = Number(r[fcIdx]);
      const p = Number(r[pIdx]);
      if (!Number.isFinite(fc) || !Number.isFinite(p) || p < 0) continue;
      const negLogP = -Math.log10(Math.max(p, 1e-300));
      const group = p < 0.05 && fc >= 1 ? "up" : p < 0.05 && fc <= -1 ? "down" : "ns";
      points.push({ x: fc, y: negLogP, group, label: r[0] ?? `#${i + 1}` });
    }
    return { kind: "volcano", xLabel: parsed.headers[fcIdx]!, yLabel: `-log10(${parsed.headers[pIdx]!})`, points };
  }

  if (numIndices.length >= 2) {
    const xIdx = numIndices[0]!;
    const yIdx = numIndices[1]!;
    const points: { x: number; y: number; group: string; label: string }[] = [];
    for (let i = 0; i < parsed.rows.length; i += step) {
      const r = parsed.rows[i]!;
      const x = Number(r[xIdx]);
      const y = Number(r[yIdx]);
      if (Number.isFinite(x) && Number.isFinite(y)) {
        points.push({ x, y, group: "pt", label: r[0] ?? `#${i + 1}` });
      }
    }
    return { kind: "scatter", xLabel: parsed.headers[xIdx]!, yLabel: parsed.headers[yIdx]!, points };
  }

  const col = numIndices[0]!;
  const vals: number[] = [];
  for (const r of parsed.rows) {
    const v = Number(r[col]);
    if (Number.isFinite(v)) vals.push(v);
  }
  if (vals.length === 0) return { kind: "none", xLabel: "", yLabel: "" };
  let min = vals[0]!;
  let max = vals[0]!;
  for (let i = 1; i < vals.length; i += 1) {
    const v = vals[i]!;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const binCount = 12;
  const span = max > min ? (max - min) / binCount : 1;
  const counts = new Array<number>(binCount).fill(0);
  for (const v of vals) {
    const b = Math.min(binCount - 1, Math.max(0, Math.floor((v - min) / span)));
    counts[b] = (counts[b] ?? 0) + 1;
  }
  const bins = counts.map((count, i) => ({ label: (min + i * span).toFixed(1), count }));
  return { kind: "histogram", xLabel: parsed.headers[col]!, yLabel: "Count", bins };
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

  const handleCite = () => {
    const indices = selectedRows();
    if (indices.length === 0) return;
    const rows = sortedRows();
    const picked = indices.map((i) => rows[i]).filter((r): r is string[] => Boolean(r));
    if (picked.length === 0) return;
    const md = formatSelectedRowsMarkdown(parsed().headers, picked, props.title || props.path);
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
        <View style={{ padding: 14 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "(空数据表)" : "(Empty table)"}</Text>
        </View>
      </If>

      <If when={parsed().totalCols > 0 && viewMode() === "table"}>
        <DataTable<string[]>
          testID="artifact-bio-data-table"
          columns={columns()} data={sortedRows()}
          rowHeight={28} headerHeight={30} stripe={true} rowHeader={true} rowSelectable={true} resizableColumns={true}
          sort={sort()} onSortChange={(e) => { sort.set(e.sort); selectedRows.set([]); }} onRowPress={(e) => toggleRowSelection(e.row)}
          fontSize={11.5} style={{ width: "100%", height: tableHeight() }}
        />
      </If>

      <If when={parsed().totalCols > 0 && viewMode() === "plot"}>
        <View testID="artifact-table-plot-panel" style={{ padding: 12, gap: 6, backgroundColor: palette().stageCard }}>
          <Text testID="artifact-table-plot-title" style={{ fontSize: 11.5, fontWeight: "600", color: palette().ink }}>{`${plotSpec().xLabel} vs ${plotSpec().yLabel}`}</Text>
          <If when={(plotSpec().kind === "volcano" || plotSpec().kind === "scatter") && Boolean(plotSpec().points?.length)}>
            <Plot
              testID="artifact-table-scatter-plot"
              data={plotSpec().points ?? []} x="x" y="y"
              xScale={{ type: "linear" }} yScale={{ type: "linear" }}
              colorScale={{ type: "ordinal", domain: ["up", "down", "ns", "pt"], range: [palette().chartSeries[3], palette().chartSeries[1], palette().inkSubtle, palette().primary] }}
              style={{ height: Math.max(200, tableHeight() - 36) }}
            >
              <Grid ticks={4} style={{ stroke: palette().border }} />
              <PlotAxis placement="bottom" ticks={5} labelStyle={{ fontSize: 10, color: palette().inkSubtle }} />
              <PlotAxis placement="left" ticks={5} labelStyle={{ fontSize: 10, color: palette().inkSubtle }} />
              <Dot value="y" r={3} color="group" />
            </Plot>
          </If>
          <If when={plotSpec().kind === "histogram" && Boolean(plotSpec().bins?.length)}>
            <Plot testID="artifact-table-hist-plot" data={plotSpec().bins ?? []} y="count" xScale={{ type: "band", paddingInner: 0.18 }} yScale={{ type: "linear" }} style={{ height: Math.max(200, tableHeight() - 36) }}>
              <Grid ticks={4} style={{ stroke: palette().border }} />
              <PlotAxis placement="bottom" ticks={6} format={(_, i) => plotSpec().bins?.[i]?.label ?? ""} labelStyle={{ fontSize: 10, color: palette().inkSubtle }} />
              <PlotAxis placement="left" ticks={4} labelStyle={{ fontSize: 10, color: palette().inkSubtle }} />
              <Bar value="count" cornerRadii={3} style={{ fill: palette().primary }} />
            </Plot>
          </If>
        </View>
      </If>
    </View>
  );
}
