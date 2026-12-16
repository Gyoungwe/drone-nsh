import {
  BINARY_EXTENSIONS,
  CODE_EXTENSIONS,
  IMAGE_EXTENSIONS,
  SPECIAL_TEXT_EXTENSIONS,
} from "./artifact-format-registry";

export type ArtifactFormatKind =
  | "markdown"
  | "table"
  | "json"
  | "code"
  | "image"
  | "pdf"
  | "html"
  | "binary"
  | "text";

export interface ArtifactFormatInfo {
  readonly kind: ArtifactFormatKind;
  /** Lowercased file extension without leading dot (empty string when absent). */
  readonly ext: string;
  /** Syntax highlight language identifier for fenced code blocks. */
  readonly language?: string;
  /** Delimiter for tabular formats. */
  readonly delimiter?: "," | "\t";
  /** True for `.jsonl` line-delimited JSON. */
  readonly isJsonl?: boolean;
  /** True for `.svg` vector graphics. */
  readonly isSvg?: boolean;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descriptionZh?: string;
  readonly descriptionEn?: string;
  /** True for binary/media formats that should NOT be read as UTF-8 text via workspace.readFile. */
  readonly skipTextRead: boolean;
  /** True when the preview supports switching between Rendered and Source views. */
  readonly supportsSourceToggle: boolean;
}

export interface ParsedDelimitedTable {
  readonly headers: string[];
  readonly rows: string[][];
  readonly totalRows: number;
  readonly totalCols: number;
  readonly truncated: boolean;
}

