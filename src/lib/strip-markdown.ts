const BLOCK_PREFIX_RE = /^(?:#{1,6}(?:\s+|$)|>(?:\s+|$)|[-*+](?:\s+|$))/;
const ASCII_ALNUM_RE = /[A-Za-z0-9]/;
const SPACE_RE = /\s/;
const LEADING_UNCLOSED_STAR_RE = /^\*(?=$|[^\s*.])/;

function isAsciiAlnum(ch: string | undefined): boolean {
  return ch !== undefined && ASCII_ALNUM_RE.test(ch);
}

function isSpace(ch: string | undefined): boolean {
  return ch !== undefined && SPACE_RE.test(ch);
}

/**
 * Strip Markdown links `[label](url)` and images `![alt](url)` in strict O(N) time.
 * Also handles streaming unclosed links like `[Title](https://...` at end of input.
 */
function stripLinks(input: string): string {
  if (!input.includes("](")) return input;
  let out = "";
  let cursor = 0;
  while (cursor < input.length) {
    const mid = input.indexOf("](", cursor);
    if (mid < 0) {
      out += input.slice(cursor);
      break;
    }
    let open = -1;
    for (let i = mid - 1; i >= cursor; i--) {
      const ch = input[i];
      if (ch === "]") break;
      if (ch === "[") {
        open = i;
        break;
      }
    }
    if (open < 0) {
      out += input.slice(cursor, mid + 2);
      cursor = mid + 2;
      continue;
    }
    const prefixStart = open > cursor && input[open - 1] === "!" ? open - 1 : open;
    const close = input.indexOf(")", mid + 2);
    if (close >= 0) {
      out += input.slice(cursor, prefixStart) + input.slice(open + 1, mid);
      cursor = close + 1;
      continue;
    }
    const rest = input.slice(mid + 2);
    if (rest.length === 0 || /^(?:https?:\/\/|\/|#)/i.test(rest)) {
      out += input.slice(cursor, prefixStart) + input.slice(open + 1, mid);
      break;
    }
    out += input.slice(cursor, mid + 2);
    cursor = mid + 2;
  }
  return out;
}

/**
 * Strip paired single-character emphasis delimiters (`*` or `_`) in strict O(N) time
 * while preserving math expressions (`2 * 3 = 6`) and snake_case identifiers (`a_b_c.pdf`).
 */
function stripPairedSingle(input: string, delim: "*" | "_"): string {
  if (!input.includes(delim)) return input;
  const n = input.length;
  const remove = new Uint8Array(n);
  let openIdx = -1;

  for (let i = 0; i < n; i++) {
    if (input[i] !== delim) continue;
    const prev = i > 0 ? input[i - 1] : undefined;
    const next = i + 1 < n ? input[i + 1] : undefined;
    const canOpen = next !== undefined && !isSpace(next) && next !== delim && !isAsciiAlnum(prev);
    const canClose = prev !== undefined && !isSpace(prev) && prev !== delim && !isAsciiAlnum(next);

    if (openIdx < 0) {
      if (canOpen) openIdx = i;
    } else if (canClose && i > openIdx + 1) {
      remove[openIdx] = 1;
      remove[i] = 1;
      openIdx = -1;
    } else if (canOpen && !canClose) {
      openIdx = i;
    }
  }

  let out = "";
  for (let i = 0; i < n; i++) {
    if (!remove[i]) out += input[i];
  }
  return out;
}

/**
 * Strip runs of 2+ `*` or `_` delimiters in O(N) time:
 * - Preserves spaced math operators (`2 ** 3`) and intraword underscores (`mcp__tool__fn`).
 * - Strips both paired (`**title**`, `__title__`) and streaming unclosed (`**Presenting`, `**`) markers.
 */
function stripMultiDelim(input: string, delim: "*" | "_"): { text: string; stripped: boolean } {
  const double = delim + delim;
  if (!input.includes(double)) return { text: input, stripped: false };
  const n = input.length;
  let out = "";
  let stripped = false;
  let i = 0;

  while (i < n) {
    if (input[i] === delim) {
      let j = i;
      while (j < n && input[j] === delim) j++;
      const runLen = j - i;
      if (runLen >= 2) {
        const prev = i > 0 ? input[i - 1] : undefined;
        const next = j < n ? input[j] : undefined;
        const bothSpaces = isSpace(prev) && isSpace(next);
        const intrawordUnderscore = delim === "_" && isAsciiAlnum(prev) && isAsciiAlnum(next);
        if (bothSpaces || intrawordUnderscore) {
          out += input.slice(i, j);
        } else {
          stripped = true;
        }
        i = j;
        continue;
      }
    }
    out += input[i];
    i++;
  }
  return { text: out, stripped };
}

/**
 * Pure O(N) single-line Markdown stripper for thinking/stage/activity summaries.
 * Removes bold, italic, strikethrough, inline code, links, heading/quote/list prefixes,
 * and streaming unclosed markers (`**Presenting`, `**`) while preserving math (`2 * 3 = 6`)
 * and snake_case filenames (`a_b_c.pdf`).
 */
export function stripInlineMarkdown(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  if (!s) return "";

  while (BLOCK_PREFIX_RE.test(s)) {
    s = s.replace(BLOCK_PREFIX_RE, "").trimStart();
  }
  if (!s) return "";

  s = stripLinks(s);
  s = s.replace(/`+/g, "");
  s = s.replace(/~{2,}/g, "");

  const starRes = stripMultiDelim(s, "*");
  s = starRes.text;
  s = stripMultiDelim(s, "_").text;

  s = stripPairedSingle(s, "*");
  s = stripPairedSingle(s, "_");

  if (LEADING_UNCLOSED_STAR_RE.test(s)) {
    s = s.slice(1);
  }
  if (starRes.stripped && s.endsWith("*") && (s.length === 1 || !isSpace(s[s.length - 2]))) {
    s = s.slice(0, -1);
  }

  return s.replace(/\s+/g, " ").trim();
}
