import { openUrl } from "nsh";

const CONTROL_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u;
const UNSAFE_RELATIVE_CHAR_RE = /[\u0000-\u001f\u007f-\u009f\u00a0\ufffd\p{Cf}]/u;
const EXPLICIT_HTTP_SCHEME_RE = /^https?:\/\//i;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const ASCII_PUNCT_RE = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;

const NAMED_HTML_ENTITIES: Record<string, string> = {
  colon: ":", tab: "\t", newline: "\n", sol: "/", bsol: "\\",
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0",
};

/**
 * Validates external link URLs clicked or rendered inside Markdown preview.
 * Permits only explicit `http://` / `https://` URLs with a non-empty host.
 */
export function safePreviewLinkUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== "string" || CONTROL_CHAR_RE.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /\s/u.test(trimmed) || !EXPLICIT_HTTP_SCHEME_RE.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || !parsed.hostname || parsed.username || parsed.password) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates a safe workspace-relative document/artifact link destination (e.g. `./reports/01.md`,
 * `figures/图1.png`, `README.md`), strictly blocking URI schemes, absolute paths, and `..` traversal.
 */
export function safeWorkspaceRelativeLinkUrl(rawUrl: string): string | null {
  if (typeof rawUrl !== "string" || UNSAFE_RELATIVE_CHAR_RE.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.startsWith("/") || trimmed.startsWith("\\") || trimmed.startsWith("#") || /^~(?:[\\/]|$)/.test(trimmed)) return null;
  if (URI_SCHEME_RE.test(trimmed) || /^[A-Za-z]:/.test(trimmed) || /[<>"\r\n]/.test(trimmed)) return null;
  const withoutFragment = trimmed.split(/[?#]/, 1)[0] ?? "";
  if (!withoutFragment) return null;
  let decoded = withoutFragment;
  if (/%[0-9A-Fa-f]{2}/.test(decoded)) {
    try { decoded = decodeURIComponent(decoded); } catch { return null; }
  }
  const checkDecoded = (val: string): boolean => {
    if (!val || val !== val.trim() || UNSAFE_RELATIVE_CHAR_RE.test(val) || URI_SCHEME_RE.test(val)) return false;
    if (val.startsWith("/") || val.startsWith("\\") || /^~(?:[\\/]|$)/.test(val)) return false;
    if ((val.split(/[\\/]/, 1)[0] ?? "").includes(":")) return false;
    return !val.split(/[\\/]/).includes("..");
  };
  if (!checkDecoded(decoded)) return null;
  if (/%[0-9A-Fa-f]{2}/.test(decoded)) {
    try { if (!checkDecoded(decodeURIComponent(decoded))) return null; } catch { return null; }
  }
  return trimmed;
}

export function isSafePreviewUrl(rawUrl: string): boolean {
  return safePreviewLinkUrl(rawUrl) !== null;
}

export function openSafePreviewLink(rawUrl: string): void {
  const safe = safePreviewLinkUrl(rawUrl);
  if (safe) void openUrl(safe);
}

function decodeMarkdownUrl(raw: string): string {
  const unescaped = raw.replaceAll(/\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])/g, "$1");
  return unescaped.replaceAll(
    /&(?:#x([0-9a-f]+);?|#([0-9]+);?|([a-z]+);)/gi,
    (match, hex?: string, dec?: string, named?: string) => {
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "\ufffd";
      }
      if (dec !== undefined) {
        const cp = Number.parseInt(dec, 10);
        return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "\ufffd";
      }
      if (named !== undefined) return NAMED_HTML_ENTITIES[named.toLowerCase()] ?? match;
      return match;
    },
  );
}

function isSafeMarkdownLinkDestination(rawDest: string): boolean {
  let dest = rawDest.trim();
  if (dest.startsWith("<") && dest.endsWith(">")) dest = dest.slice(1, -1).trim();
  if (!dest) return false;
  const decoded = decodeMarkdownUrl(dest);
  if (isSafePreviewUrl(dest) && isSafePreviewUrl(decoded)) return true;
  return safeWorkspaceRelativeLinkUrl(dest) !== null && safeWorkspaceRelativeLinkUrl(decoded) !== null;
}

function findClosingInlineCode(text: string, from: number, tickLen: number): number {
  let idx = from;
  while (idx < text.length) {
    if (text[idx] === "`") {
      let run = 0;
      while (idx + run < text.length && text[idx + run] === "`") run += 1;
      if (run === tickLen) return idx;
      idx += run;
      continue;
    }
    idx += 1;
  }
  return -1;
}

function findMatchingBracket(text: string, openIdx: number): number {
  let depth = 0;
  let i = openIdx;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length && ASCII_PUNCT_RE.test(text[i + 1]!)) {
      i += 2;
      continue;
    }
    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run += 1;
      const close = findClosingInlineCode(text, i + run, run);
      i = close >= 0 ? close + run : i + run;
      continue;
    }
    if (ch === "[") depth += 1;
    else if (ch === "]") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function findMatchingParen(text: string, openIdx: number): number {
  let depth = 0;
  let quote: '"' | "'" | null = null;
  let inAngle = false;
  let i = openIdx;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\\" && i + 1 < text.length && ASCII_PUNCT_RE.test(text[i + 1]!)) {
      i += 2;
      continue;
    }
    if (quote !== null) {
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (inAngle) {
      if (ch === ">" || ch === "\n") inAngle = false;
      i += 1;
      continue;
    }
    if (ch === "<" && depth === 1) inAngle = true;
    else if ((ch === '"' || ch === "'") && depth === 1) quote = ch;
    else if (ch === "(") depth += 1;
    else if (ch === ")") {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function extractLinkDestination(inner: string): string {
  const trimmed = inner.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("<")) {
    let i = 1;
    while (i < trimmed.length) {
      if (trimmed[i] === "\\" && i + 1 < trimmed.length) {
        i += 2;
        continue;
      }
      if (trimmed[i] === ">") return trimmed.slice(0, i + 1);
      i += 1;
    }
    return trimmed;
  }
  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    if (ch === "\\" && i + 1 < trimmed.length) {
      i += 1;
      continue;
    }
    if (ch === "(") depth += 1;
    else if (ch === ")" && depth > 0) depth -= 1;
    else if (depth === 0 && (ch === " " || ch === "\t" || ch === "\n" || ch === "\r")) {
      const rest = trimmed.slice(i).trim();
      if (rest && !rest.startsWith('"') && !rest.startsWith("'") && !rest.startsWith("(")) {
        return "";
      }
      return trimmed.slice(0, i);
    }
  }
  return trimmed;
}

function cleanImageAltLabel(rawAlt: string): string {
  return rawAlt
    .replaceAll(/[\r\n\t]+/g, " ")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("[", "(")
    .replaceAll("]", ")")
    .replaceAll("!", "")
    .trim();
}

function sanitizeReferenceDefinitions(paragraph: string): string {
  const parts = paragraph.split(/(\r?\n)/);
  for (let idx = 0; idx < parts.length; idx += 2) {
    const line = parts[idx]!;
    const match = /^([ ]{0,3}(?:>[ ]?)*)\[([^\]]+)\]:[ \t]*(.*)$/.exec(line);
    if (!match) continue;
    const prefix = match[1]!;
    const label = match[2]!;
    const rest = match[3]!.trim();
    if (rest) {
      if (!isSafeMarkdownLinkDestination(extractLinkDestination(rest))) {
        parts[idx] = `${prefix}[blocked ref: ${cleanImageAltLabel(label)}]`;
      }
      continue;
    }
    const nextLine = parts[idx + 2];
    if (nextLine !== undefined) {
      const nextStripped = nextLine.replace(/^[ ]{0,3}(?:>[ ]?)*/, "").trim();
      if (nextStripped && !isSafeMarkdownLinkDestination(extractLinkDestination(nextStripped))) {
        parts[idx] = `${prefix}[blocked ref: ${cleanImageAltLabel(label)}]`;
        parts[idx + 2] = "";
      }
    }
  }
  return parts.join("");
}