function extractBasename(pathOrTitle: string): string {
  const cleaned = pathOrTitle.trim().split(/[?#]/, 1)[0] ?? "";
  const slashIdx = Math.max(cleaned.lastIndexOf("/"), cleaned.lastIndexOf("\\"));
  return slashIdx >= 0 ? cleaned.slice(slashIdx + 1) : cleaned;
}

function extractExtension(basename: string): string {
  const dotIdx = basename.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx === basename.length - 1) return "";
  return basename.slice(dotIdx + 1).toLowerCase();
}

/**
 * Classifies a file path or filename into a research-workbench preview format.
 */
export function detectArtifactFormat(pathOrTitle: string): ArtifactFormatInfo {
  const trimmed = pathOrTitle.trim();
  if (/^drone-html:/i.test(trimmed)) {
    return {
      kind: "html",
      ext: "html",
      language: "html",
      isSvg: false,
      labelZh: "HTML 页面",
      labelEn: "HTML",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }
  const dataImgMatch = trimmed.match(/^data:image\/([a-z0-9+.-]+)/i);
  if (dataImgMatch) {
    const sub = (dataImgMatch[1] ?? "png").toLowerCase();
    const mappedExt = sub === "jpeg" ? "jpg" : sub;
    const meta = IMAGE_EXTENSIONS[mappedExt] ?? IMAGE_EXTENSIONS.png!;
    return {
      kind: "image",
      ext: mappedExt,
      labelZh: meta.labelZh,
      labelEn: meta.labelEn,
      skipTextRead: true,
      supportsSourceToggle: false,
    };
  }

  const basename = extractBasename(trimmed);
  const lowerBase = basename.toLowerCase();
  if (lowerBase === "dockerfile") {
    return {
      kind: "code",
      ext: "dockerfile",
      language: "dockerfile",
      labelZh: "Dockerfile",
      labelEn: "Dockerfile",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }
  if (lowerBase === "snakefile") {
    return {
      kind: "code",
      ext: "smk",
      language: "python",
      labelZh: "Snakemake",
      labelEn: "Snakemake",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  const ext = extractExtension(basename);

  // 1. Markdown & computational notebooks (R Markdown / Quarto)
  if (ext === "md" || ext === "markdown" || ext === "mdx" || ext === "rmd" || ext === "qmd") {
    const label = ext === "rmd" ? "R Markdown" : ext === "qmd" ? "Quarto" : "Markdown";
    return {
      kind: "markdown",
      ext,
      language: "markdown",
      labelZh: label,
      labelEn: label,
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  // 2. Delimited tables
  if (ext === "csv") {
    return {
      kind: "table",
      ext,
      delimiter: ",",
      labelZh: "CSV 表格",
      labelEn: "CSV Table",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }
  if (ext === "tsv" || ext === "tab") {
    return {
      kind: "table",
      ext,
      delimiter: "\t",
      labelZh: "TSV 表格",
      labelEn: "TSV Table",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  // 3. JSON / JSONL / Jupyter Notebook
  if (ext === "json" || ext === "jsonl" || ext === "ipynb") {
    const label = ext === "jsonl" ? "JSONL" : ext === "ipynb" ? "Jupyter Notebook" : "JSON";
    return {
      kind: "json",
      ext,
      language: "json",
      isJsonl: ext === "jsonl",
      labelZh: label,
      labelEn: label,
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  // 4. Code & config & TeX
  const codeMeta = CODE_EXTENSIONS[ext];
  if (codeMeta) {
    return {
      kind: "code",
      ext,
      language: codeMeta.language,
      labelZh: codeMeta.labelZh,
      labelEn: codeMeta.labelEn,
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  // 5. Images
  const imageMeta = IMAGE_EXTENSIONS[ext];
  if (imageMeta) {
    return {
      kind: "image",
      ext,
      labelZh: imageMeta.labelZh,
      labelEn: imageMeta.labelEn,
      skipTextRead: true,
      supportsSourceToggle: false,
    };
  }

  // 6. PDF
  if (ext === "pdf") {
    return {
      kind: "pdf",
      ext,
      labelZh: "PDF 文档",
      labelEn: "PDF",
      descriptionZh: "便携式文档格式，支持内嵌逐页浏览或一键使用系统预览打开。",
      descriptionEn: "Portable Document Format. Preview inline or open with your system viewer.",
      skipTextRead: true,
      supportsSourceToggle: false,
    };
  }

  // 7. HTML / SVG
  if (ext === "html" || ext === "htm" || ext === "svg") {
    const isSvg = ext === "svg";
    return {
      kind: "html",
      ext,
      language: isSvg ? "xml" : "html",
      isSvg,
      labelZh: isSvg ? "SVG 矢量图" : "HTML 页面",
      labelEn: isSvg ? "SVG" : "HTML",
      skipTextRead: false,
      supportsSourceToggle: true,
    };
  }

  // 8. Binary scientific / office formats
  const binaryMeta = BINARY_EXTENSIONS[ext];
  if (binaryMeta) {
    return {
      kind: "binary",
      ext,
      labelZh: binaryMeta.labelZh,
      labelEn: binaryMeta.labelEn,
      descriptionZh: binaryMeta.descriptionZh,
      descriptionEn: binaryMeta.descriptionEn,
      skipTextRead: true,
      supportsSourceToggle: false,
    };
  }

  // 9. Plain text & bioinformatics text formats
  const textMeta = SPECIAL_TEXT_EXTENSIONS[ext];
  return {
    kind: "text",
    ext,
    labelZh: textMeta?.labelZh ?? (ext ? ext.toUpperCase() : "纯文本"),
    labelEn: textMeta?.labelEn ?? (ext ? ext.toUpperCase() : "Plain Text"),
    skipTextRead: false,
    supportsSourceToggle: false,
  };
}

const MAX_TABLE_SCAN_CHARS = 2_000_000;

/**
 * RFC 4180 compliant delimited table parser (CSV / TSV) with row and column caps
 * to keep large scientific matrices responsive without crashing.
 */
export function parseDelimitedTable(
  content: string,
  delimiter: "," | "\t",
  maxRows = 150,
  maxCols = 24,
): ParsedDelimitedTable {
  if (!content) {
    return { headers: [], rows: [], totalRows: 0, totalCols: 0, truncated: false };
  }

  const safeMaxRows = Math.max(0, Math.floor(maxRows));
  const safeMaxCols = Math.max(1, Math.floor(maxCols));

  let input = content.charCodeAt(0) === 0xfeff ? content.slice(1) : content;
  let charTruncated = false;
  if (input.length > MAX_TABLE_SCAN_CHARS) {
    input = input.slice(0, MAX_TABLE_SCAN_CHARS);
    charTruncated = true;
  }

  let headers: string[] | null = null;
  const rows: string[][] = [];
  let totalRows = 0;
  let totalCols = 0;

  let currentRow: string[] = [];
  let field = "";
  let inQuotes = false;
  let fieldStarted = false;

  const commitRow = () => {
    currentRow.push(field);
    field = "";
    fieldStarted = false;

    // Ignore trailing completely empty line
    if (currentRow.length === 1 && currentRow[0] === "" && headers !== null) {
      currentRow = [];
      return;
    }

    if (currentRow.length > totalCols) {
      totalCols = currentRow.length;
    }

    if (headers === null) {
      if (currentRow.length === 1 && currentRow[0] === "") {
        currentRow = [];
        return;
      }
      headers = currentRow.slice(0, safeMaxCols);
    } else {
      totalRows += 1;
      if (rows.length < safeMaxRows) {
        rows.push(currentRow.slice(0, safeMaxCols));
      }
    }
    currentRow = [];
  };

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < input.length && input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
    } else if (ch === delimiter) {
      currentRow.push(field);
      field = "";
      fieldStarted = false;
    } else if (ch === "\r") {
      if (i + 1 < input.length && input[i + 1] === "\n") {
        i += 1;
      }
      commitRow();
    } else if (ch === "\n") {
      commitRow();
    } else {
      field += ch;
      fieldStarted = true;
    }
  }

  // Flush final row if there is any remaining field or buffered cells
  if (field.length > 0 || currentRow.length > 0 || fieldStarted) {
    commitRow();
  }

  const finalHeaders = headers ?? [];
  const truncated = charTruncated || totalRows > safeMaxRows || totalCols > safeMaxCols;

  return {
    headers: finalHeaders,
    rows,
    totalRows,
    totalCols,
    truncated,
  };
}

/**
 * Pretty-prints JSON or JSONL content without throwing on malformed input.
 */
export function formatJsonContent(
  content: string,
  isJsonl = false,
): { readonly formatted: string; readonly valid: boolean } {
  if (!content.trim()) {
    return { formatted: content, valid: true };
  }

  if (!isJsonl) {
    try {
      return { formatted: JSON.stringify(JSON.parse(content), null, 2), valid: true };
    } catch {
      return { formatted: content, valid: false };
    }
  }

  const lines = content.split(/\r?\n/);
  const maxPrettyLines = 200;
  let allValid = true;
  const out: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i] ?? "";
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (out.length >= maxPrettyLines) {
      out.push(`// ... (${lines.length - i} more lines omitted from pretty view)`);
      break;
    }
    try {
      out.push(JSON.stringify(JSON.parse(trimmed), null, 2));
    } catch {
      allValid = false;
      out.push(raw);
    }
  }

  return { formatted: out.join("\n\n"), valid: allValid };
}

/**
 * Wraps source code inside a safe Markdown fenced code block whose backtick
 * fence length is strictly longer than any backtick sequence inside `code`.
 */
export function wrapCodeAsMarkdownFence(code: string, language = ""): string {
  let maxBackticks = 0;
  let run = 0;
  for (let i = 0; i < code.length; i += 1) {
    if (code[i] === "`") {
      run += 1;
      if (run > maxBackticks) maxBackticks = run;
    } else {
      run = 0;
    }
  }
  const fence = "`".repeat(Math.max(3, maxBackticks + 1));
  const lang = language.trim().replace(/[^a-zA-Z0-9_+-]/g, "");
  return `${fence}${lang}\n${code}\n${fence}`;
}

export { buildSandboxedHtmlPreview as buildHtmlPreviewDocument } from "../screens/literature/reader-continuous-pdf";
