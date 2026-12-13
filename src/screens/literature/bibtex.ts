import type {
  LiteratureCitation,
  LiteratureRecord,
  LiteratureTranslationTerm,
} from "../../client";

export function hasValidPaperYear(year: number | undefined | null): year is number {
  return typeof year === "number" && Number.isFinite(year) && year > 0;
}

export function formatPaperYear(year: number | undefined | null): string {
  return hasValidPaperYear(year) ? String(year) : "—";
}

function sanitizeYearDigits(year: number | string | undefined): string {
  if (typeof year === "number" && (!Number.isFinite(year) || year <= 0)) return "";
  const digits = String(year ?? "").replace(/[^0-9]/g, "");
  return Number(digits) > 0 ? digits : "";
}

function sanitizeBibTeXKey(record: LiteratureRecord): string {
  const firstAuthor = (record.authors.split(",")[0] ?? "paper")
    .trim()
    .split(/\s+/)[0]
    ?.replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase() || "paper";
  const firstWord = (record.title.split(/\s+/).find((w) => w.length > 3) ?? "work")
    .replace(/[^A-Za-z0-9]/g, "")
    .toLowerCase() || "work";
  const safeYear = sanitizeYearDigits(record.year) || "nd";
  return `${firstAuthor}${safeYear}${firstWord}`;
}

function escapeBib(value: string): string {
  return value
    .replace(/\0/g, "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(/[\\{}%&#_$^~]/g, (ch) => {
      if (ch === "\\") return "\\textbackslash{}";
      if (ch === "^") return "\\textasciicircum{}";
      if (ch === "~") return "\\textasciitilde{}";
      return `\\${ch}`;
    })
    .trim();
}

