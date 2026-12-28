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
 * Skip leading Markdown block prefixes (`#{1,6}`, `>`, `-`, `*`, `+` followed by space/EOL)
 * in strict single-pass O(N) time without intermediate substring allocations.
 */
function skipBlockPrefixes(input: string): string {
  const n = input.length;
  let pos = 0;

  while (pos < n) {
    while (pos < n && input[pos] === " ") pos++;
    if (pos >= n) return "";
    const ch = input[pos];
    if (ch === "#") {
      let end = pos;
      while (end < n && end - pos < 6 && input[end] === "#") end++;
      if (end === n || input[end] === " ") {
        pos = end;
        continue;
      }
      break;
    }
    if (ch === ">" || ch === "-" || ch === "*" || ch === "+") {
      const next = pos + 1;
      if (next === n || input[next] === " ") {
        pos = next;
        continue;
      }
      break;
    }
    break;
  }

  return pos === 0 ? input : input.slice(pos);
}

function isStreamingUrlStart(input: string, idx: number): boolean {
  const ch = input[idx];
  if (ch === "/" || ch === "#") return true;
  if (ch === "h" || ch === "H") {
    const head = input.slice(idx, idx + 8).toLowerCase();
    return head.startsWith("https://") || head.startsWith("http://");
  }
  return false;
}

/**
 * Strip Markdown links `[label](url)` and images `![alt](url)` in strict O(N) time.
 * Supports balanced parentheses in URLs (`Gene_(biology)`), links nested inside
 * parentheses (`([paper](url))`), and streaming unclosed links (`[Title](https://...`).
 */
function stripLinks(input: string): string {
  if (!input.includes("](")) return input;
  const n = input.length;
  const matchParen = new Int32Array(n).fill(-1);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    const ch = input[i];
    if (ch === "(") {
      stack.push(i);
    } else if (ch === ")" && stack.length > 0) {
      matchParen[stack.pop()!] = i;
    }
  }
  const lastSpace = input.lastIndexOf(" ");

  let out = "";
  let cursor = 0;
  while (cursor < n) {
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
    const close = matchParen[mid + 1]!;
    if (close >= 0) {
      out += input.slice(cursor, prefixStart) + input.slice(open + 1, mid);
      cursor = close + 1;
      continue;
    }
    const urlStart = mid + 2;
    if (urlStart === n || (lastSpace < urlStart && isStreamingUrlStart(input, urlStart))) {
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
 * while preserving math expressions (`2 * 3 = 6`), globs (`*.fastq`), and
 * snake_case identifiers (`a_b_c.pdf`, `RNA_seq_v2.csv`).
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
    const isGlobStart = delim === "*" && next === ".";
    const canOpen =
      !isGlobStart && next !== undefined && !isSpace(next) && next !== delim && !isAsciiAlnum(prev);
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
 * Strip runs of 2+ `*` or `_` delimiters in strict O(N) time:
 * - Preserves spaced math operators (`2 ** 3`) and intraword underscores (`mcp__tool__fn`).
 * - Strips both paired (`**title**`, `__title__`) and streaming unclosed (`**Presenting`, `**`) markers.
 * - Reports `unclosed` (odd run count) so half-closed streaming tails (`**title*`, `__title_`)
 *   are trimmed without corrupting trailing globs after closed bold (`**Check** log*`).
 */
function stripMultiDelim(input: string, delim: "*" | "_"): { text: string; unclosed: boolean } {
  const double = delim + delim;
  if (!input.includes(double)) return { text: input, unclosed: false };
  const n = input.length;
  let out = "";
  let strippedCount = 0;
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
          strippedCount++;
        }
        i = j;
        continue;
      }
    }
    out += input[i];
    i++;
  }
  return { text: out, unclosed: strippedCount % 2 === 1 };
}

/**
 * Pure O(N) single-line Markdown stripper for thinking/stage/activity summaries.
 * Removes bold, italic, strikethrough, inline code, links, heading/quote/list prefixes,
 * and streaming unclosed markers (`**Presenting`, `**`) while preserving math (`2 * 3 = 6`),
 * globs (`*.fastq`), and snake_case filenames (`a_b_c.pdf`, `RNA_seq_v2.csv`).
 */
export function stripInlineMarkdown(raw: string): string {
  let s = raw.replace(/\s+/g, " ").trim();
  if (!s) return "";

  s = skipBlockPrefixes(s);
  if (!s) return "";

  s = stripLinks(s);
  s = s.replace(/`+/g, "");
  s = s.replace(/~{2,}/g, "");

  const starRes = stripMultiDelim(s, "*");
  s = starRes.text;
  const underRes = stripMultiDelim(s, "_");
  s = underRes.text;

  s = stripPairedSingle(s, "*");
  s = stripPairedSingle(s, "_");

  if (LEADING_UNCLOSED_STAR_RE.test(s)) {
    s = s.slice(1);
  }
  if (starRes.unclosed && s.endsWith("*") && (s.length === 1 || !isSpace(s[s.length - 2]))) {
    s = s.slice(0, -1);
  }
  if (underRes.unclosed && s.endsWith("_") && (s.length === 1 || !isSpace(s[s.length - 2]))) {
    s = s.slice(0, -1);
  }

  return s.replace(/\s+/g, " ").trim();
}
