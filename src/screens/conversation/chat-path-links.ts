/**
 * VS Code `localLinkDetector.ts`-inspired O(N) chat path parser & backtick linkifier.
 * Handles spaces/CJK in backticks, trailing CJK/ASCII punctuation, `:line:col` / `#L10-L25`
 * anchors, and strict security denylisting of sensitive system paths and traversal.
 */

export const CHAT_PATH_EXTENSIONS = new Set([
  "md", "markdown", "txt", "pdf", "png", "jpg", "jpeg", "webp", "gif", "svg",
  "csv", "tsv", "xlsx", "xls", "docx", "pptx", "html", "htm", "json", "jsonl",
  "yaml", "yml", "toml", "py", "r", "ts", "tsx", "js", "jsx", "sh", "nf",
  "sql", "ipynb", "rmd", "qmd", "tex", "bib", "fasta", "fa", "fastq", "fq",
  "vcf", "bed", "gff", "gtf", "nwk", "log", "xml", "css", "rs", "go", "c", "cpp", "h",
]);

export const CHAT_PATH_EXT_PATTERN =
  "md|markdown|txt|pdf|png|jpg|jpeg|webp|gif|svg|csv|tsv|xlsx?|docx|pptx|html?|json|jsonl|ya?ml|toml|py|R|r|tsx?|jsx?|sh|nf|sql|ipynb|rmd|qmd|tex|bib|fasta|fa|fastq|fq|vcf|bed|gff|gtf|nwk|log|xml|css|rs|go|cpp|c|h";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const URI_SCHEME_RE = /^[A-Za-z][A-Za-z0-9+.-]*:/;
const TRAILING_PUNCT_RE = /[。，、；：！？）」】》”’.,;!?]+$/;
const LINE_HASH_RE = /#L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C\d+)?)?$/i;
const LINE_COLON_RE = /:(\d+)(?::(\d+))?$/;

const SENSITIVE_POSIX_PREFIXES = [
  "/etc/", "/usr/", "/bin/", "/sbin/", "/system/", "/library/",
  "/proc/", "/sys/", "/dev/", "/private/etc/",
];

const SENSITIVE_DOT_DIRS = new Set([".pi", ".ssh", ".aws"]);

export interface ParsedChatPath {
  readonly raw: string;
  readonly path: string;
  readonly line?: number;
  readonly col?: number;
  readonly endLine?: number;
  readonly anchor?: string;
}

export function stripLineAnchorFromPath(raw: string): {
  readonly path: string;
  readonly line?: number;
  readonly col?: number;
  readonly endLine?: number;
  readonly anchor?: string;
} {
  let clean = raw.trim();
  const hashMatch = LINE_HASH_RE.exec(clean);
  if (hashMatch) {
    const line = Number.parseInt(hashMatch[1]!, 10);
    const col = hashMatch[2] ? Number.parseInt(hashMatch[2], 10) : undefined;
    const endLine = hashMatch[3] ? Number.parseInt(hashMatch[3], 10) : undefined;
    return {
      path: clean.slice(0, hashMatch.index),
      line,
      col,
      endLine,
      anchor: hashMatch[0],
    };
  }
  const colonMatch = LINE_COLON_RE.exec(clean);
  if (colonMatch) {
    const line = Number.parseInt(colonMatch[1]!, 10);
    const col = colonMatch[2] ? Number.parseInt(colonMatch[2], 10) : undefined;
    return {
      path: clean.slice(0, colonMatch.index),
      line,
      col,
      anchor: col !== undefined ? `#L${line}C${col}` : `#L${line}`,
    };
  }
  return { path: clean };
}

function stripUnbalancedClosingBrackets(input: string): string {
  let s = input;
  const pairs: readonly (readonly [string, string])[] = [
    ["(", ")"],
    ["[", "]"],
    ["{", "}"],
  ];
  let changed = true;
  while (changed && s.length > 0) {
    changed = false;
    const next = s.replace(TRAILING_PUNCT_RE, "");
    if (next !== s) {
      s = next;
      changed = true;
      continue;
    }
    const last = s[s.length - 1]!;
    for (const [open, close] of pairs) {
      if (last !== close) continue;
      let opens = 0;
      let closes = 0;
      for (let i = 0; i < s.length; i += 1) {
        if (s[i] === open) opens += 1;
        else if (s[i] === close) closes += 1;
      }
      if (closes > opens) {
        s = s.slice(0, -1);
        changed = true;
      }
    }
  }
  return s;
}

export function isBlockedSensitivePath(candidate: string): boolean {
  const norm = candidate.replace(/\\/g, "/").trim();
  const lower = norm.toLowerCase();
  for (const prefix of SENSITIVE_POSIX_PREFIXES) {
    if (lower === prefix.slice(0, -1) || lower.startsWith(prefix)) return true;
  }
  if (lower.startsWith("~/.pi/") || lower === "~/.pi") return true;
  if (lower.startsWith("~/.ssh/") || lower === "~/.ssh") return true;
  if (lower.startsWith("~/.aws/") || lower === "~/.aws") return true;
  const segments = lower.split("/");
  for (const seg of segments) {
    if (seg === "..") return true;
    if (SENSITIVE_DOT_DIRS.has(seg)) return true;
  }
  return false;
}