function sanitizeInlineProse(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;

    if (ch === "\\" && i + 1 < text.length && ASCII_PUNCT_RE.test(text[i + 1]!)) {
      out += ch + text[i + 1]!;
      i += 2;
      continue;
    }

    if (ch === "`") {
      let run = 0;
      while (i + run < text.length && text[i + run] === "`") run += 1;
      const close = findClosingInlineCode(text, i + run, run);
      out += close >= 0 ? text.slice(i, close + run) : text.slice(i, i + run);
      i = close >= 0 ? close + run : i + run;
      continue;
    }

    if (ch === "!" && text[i + 1] === "[") {
      const closeBracket = findMatchingBracket(text, i + 1);
      if (closeBracket < 0) {
        out += "！[";
        i += 2;
        continue;
      }
      const label = cleanImageAltLabel(text.slice(i + 2, closeBracket));
      let next = closeBracket + 1;
      if (text[next] === "(") {
        const closeParen = findMatchingParen(text, next);
        if (closeParen >= 0) next = closeParen + 1;
      } else if (text[next] === "[") {
        const closeRef = findMatchingBracket(text, next);
        if (closeRef >= 0) next = closeRef + 1;
      }
      out += label ? `[image: ${label}]` : "[image]";
      i = next;
      continue;
    }

    if (ch === "[") {
      const closeBracket = findMatchingBracket(text, i);
      if (closeBracket >= 0 && text[closeBracket + 1] === "(") {
        const closeParen = findMatchingParen(text, closeBracket + 1);
        if (closeParen >= 0) {
          const sanitizedLabel = sanitizeInlineProse(text.slice(i + 1, closeBracket));
          const rawInner = text.slice(closeBracket + 2, closeParen);
          out += isSafeMarkdownLinkDestination(extractLinkDestination(rawInner))
            ? `[${sanitizedLabel}](${rawInner})`
            : sanitizedLabel.trim() || "[blocked link]";
          i = closeParen + 1;
          continue;
        }
      }
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "<") {
      const autoMatch = /^<(https?:\/\/[^\s<>]+)>/i.exec(text.slice(i));
      if (autoMatch && isSafePreviewUrl(autoMatch[1]!)) {
        out += autoMatch[0];
        i += autoMatch[0].length;
        continue;
      }
      const nextCh = text[i + 1];
      if (nextCh !== undefined && /[a-zA-Z/!?]/.test(nextCh)) {
        out += "&lt;";
        i += 1;
        continue;
      }
      out += ch;
      i += 1;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

function sanitizeProseChunk(chunk: string): string {
  const paragraphs = chunk.split(/(\r?\n[ \t]*\r?\n)/);
  for (let i = 0; i < paragraphs.length; i += 2) {
    const para = paragraphs[i]!;
    if (para) paragraphs[i] = sanitizeInlineProse(sanitizeReferenceDefinitions(para));
  }
  return paragraphs.join("");
}

/**
 * Neutralizes markdown image auto-fetches, dangerous link protocols, and raw HTML tags outside
 * code spans while preserving safe `http(s)://` links and safe workspace-relative document links.
 */
export function sanitizeBotDocPreviewMarkdown(raw: string): string {
  if (!raw) return "";
  const tokens = raw.split(/(\r?\n)/);
  const output: string[] = [];
  let proseBuffer = "";
  let fenceChar: "`" | "~" | null = null;
  let fenceLen = 0;

  const flushProse = () => {
    if (!proseBuffer) return;
    output.push(sanitizeProseChunk(proseBuffer));
    proseBuffer = "";
  };

  for (let idx = 0; idx < tokens.length; idx += 2) {
    const line = tokens[idx]!;
    const eol = tokens[idx + 1] ?? "";
    if (fenceChar === null) {
      const backtickOpen = /^[ ]{0,3}(`{3,})([^`]*)$/.exec(line);
      if (backtickOpen) {
        flushProse();
        fenceChar = "`";
        fenceLen = backtickOpen[1]!.length;
        output.push(line + eol);
        continue;
      }
      const tildeOpen = /^[ ]{0,3}(~{3,})(.*)$/.exec(line);
      if (tildeOpen) {
        flushProse();
        fenceChar = "~";
        fenceLen = tildeOpen[1]!.length;
        output.push(line + eol);
        continue;
      }
      proseBuffer += line + eol;
    } else {
      output.push(line + eol);
      const closeMatch =
        fenceChar === "`" ? /^[ ]{0,3}(`+)[ \t]*$/.exec(line) : /^[ ]{0,3}(~+)[ \t]*$/.exec(line);
      if (closeMatch && closeMatch[1]!.length >= fenceLen) {
        fenceChar = null;
        fenceLen = 0;
      }
    }
  }

  flushProse();
  return output.join("");
}
