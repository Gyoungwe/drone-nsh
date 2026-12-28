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
const LINE_HASH_RE = /#L(\d+)(?:C(\d+))?(?:-L?(\d+)(?:C\d+)?)?$/i;
const HEADING_HASH_RE = /^#[A-Za-z0-9\u00C0-\u024F\u4E00-\u9FFF._-]+$/;
const LINE_COLON_RE = /:(\d+)(?::(\d+))?$/;

const SENSITIVE_POSIX_PREFIXES = [
  "/etc/", "/usr/", "/bin/", "/sbin/", "/system/", "/library/",
  "/proc/", "/sys/", "/dev/", "/private/etc/",
];

const SENSITIVE_WINDOWS_ROOT_RE =
  /^[a-z]:\/(?:windows|winnt|program files|program files \(x86\)|programdata|system volume information|recovery|\$recycle\.bin)(?:\/|$)/;
const SENSITIVE_HOME_DIR_RE =
  /^(?:~\/library|(?:\/users\/[^/]+\/library)|(?:[a-z]:\/users\/[^/]+\/appdata))(?:\/|$)/;
const SENSITIVE_GCLOUD_RE = /(?:^|\/)\.config\/gcloud(?:\/|$)/;
const DANGEROUS_PERCENT_RE = /%(?:2f|5c|00)/i;
const RESIDUAL_ESCAPE_RE = /%(?:2e|2f|5c|00|25)/i;

const SENSITIVE_DOT_DIRS = new Set([".pi", ".ssh", ".aws", ".gnupg", ".kube"]);
const SENSITIVE_EXACT_BASENAMES = new Set([
  ".env", ".npmrc", ".netrc", ".pypirc", ".git-credentials", ".htpasswd",
  "id_rsa", "id_dsa", "id_ecdsa", "id_ed25519", "id_xmss",
]);
const SENSITIVE_ENV_ALLOW_RE = /^\.env\.(?:example|sample|template)$/;
const SENSITIVE_KEY_FILE_RE = /^(?:id_(?:rsa|dsa|ecdsa|ed25519|xmss)\.(?!pub$).+|.+\.(?:pem|key|p12|pfx|jks|keystore|kdbx))$/;

export interface ParsedChatPath {
  readonly raw: string;
  readonly path: string;
  readonly line?: number;
  readonly col?: number;
  readonly endLine?: number;
  readonly anchor?: string;
}

export interface BareFilenameResolver {
  resolve(bareFilename: string): string | null;
}

export interface LinkifyBacktickOptions {
  readonly bareFilenameResolver?: BareFilenameResolver;
  readonly strictBareFilenames?: boolean;
}

