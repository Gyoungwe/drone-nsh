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

interface CodeExtMeta {
  readonly language: string;
  readonly labelZh: string;
  readonly labelEn: string;
}

const CODE_EXTENSIONS: Readonly<Record<string, CodeExtMeta>> = {
  py: { language: "python", labelZh: "Python", labelEn: "Python" },
  r: { language: "r", labelZh: "R 脚本", labelEn: "R" },
  ts: { language: "typescript", labelZh: "TypeScript", labelEn: "TypeScript" },
  tsx: { language: "tsx", labelZh: "TSX", labelEn: "TSX" },
  js: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  jsx: { language: "jsx", labelZh: "JSX", labelEn: "JSX" },
  mjs: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  cjs: { language: "javascript", labelZh: "JavaScript", labelEn: "JavaScript" },
  sh: { language: "bash", labelZh: "Shell", labelEn: "Shell" },
  bash: { language: "bash", labelZh: "Bash", labelEn: "Bash" },
  zsh: { language: "bash", labelZh: "Zsh", labelEn: "Zsh" },
  sql: { language: "sql", labelZh: "SQL", labelEn: "SQL" },
  yaml: { language: "yaml", labelZh: "YAML", labelEn: "YAML" },
  yml: { language: "yaml", labelZh: "YAML", labelEn: "YAML" },
  toml: { language: "toml", labelZh: "TOML", labelEn: "TOML" },
  xml: { language: "xml", labelZh: "XML", labelEn: "XML" },
  css: { language: "css", labelZh: "CSS", labelEn: "CSS" },
  rs: { language: "rust", labelZh: "Rust", labelEn: "Rust" },
  go: { language: "go", labelZh: "Go", labelEn: "Go" },
  nf: { language: "groovy", labelZh: "Nextflow", labelEn: "Nextflow" },
  smk: { language: "python", labelZh: "Snakemake", labelEn: "Snakemake" },
  dockerfile: { language: "dockerfile", labelZh: "Dockerfile", labelEn: "Dockerfile" },
  ini: { language: "ini", labelZh: "INI 配置", labelEn: "INI" },
  cfg: { language: "ini", labelZh: "配置文件", labelEn: "Config" },
  tex: { language: "latex", labelZh: "LaTeX", labelEn: "LaTeX" },
  bib: { language: "bibtex", labelZh: "BibTeX", labelEn: "BibTeX" },
};

const IMAGE_EXTENSIONS: Readonly<Record<string, { labelZh: string; labelEn: string }>> = {
  png: { labelZh: "PNG 图片", labelEn: "PNG Image" },
  jpg: { labelZh: "JPG 图片", labelEn: "JPG Image" },
  jpeg: { labelZh: "JPEG 图片", labelEn: "JPEG Image" },
  webp: { labelZh: "WebP 图片", labelEn: "WebP Image" },
  gif: { labelZh: "GIF 图片", labelEn: "GIF Image" },
  bmp: { labelZh: "BMP 图片", labelEn: "BMP Image" },
};

interface BinaryExtMeta {
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descriptionZh: string;
  readonly descriptionEn: string;
}

