import { pathBasename } from "../lib/format";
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

function extractBasename(pathOrTitle: string): string {
  const cleaned = pathOrTitle.trim().split(/[?#]/, 1)[0] ?? "";
  return pathBasename(cleaned, { stripTrailing: false, fallback: "empty" });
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

export {
  formatJsonContent,
  parseDelimitedTable,
  wrapCodeAsMarkdownFence,
  type ParsedDelimitedTable,
} from "./artifact-table-format";
export { buildSandboxedHtmlPreview as buildHtmlPreviewDocument } from "../screens/literature/reader-continuous-pdf";