export function isSafeChatPathCandidate(candidate: string, allowSpaces = false): boolean {
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > 512) return false;
  if (CONTROL_CHAR_RE.test(trimmed)) return false;
  if (!allowSpaces && /\s/.test(trimmed)) return false;
  if (/[*?{}<>|"`]/.test(trimmed)) return false;
  if (trimmed.includes("://") || /^[\\/]{2}/.test(trimmed)) return false;
  if (URI_SCHEME_RE.test(trimmed) && !WINDOWS_DRIVE_RE.test(trimmed)) return false;
  if (isBlockedSensitivePath(trimmed)) return false;
  return true;
}

export function hasAllowedChatPathExtension(filePath: string): boolean {
  const base = filePath.split(/[\\/]/).pop() ?? "";
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return false;
  return CHAT_PATH_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

export function parseChatPathCandidate(
  rawInput: string,
  options?: { readonly allowSpaces?: boolean },
): ParsedChatPath | null {
  const stripped = stripUnbalancedClosingBrackets(rawInput.trim());
  if (!stripped) return null;
  const { path, line, col, endLine, anchor } = stripLineAnchorFromPath(stripped);
  if (!path || !isSafeChatPathCandidate(path, options?.allowSpaces ?? false)) return null;
  if (!hasAllowedChatPathExtension(path)) return null;
  return { raw: rawInput, path, line, col, endLine, anchor };
}

export function encodeChatPathHref(filePath: string, anchor?: string): string {
  const encoded = filePath
    .replace(/%/g, "%25")
    .replace(/ /g, "%20")
    .replace(/\(/g, "%28")
    .replace(/\)/g, "%29")
    .replace(/#/g, "%23");
  return anchor ? `${encoded}${anchor}` : encoded;
}

function isFenceLine(line: string): { readonly ch: "`" | "~"; readonly len: number } | null {
  let i = 0;
  while (i < line.length && i < 3 && line[i] === " ") i += 1;
  const ch = line[i];
  if (ch !== "`" && ch !== "~") return null;
  let len = 0;
  while (i + len < line.length && line[i + len] === ch) len += 1;
  if (len < 3) return null;
  return { ch, len };
}

function linkifyLineBacktickPaths(line: string): string {
  if (!line.includes("`")) return line;
  let out = "";
  let i = 0;
  const n = line.length;
  let inLinkLabel = false;
  let nextLinkClose = line.indexOf("](");

  while (i < n) {
    const ch = line[i]!;
    if (ch === "\\" && i + 1 < n) {
      out += line.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (ch === "[" && !inLinkLabel && nextLinkClose !== -1) {
      if (nextLinkClose <= i) {
        nextLinkClose = line.indexOf("](", i + 1);
      }
      if (nextLinkClose > i) {
        inLinkLabel = true;
      }
      out += ch;
      i += 1;
      continue;
    }
    if (inLinkLabel && ch === "]" && line[i + 1] === "(") {
      inLinkLabel = false;
      const closeParen = line.indexOf(")", i + 2);
      if (closeParen > i + 1) {
        out += line.slice(i, closeParen + 1);
        i = closeParen + 1;
        nextLinkClose = line.indexOf("](", i);
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }
    if (ch === "`") {
      let tickLen = 0;
      while (i + tickLen < n && line[i + tickLen] === "`") tickLen += 1;
      const closeIdx = line.indexOf("`".repeat(tickLen), i + tickLen);
      if (closeIdx === -1) {
        out += line.slice(i);
        break;
      }
      const span = line.slice(i, closeIdx + tickLen);
      if (tickLen === 1 && !inLinkLabel) {
        const inner = line.slice(i + 1, closeIdx);
        const parsed = parseChatPathCandidate(inner, { allowSpaces: true });
        if (parsed) {
          out += `[\`${inner}\`](${encodeChatPathHref(parsed.path, parsed.anchor)})`;
          i = closeIdx + 1;
          continue;
        }
      }
      out += span;
      i = closeIdx + tickLen;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

/**
 * Single-pass O(N) preprocessor that turns inline single-backtick local file paths
 * into CommonMark links while strictly skipping fenced code blocks and existing links.
 */
export function linkifyInlineBacktickPaths(markdown: string): string {
  if (!markdown || !markdown.includes("`")) return markdown;
  const lines = markdown.split("\n");
  let activeFence: { readonly ch: "`" | "~"; readonly len: number } | null = null;
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]!;
    const fence = isFenceLine(line);
    if (activeFence) {
      if (fence && fence.ch === activeFence.ch && fence.len >= activeFence.len && line.trim().length === fence.len) {
        activeFence = null;
      }
      continue;
    }
    if (fence) {
      activeFence = fence;
      continue;
    }
    lines[idx] = linkifyLineBacktickPaths(line);
  }
  return lines.join("\n");
}
