/**
 * Pure formatting & extraction utilities for local file attachments
 * (abbreviated hyperlink labels, drag-and-drop / paste path extraction,
 * and user-bubble attachment parsing).
 */

import { formatBytes, pathBasename } from "../../lib/format";
import { splitGraphemes } from "../../primitives/graphemes";

const COMMON_FILE_EXTENSIONS =
  "png|jpe?g|webp|gif|bmp|svg|tiff?|heic|ico|avif|" +
  "pdf|docx?|xlsx?|pptx?|csv|tsv|txt|md|markdown|json|jsonl|yaml|yml|toml|xml|html?|rtf|odt|ods|odp|" +
  "py|r|rmd|ipynb|ts|tsx|js|jsx|mjs|cjs|sh|bash|zsh|rs|go|java|kt|swift|c|cc|cpp|h|hpp|sql|tex|bib|" +
  "zip|tar|gz|tgz|bz2|xz|7z|rar|" +
  "fastq|fasta|fa|fq|bam|sam|cram|vcf|bcf|bed|gtf|gff3?|h5ad|h5|hdf5|rds|rdata|loom|mtx|parquet|feather|" +
  "mp3|wav|m4a|flac|mp4|mov|webm|mkv";

const FILE_URI_RE = /file:\/\/[^\s"'<>]+/gi;

// Matches quoted or unquoted absolute local paths (Unix / macOS / ~ / Windows) ending with a known file extension.
// Supports macOS Finder shell-escaped spaces (`\ `) as well as spaces inside quoted paths.
const QUOTED_LOCAL_PATH_RE = new RegExp(
  `(["'])((?:\\/(?:Users|var|tmp|private|Volumes|opt|home|mnt|media|Desktop|Documents|Downloads)\\/|~\\/)[^"'\\r\\n]+?\\.(?:${COMMON_FILE_EXTENSIONS}))\\1`,
  "gi",
);

const UNQUOTED_LOCAL_PATH_RE = new RegExp(
  `(?<![\\w/.-])((?:\\/(?:Users|var|tmp|private|Volumes|opt|home|mnt|media)\\/|~\\/)(?:\\\\[^\\r\\n]|[^\\s"'<>\\r\\n])+?\\.(?:${COMMON_FILE_EXTENSIONS}))(?=[\\s,;)\\]>"'\\r\\n]|$)`,
  "gi",
);

const ATTACHMENTS_BLOCK_PREFIX = "[Attachments:";
const ATTACHMENT_PATH_PREFIX_RE = /^(?:file:\/\/|\/|~[\\/]|[A-Za-z]:[\\/])/i;

/**
 * Pure O(N) linear scanner for a trailing `[Attachments: ...]` line.
 * Avoids polynomial regex backtracking on repeated newlines or spaces.
 */
function extractTrailingAttachmentsBlock(
  content: string,
): { readonly body: string; readonly payload: string } | null {
  let end = content.length;
  while (end > 0) {
    const ch = content.charCodeAt(end - 1);
    if (ch === 32 || ch === 9 || ch === 10 || ch === 13) end -= 1;
    else break;
  }
  if (end === 0 || content[end - 1] !== "]") return null;

  const lastNewline = content.lastIndexOf("\n", end - 1);
  const lineStart = lastNewline + 1;
  if (!content.startsWith(ATTACHMENTS_BLOCK_PREFIX, lineStart)) return null;

  const payloadStart = lineStart + ATTACHMENTS_BLOCK_PREFIX.length;
  const payloadEnd = end - 1;
  if (payloadEnd <= payloadStart) return null;

  const payload = content.slice(payloadStart, payloadEnd);
  if (payload.includes("\r") || payload.includes("\n")) return null;
  if (payload.trim().length === 0) return null;

  let bodyEnd = lineStart;
  while (bodyEnd > 0 && (content[bodyEnd - 1] === "\n" || content[bodyEnd - 1] === "\r")) {
    bodyEnd -= 1;
  }
  return {
    body: content.slice(0, bodyEnd).trimEnd(),
    payload,
  };
}

/** Returns the final path segment (basename) for Unix or Windows paths. */
export const fileBasename = pathBasename;

/**
 * Decodes a `file://` URI or shell-escaped local path into a clean absolute filesystem path.
 */
export function decodeFileUri(uriOrPath: string): string {
  let raw = uriOrPath.trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"')) ||
    (raw.startsWith("'") && raw.endsWith("'"))
  ) {
    raw = raw.slice(1, -1).trim();
  }
  if (/^file:\/\//i.test(raw)) {
    let body = raw.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
    try {
      body = decodeURIComponent(body);
    } catch {
      // Keep raw body if malformed percent-encoding.
    }
    // Windows file:///C:/... -> C:/...
    if (/^\/[A-Za-z]:[\\/]/.test(body)) {
      body = body.slice(1);
    }
    return body;
  }
  // Unescape common macOS Finder drag-escaped characters (`\ `, `\(`, `\)`, `\&`, `\'`).
  if (raw.includes("\\")) {
    raw = raw.replace(/\\([ ()[\]{}&'#$@!,;])/g, "$1");
  }
  return raw;
}

/**
 * Middle-truncates long filenames while preserving the leading keywords,
 * trailing disambiguator (e.g. `(1)`, `v12` or hash tail), and file extension.
 * Counts and cuts whole grapheme clusters, so emoji / accented names never tear.
 * Short filenames (`<= maxChars` clusters) are returned unchanged.
 */
export function abbreviateFileName(name: string, maxChars = 24): string {
  const base = name.includes("/") || name.includes("\\") ? fileBasename(name) : name;
  const chars = splitGraphemes(base);
  const limit = Math.max(8, maxChars);
  if (chars.length <= limit) return base;

  const lastDot = base.lastIndexOf(".");
  const hasExt =
    lastDot > 0 &&
    lastDot < base.length - 1 &&
    base.length - lastDot <= 10 &&
    /^\.[A-Za-z0-9]+$/.test(base.slice(lastDot));

  if (hasExt) {
    const ext = base.slice(lastDot);
    const stemChars = splitGraphemes(base.slice(0, lastDot));
    const availableForStem = limit - ext.length - 1; // 1 for "…"; ext is ASCII
    if (availableForStem <= 2) {
      return `${stemChars.slice(0, 1).join("")}…${ext}`;
    }
    const tailLen = Math.min(4, Math.max(2, Math.floor(availableForStem * 0.3)));
    const headLen = Math.max(2, availableForStem - tailLen);
    return `${stemChars.slice(0, headLen).join("")}…${stemChars.slice(-tailLen).join("")}${ext}`;
  }

  const tailLen = Math.min(4, Math.max(2, Math.floor((limit - 1) * 0.25)));
  const headLen = Math.max(3, limit - 1 - tailLen);
  return `${chars.slice(0, headLen).join("")}…${chars.slice(-tailLen).join("")}`;
}

/**
 * Extracts `file://` URIs and absolute local file paths dropped or pasted into text,
 * returning deduplicated decoded paths and cleaned draft text.
 */
export function extractDroppedFilePaths(text: string): {
  paths: string[];
  cleanedText: string;
} {
  if (!text) return { paths: [], cleanedText: text };

  const found: string[] = [];
  const seen = new Set<string>();
  const record = (raw: string) => {
    const decoded = decodeFileUri(raw);
    if (!decoded || seen.has(decoded)) return;
    seen.add(decoded);
    found.push(decoded);
  };

  let working = text;

  working = working.replace(FILE_URI_RE, (match) => {
    record(match);
    return " ";
  });

  working = working.replace(QUOTED_LOCAL_PATH_RE, (_full, _quote, inner: string) => {
    record(inner);
    return " ";
  });

  working = working.replace(UNQUOTED_LOCAL_PATH_RE, (match) => {
    record(match);
    return " ";
  });

  if (found.length === 0) {
    return { paths: [], cleanedText: text };
  }

  // Collapse extra horizontal spaces left by removed paths while preserving intentional newlines.
  const cleanedText = working
    .replace(/[ \t]{2,}/g, " ")
    .replace(/^[ \t]+|[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  return { paths: found, cleanedText };
}

export interface ParsedMessageAttachment {
  readonly path: string;
  readonly name: string;
  readonly displayName: string;
}

/**
 * Parses `[Attachments: ...]` suffix and inline local absolute file paths from a user message
 * so the bubble displays clean prose plus clickable abbreviated hyperlink pills.
 */
export function parseUserMessageAttachments(
  content: string,
  maxChars = 24,
): {
  readonly text: string;
  readonly attachments: readonly ParsedMessageAttachment[];
} {
  if (!content) return { text: "", attachments: [] };

  const attachments: ParsedMessageAttachment[] = [];
  const seen = new Set<string>();
  const addPath = (rawPath: string): ParsedMessageAttachment | null => {
    const decoded = decodeFileUri(rawPath);
    if (!decoded) return null;
    const name = fileBasename(decoded);
    const displayName = abbreviateFileName(name, maxChars);
    if (!seen.has(decoded)) {
      seen.add(decoded);
      attachments.push({ path: decoded, name, displayName });
    }
    return { path: decoded, name, displayName };
  };

  let body = content;
  const block = extractTrailingAttachmentsBlock(body);
  if (block) {
    // Split on comma followed by a path start so filenames containing commas remain intact.
    const rawItems = block.payload
      .trim()
      .split(/,\s*(?=(?:file:\/\/|\/|~[\\/]|[A-Za-z]:[\\/]))/i)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    // Only strip and parse when every segment starts with a real local path prefix,
    // so forged or prose `[Attachments: none]` tags are never swallowed.
    if (rawItems.length > 0 && rawItems.every((item) => ATTACHMENT_PATH_PREFIX_RE.test(item))) {
      body = block.body;
      for (const raw of rawItems) {
        addPath(raw);
      }
    }
  }

  // Replace inline file:// URIs or absolute local paths with their abbreviated filename
  // and surface them as clickable hyperlink attachments.
  const replaceInline = (raw: string): string => {
    const item = addPath(raw);
    return item ? item.displayName : raw;
  };

  body = body.replace(FILE_URI_RE, (match) => replaceInline(match));
  body = body.replace(QUOTED_LOCAL_PATH_RE, (_full, _q, inner: string) => replaceInline(inner));
  body = body.replace(UNQUOTED_LOCAL_PATH_RE, (match) => replaceInline(match));

  return {
    text: body.trim(),
    attachments,
  };
}

/**
 * Extracts a lowercase ASCII file extension (without leading dot) from a filename or path.
 * Returns `""` for extensionless files (e.g. `Makefile`, `README`) or dotfiles (e.g. `.gitignore`).
 */
export function extractFileExtension(nameOrPath: string): string {
  const base = fileBasename(nameOrPath).trim();
  const dotIdx = base.lastIndexOf(".");
  if (dotIdx <= 0 || dotIdx >= base.length - 1) return "";
  const ext = base.slice(dotIdx + 1);
  if (ext.length > 10 || !/^[A-Za-z0-9]+$/.test(ext)) return "";
  return ext.toLowerCase();
}

/**
 * Formats the secondary metadata line for a document attachment card:
 * - Valid positive finite `sizeBytes`: `"PDF · 2.4 MB"` / `"FILE · 12.4 KB"`
 * - Missing, `0`, negative, or `NaN` `sizeBytes`: `"PDF"` / `"FILE"` (never `"0 B"`, `"NaN"`, or `"undefined"`).
 */
export function formatAttachmentMetaLine(nameOrPath: string, sizeBytes?: number): string {
  const ext = extractFileExtension(nameOrPath);
  const extLabel = ext ? ext.toUpperCase() : "FILE";
  if (typeof sizeBytes === "number" && Number.isFinite(sizeBytes) && sizeBytes > 0) {
    const formatted = formatBytes(sizeBytes);
    if (formatted) return `${extLabel} · ${formatted}`;
  }
  return extLabel;
}