export function isBareFilename(filePath: string): boolean {
  return !filePath.includes("/") && !filePath.includes("\\");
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
  const hashIdx = clean.lastIndexOf("#");
  if (hashIdx > 0) {
    const prefix = clean.slice(0, hashIdx);
    const fragment = clean.slice(hashIdx);
    if (HEADING_HASH_RE.test(fragment) && hasAllowedChatPathExtension(prefix)) {
      return { path: prefix, anchor: fragment };
    }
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

const TRAILING_PUNCT_CHARS = new Set([..."。，、；：！？）」】》”’.,;!?"]);

function stripUnbalancedClosingBrackets(input: string): string {
  let end = input.length;
  let openParen = 0;
  let closeParen = 0;
  let openBracket = 0;
  let closeBracket = 0;
  let openBrace = 0;
  let closeBrace = 0;

  for (let i = 0; i < end; i += 1) {
    const ch = input[i];
    if (ch === "(") openParen += 1;
    else if (ch === ")") closeParen += 1;
    else if (ch === "[") openBracket += 1;
    else if (ch === "]") closeBracket += 1;
    else if (ch === "{") openBrace += 1;
    else if (ch === "}") closeBrace += 1;
  }

  while (end > 0) {
    const last = input[end - 1]!;
    if (TRAILING_PUNCT_CHARS.has(last)) {
      end -= 1;
      continue;
    }
    if (last === ")" && closeParen > openParen) {
      closeParen -= 1;
      end -= 1;
      continue;
    }
    if (last === "]" && closeBracket > openBracket) {
      closeBracket -= 1;
      end -= 1;
      continue;
    }
    if (last === "}" && closeBrace > openBrace) {
      closeBrace -= 1;
      end -= 1;
      continue;
    }
    break;
  }
  return input.slice(0, end);
}

function collapsePosixDots(lowerPosix: string): string {
  const winDrive = lowerPosix.match(/^([a-z]:)\/(.*)$/);
  if (winDrive) {
    const parts = winDrive[2]!.split("/").filter((seg) => seg && seg !== ".");
    return parts.length > 0 ? `${winDrive[1]}/${parts.join("/")}` : `${winDrive[1]}/`;
  }
  const isHome = lowerPosix.startsWith("~/") || lowerPosix === "~";
  const isAbs = lowerPosix.startsWith("/");
  const body = isHome ? lowerPosix.slice(1) : lowerPosix;
  const parts: string[] = [];
  for (const seg of body.split("/")) {
    if (!seg || seg === ".") continue;
    parts.push(seg);
  }
  if (isHome) return parts.length > 0 ? `~/${parts.join("/")}` : "~";
  if (isAbs) return `/${parts.join("/")}`;
  return parts.join("/");
}

function decodeBoundedPercent(raw: string): { readonly ok: true; readonly value: string } | { readonly ok: false } {
  let cur = raw;
  for (let round = 0; round < 3; round += 1) {
    if (DANGEROUS_PERCENT_RE.test(cur)) return { ok: false };
    if (!/%[0-9A-Fa-f]{2}/.test(cur)) break;
    try {
      const next = decodeURIComponent(cur);
      if (CONTROL_CHAR_RE.test(next)) return { ok: false };
      if (next === cur) break;
      cur = next;
    } catch {
      return { ok: false };
    }
  }
  if (RESIDUAL_ESCAPE_RE.test(cur) || CONTROL_CHAR_RE.test(cur)) return { ok: false };
  return { ok: true, value: cur };
}

export function isBlockedSensitivePath(candidate: string): boolean {
  let raw = candidate.trim();
  if (!raw) return false;
  if (/^file:/i.test(raw)) {
    if (!/^file:\/\/(?:localhost)?\//i.test(raw)) return true;
    raw = raw.replace(/^file:\/\/localhost/i, "").replace(/^file:\/\//i, "");
    const cut = raw.search(/[?#]/);
    if (cut >= 0) raw = raw.slice(0, cut);
  }
  const decoded = decodeBoundedPercent(raw);
  if (!decoded.ok) return true;
  let norm = decoded.value.replace(/\\/g, "/").trim();
  if (/^\/+[A-Za-z]:\//.test(norm)) {
    norm = norm.replace(/^\/+/, "");
  }
  const lower = norm.toLowerCase();
  const rawSegments = lower.split("/");
  for (const seg of rawSegments) {
    if (seg === "..") return true;
    if (SENSITIVE_DOT_DIRS.has(seg)) return true;
  }
  const collapsed = collapsePosixDots(lower);
  for (const prefix of SENSITIVE_POSIX_PREFIXES) {
    if (collapsed === prefix.slice(0, -1) || collapsed.startsWith(prefix)) return true;
  }
  if (SENSITIVE_WINDOWS_ROOT_RE.test(collapsed)) return true;
  if (SENSITIVE_HOME_DIR_RE.test(collapsed)) return true;
  if (SENSITIVE_GCLOUD_RE.test(collapsed)) return true;
  for (const dotDir of SENSITIVE_DOT_DIRS) {
    if (collapsed === `~/${dotDir}` || collapsed.startsWith(`~/${dotDir}/`)) return true;
  }
  const base = collapsed.split("/").pop() ?? "";
  if (
    SENSITIVE_EXACT_BASENAMES.has(base) ||
    (base.startsWith(".env.") && !SENSITIVE_ENV_ALLOW_RE.test(base)) ||
    SENSITIVE_KEY_FILE_RE.test(base)
  ) {
    return true;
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
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 1024) return null;
  const stripped = stripUnbalancedClosingBrackets(trimmed);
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

function linkifyLineBacktickPaths(line: string, options?: LinkifyBacktickOptions): string {
  if (!line.includes("`")) return line;
  let out = "";
  let i = 0;
  const n = line.length;
  let inLinkLabel = false;
  let nextLinkClose = line.indexOf("](");
  let noMoreCloseParen = false;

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
    if (inLinkLabel && ch === "]") {
      inLinkLabel = false;
      if (line[i + 1] === "(" && !noMoreCloseParen) {
        const closeParen = line.indexOf(")", i + 2);
        if (closeParen > i + 1) {
          out += line.slice(i, closeParen + 1);
          i = closeParen + 1;
          nextLinkClose = line.indexOf("](", i);
          continue;
        }
        noMoreCloseParen = true;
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
          let targetPath: string | null = parsed.path;
          if (isBareFilename(parsed.path)) {
            if (options?.bareFilenameResolver) {
              targetPath = options.bareFilenameResolver.resolve(parsed.path);
            } else if (options?.strictBareFilenames) {
              targetPath = null;
            }
          }
          if (targetPath && isSafeChatPathCandidate(targetPath, true)) {
            out += `[\`${inner}\`](${encodeChatPathHref(targetPath, parsed.anchor)})`;
            i = closeIdx + 1;
            continue;
          }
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
export function linkifyInlineBacktickPaths(
  markdown: string,
  options?: LinkifyBacktickOptions,
): string {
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
    lines[idx] = linkifyLineBacktickPaths(line, options);
  }
  return lines.join("\n");
}