function escapeBibIdentifier(value: string): string {
  return value
    .replace(/\0/g, "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .replace(/[\\{}%]/g, (ch) => `\\${ch}`)
    .trim();
}

function sanitizeRisLine(value: string): string {
  return value
    .replace(/\0/g, "")
    .replace(/[\r\n\u2028\u2029]+/g, " ")
    .trim();
}

/**
 * Formats a single `LiteratureRecord` as a standard BibTeX `@article{...}` entry.
 */
export function formatBibTeX(record: LiteratureRecord): string {
  const key = sanitizeBibTeXKey(record);
  const lines = [
    `@article{${key},`,
    `  title = {${escapeBib(record.title)}},`,
    `  author = {${escapeBib(record.authors)}},`,
    `  journal = {${escapeBib(record.journal)}},`,
    `  year = {${sanitizeYearDigits(record.year)}},`,
  ];
  if (record.doi.trim()) {
    lines.push(`  doi = {${escapeBibIdentifier(record.doi)}},`);
  }
  if (record.url?.trim()) {
    lines.push(`  url = {${escapeBibIdentifier(record.url)}},`);
  }
  lines.push("}");
  return lines.join("\n");
}

export function formatBibTeXBatch(records: readonly LiteratureRecord[]): string {
  return records.map(formatBibTeX).join("\n\n");
}

/**
 * Formats a single `LiteratureRecord` as a standard RIS citation block.
 */
export function formatRIS(record: LiteratureRecord): string {
  const authors = record.authors
    .split(/,|;|\band\b/i)
    .map((a) => sanitizeRisLine(a))
    .filter(Boolean);
  const lines = [
    "TY  - JOUR",
    `TI  - ${sanitizeRisLine(record.title)}`,
    ...authors.map((a) => `AU  - ${a}`),
    `JO  - ${sanitizeRisLine(record.journal)}`,
    `PY  - ${sanitizeYearDigits(record.year)}`,
  ];
  if (record.doi.trim()) lines.push(`DO  - ${sanitizeRisLine(record.doi)}`);
  if (record.abstractEn.trim()) lines.push(`AB  - ${sanitizeRisLine(record.abstractEn)}`);
  if (record.category?.trim()) lines.push(`KW  - ${sanitizeRisLine(record.category)}`);
  lines.push("ER  - ");
  return lines.join("\n");
}

export function formatRISBatch(records: readonly LiteratureRecord[]): string {
  return records.map(formatRIS).join("\n\n");
}

export interface FormattedImportError {
  readonly summary: string;
  readonly detail?: string;
}

/**
 * Error-code-aware import error formatter. Never swallows underlying host errors.
 */
export function formatImportError(err: unknown, zh: boolean): FormattedImportError {
  const errObj = err as { code?: unknown; message?: unknown } | null;
  const code = typeof errObj?.code === "string" ? errObj.code : undefined;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === "string"
        ? errObj.message
        : typeof err === "string"
          ? err
          : "";
  const cleanMsg = rawMessage.trim();
  const detail = [code, cleanMsg].filter(Boolean).join(" · ") || undefined;

  switch (code) {
    case "IMPORT_COUNT_LIMIT":
      return {
        summary: zh ? "每次最多导入 256 个 PDF，请分批导入。" : "Import up to 256 PDFs at a time.",
        detail,
      };
    case "IMPORT_BYTES_LIMIT":
      return {
        summary: zh ? "每次导入总量不能超过 256 MiB，请分批导入。" : "Import up to 256 MiB at a time.",
        detail,
      };
    case "IMPORT_CATEGORY_LIMIT":
      return {
        summary: zh ? "分类名称最多 128 个字符，请缩短后重试。" : "Use up to 128 characters for the category.",
        detail,
      };
    case "IMPORT_FILE_TOO_LARGE":
      return {
        summary: zh
          ? "单个 PDF 超过 128 MiB 上限，请压缩后再导入。"
          : "A single PDF exceeds the 128 MiB limit. Compress it and try again.",
        detail,
      };
    case "PERMISSION_DENIED":
    case "EPERM":
    case "EACCES":
      return {
        summary: zh
          ? "无法读取所选目录（权限被拒绝）。请前往 macOS「系统设置 → 隐私与安全性 → 文件与文件夹」为应用授权下载/文稿目录，或将 PDF 移至工作区内重试。"
          : "Permission denied reading the selected folder. Grant folder access in macOS System Settings → Privacy & Security → Files and Folders, or move the PDF into your workspace.",
        detail,
      };
    case "FILE_NOT_FOUND":
    case "ENOENT":
      return {
        summary: zh
          ? "找不到指定的 PDF 文件，可能已被移动、重命名或删除。"
          : "The selected PDF file was not found; it may have been moved or renamed.",
        detail,
      };
    case "PDF_PARSE_FAILED":
      return {
        summary: zh
          ? "PDF 内容解析失败，请确认文件未损坏且未设置打开密码。"
          : "Failed to parse the PDF. Check that it is not corrupted or password-protected.",
        detail,
      };
    case "METHOD_NOT_FOUND":
    case "UNSUPPORTED_METHOD":
      return {
        summary: zh
          ? "当前后台宿主版本较旧，尚未支持本地 PDF 导入接口，请更新并重启后台宿主。"
          : "The running host backend is outdated and does not support local PDF import. Update and restart the host.",
        detail,
      };
    default:
      break;
  }

  if (/EPERM|EACCES|permission denied|operation not permitted/i.test(cleanMsg)) {
    return {
      summary: zh
        ? "无法读取所选文件（权限被拒绝）。请前往 macOS「系统设置 → 隐私与安全性 → 文件与文件夹」授权下载目录后重试。"
        : "Permission denied. Grant access in macOS System Settings → Privacy & Security → Files and Folders.",
      detail,
    };
  }
  if (/ENOENT|no such file|not found/i.test(cleanMsg)) {
    return {
      summary: zh
        ? "找不到所选 PDF 文件，请核对路径是否有效。"
        : "Selected PDF file was not found. Check the file path.",
      detail,
    };
  }
  if (/timeout/i.test(cleanMsg)) {
    return {
      summary: zh
        ? "本地 PDF 导入处理超时（文件较大或元信息核验耗时较长），请重试或分批导入。"
        : "Local PDF import timed out. Retry or import in smaller batches.",
      detail,
    };
  }
  if (/METHOD_NOT_FOUND|method not found/i.test(cleanMsg)) {
    return {
      summary: zh
        ? "当前后台宿主版本较旧，不支持本地 PDF 导入，请更新后台宿主。"
        : "Host backend is outdated and does not support local PDF import.",
      detail,
    };
  }

  return {
    summary: zh
      ? "导入未能完成，请查看下方具体原因后重试。"
      : "Import did not complete. Check the reason below and try again.",
    detail,
  };
}

/**
 * Normalizes legacy string citations and structured S3-28a citations into a single shape.
 */
export function normalizeCitations(
  raw: readonly (string | LiteratureCitation)[] | undefined,
): LiteratureCitation[] {
  if (!Array.isArray(raw)) return [];
  const out: LiteratureCitation[] = [];
  for (const item of raw) {
    if (typeof item === "string") {
      const label = item.trim();
      if (!label) continue;
      const pageMatch = /\bp\.?\s*(\d+)\b/i.exec(label);
      out.push({
        label,
        ...(pageMatch ? { page: Number(pageMatch[1]) } : {}),
      });
    } else if (item && typeof item === "object" && typeof item.label === "string") {
      out.push({
        label: item.label.trim() || (item.page ? `p.${item.page}` : "Citation"),
        ...(typeof item.page === "number" && item.page > 0 ? { page: item.page } : {}),
        ...(typeof item.snippet === "string" && item.snippet.trim()
          ? { snippet: item.snippet.trim() }
          : {}),
      });
    }
  }
  return out;
}

/**
 * Normalizes terminology entries returned by `literature.translateSelection`.
 */
export function normalizeTerms(raw: unknown): LiteratureTranslationTerm[] {
  if (!Array.isArray(raw)) return [];
  const out: LiteratureTranslationTerm[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const source =
      typeof obj.source === "string"
        ? obj.source.trim()
        : typeof obj.term === "string"
          ? obj.term.trim()
          : "";
    const target =
      typeof obj.target === "string"
        ? obj.target.trim()
        : typeof obj.meaning === "string"
          ? obj.meaning.trim()
          : typeof obj.translation === "string"
            ? obj.translation.trim()
            : "";
    const note = typeof obj.note === "string" && obj.note.trim() ? obj.note.trim() : undefined;
    if (source && target) {
      out.push({ source, target, ...(note ? { note } : {}) });
    }
  }
  return out;
}