const BINARY_EXTENSIONS: Readonly<Record<string, BinaryExtMeta>> = {
  docx: {
    labelZh: "DOCX 文档",
    labelEn: "DOCX Document",
    descriptionZh: "Microsoft Word 富文本文档，可使用系统默认办公软件打开编辑。",
    descriptionEn: "Word document. Open with your system default office application.",
  },
  xlsx: {
    labelZh: "XLSX 表格",
    labelEn: "XLSX Spreadsheet",
    descriptionZh: "Excel 多工作表数据文件，可使用 Excel / Numbers / WPS 打开查看完整工作簿。",
    descriptionEn: "Excel workbook. Open with your system spreadsheet application.",
  },
  xls: {
    labelZh: "XLS 表格",
    labelEn: "XLS Spreadsheet",
    descriptionZh: "Excel 数据文件，可使用系统默认表格软件打开查看。",
    descriptionEn: "Legacy Excel spreadsheet. Open with your system spreadsheet application.",
  },
  pptx: {
    labelZh: "PPTX 演示文稿",
    labelEn: "PPTX Presentation",
    descriptionZh: "幻灯片演示文稿，可使用 PowerPoint / Keynote 打开播放或编辑。",
    descriptionEn: "Presentation deck. Open with PowerPoint or Keynote.",
  },
  h5ad: {
    labelZh: "H5AD 单细胞数据",
    labelEn: "AnnData (H5AD)",
    descriptionZh: "HDF5 封装的单细胞转录组 AnnData 二进制矩阵，适合在 Python (scanpy/anndata) 中分析。",
    descriptionEn: "HDF5 AnnData single-cell dataset for Python (scanpy / anndata).",
  },
  rds: {
    labelZh: "RDS 数据对象",
    labelEn: "R Data (RDS)",
    descriptionZh: "R 语言单对象序列化二进制文件（如 Seurat/SingleCellExperiment），可用 readRDS() 加载。",
    descriptionEn: "Serialized R object (e.g. Seurat). Load in R via readRDS().",
  },
  rda: {
    labelZh: "RDA 数据集",
    labelEn: "R Data (RDA)",
    descriptionZh: "R 语言工作区数据归档文件，可用 load() 在 R 环境中读取。",
    descriptionEn: "R workspace archive. Load in R via load().",
  },
  bam: {
    labelZh: "BAM 比对文件",
    labelEn: "BAM Alignment",
    descriptionZh: "二进制压缩序列比对文件，可使用 IGV 或 samtools 查看。",
    descriptionEn: "Binary sequence alignment file. Inspect with IGV or samtools.",
  },
  cram: {
    labelZh: "CRAM 比对文件",
    labelEn: "CRAM Alignment",
    descriptionZh: "基于参考基因组的压缩比对文件，可使用 IGV 或 samtools 查看。",
    descriptionEn: "Reference-compressed alignment file. Inspect with IGV or samtools.",
  },
  gz: {
    labelZh: "GZ 压缩文件",
    labelEn: "Gzip Archive",
    descriptionZh: "Gzip 压缩二进制文件，可使用系统归档工具或命令行解压查看。",
    descriptionEn: "Gzip compressed archive. Open with your system archive utility.",
  },
  zip: {
    labelZh: "ZIP 压缩包",
    labelEn: "ZIP Archive",
    descriptionZh: "ZIP 归档压缩包，可点击系统打开直接解压或浏览内容。",
    descriptionEn: "ZIP archive. Open with your system archive utility.",
  },
  tar: {
    labelZh: "TAR 归档包",
    labelEn: "TAR Archive",
    descriptionZh: "TAR 打包归档文件，可使用系统归档工具打开。",
    descriptionEn: "TAR archive. Open with your system archive utility.",
  },
  parquet: {
    labelZh: "Parquet 数据表",
    labelEn: "Parquet Table",
    descriptionZh: "Apache Parquet 列式二进制数据表，适合 DuckDB / Pandas / Polars 读取。",
    descriptionEn: "Columnar Apache Parquet table for DuckDB, Pandas, or Polars.",
  },
  feather: {
    labelZh: "Feather 数据表",
    labelEn: "Feather Table",
    descriptionZh: "Apache Arrow Feather 高速列式数据表，适合 Python / R 跨语言读取。",
    descriptionEn: "Apache Arrow Feather binary table for Python or R.",
  },
  npy: {
    labelZh: "NPY 数组",
    labelEn: "NumPy Array",
    descriptionZh: "NumPy 二进制多维数组文件，可用 numpy.load() 读取。",
    descriptionEn: "NumPy binary array. Load in Python via numpy.load().",
  },
  npz: {
    labelZh: "NPZ 数组包",
    labelEn: "NumPy Archive",
    descriptionZh: "NumPy 压缩多数组归档文件，可用 numpy.load() 读取。",
    descriptionEn: "Compressed NumPy multi-array archive. Load via numpy.load().",
  },
};

const SPECIAL_TEXT_EXTENSIONS: Readonly<Record<string, { labelZh: string; labelEn: string }>> = {
  txt: { labelZh: "纯文本", labelEn: "Plain Text" },
  log: { labelZh: "日志文件", labelEn: "Log" },
  vcf: { labelZh: "VCF 变异记录", labelEn: "VCF" },
  bed: { labelZh: "BED 区间", labelEn: "BED" },
  gtf: { labelZh: "GTF 注释", labelEn: "GTF" },
  gff: { labelZh: "GFF 注释", labelEn: "GFF" },
  fa: { labelZh: "FASTA 序列", labelEn: "FASTA" },
  fasta: { labelZh: "FASTA 序列", labelEn: "FASTA" },
  fq: { labelZh: "FASTQ 测序", labelEn: "FASTQ" },
};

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

  // 1. Markdown
  if (ext === "md" || ext === "markdown" || ext === "mdx") {
    return {
      kind: "markdown",
      ext,
      language: "markdown",
      labelZh: "Markdown",
      labelEn: "Markdown",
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

  // 3. JSON / JSONL
  if (ext === "json" || ext === "jsonl") {
    return {
      kind: "json",
      ext,
      language: "json",
      isJsonl: ext === "jsonl",
      labelZh: ext === "jsonl" ? "JSONL" : "JSON",
      labelEn: ext === "jsonl" ? "JSONL" : "JSON",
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

/**
 * Wraps raw SVG markup into a clean standalone HTML document for sandboxed WebView preview.
 */
export function buildHtmlPreviewDocument(rawContent: string, isSvg = false): string {
  if (!isSvg) return rawContent;
  return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:12px;background:#ffffff;display:flex;justify-content:center;align-items:flex-start;box-sizing:border-box;}svg{max-width:100%;height:auto;}</style></head><body>${rawContent}</body></html>`;
}
