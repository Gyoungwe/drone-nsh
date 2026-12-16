/**
 * Pure text cleaning utilities for academic paper titles and abstracts.
 * Strips raw JATS/HTML inline tags without inserting line breaks, decodes HTML entities,
 * and rejoins broken vertical fragment lines (e.g. "cytochrome\n c\n oxidase", "K\na\n/\nK\ns")
 * while preserving genuine paragraph breaks.
 */

const HTML_NAMED_ENTITIES: Readonly<Record<string, string>> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ensp: " ",
  emsp: " ",
  thinsp: " ",
  ndash: "–",
  mdash: "—",
  minus: "−",
  times: "×",
  plusmn: "±",
  deg: "°",
  micro: "µ",
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  mu: "μ",
  lambda: "λ",
  sigma: "σ",
  omega: "ω",
  le: "≤",
  ge: "≥",
  ne: "≠",
  approx: "≈",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
};

export function decodeHtmlEntities(input: string): string {
  if (!input || !input.includes("&")) return input;
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&([a-z]+);/gi, (full, name: string) => HTML_NAMED_ENTITIES[name.toLowerCase()] ?? full);
}

/**
 * Strips raw HTML / JATS XML tags:
 * - Block tags (`<p>`, `<jats:p>`, `<sec>`, `<jats:sec>`, `<br>`) become paragraph breaks when appropriate.
 * - Inline tags (`<i>`, `<em>`, `<sub>`, `<sup>`, `<jats:italic>`, `<jats:sub>`, `<jats:sup>`, `<span>`, `<b>`, `<strong>`, etc.)
 *   are removed completely without inserting newlines.
 */
function stripAcademicMarkup(raw: string, preserveBlocks: boolean): string {
  let out = raw.replace(/\r\n?/g, "\n");
  // Drop script/style blocks if any ever sneak in
  out = out
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ");
  // Remove leading JATS <jats:title>Abstract</jats:title> style boilerplate only when block-separated
  if (preserveBlocks) {
    out = out
      .replace(/<\/(?:p|jats:p|sec|jats:sec|div|section|li|h[1-6]|jats:title)>/gi, "\n\n")
      .replace(/<(?:p|jats:p|sec|jats:sec|div|section|li|h[1-6]|jats:title)\b[^>]*>/gi, "\n\n")
      .replace(/<br\s*\/?>/gi, "\n");
  } else {
    out = out.replace(/<br\s*\/?>/gi, " ");
  }
  // Strip all remaining inline HTML/JATS/XML tags with ZERO newline insertion
  out = out.replace(/<\/?[a-zA-Z][a-zA-Z0-9:_-]*(?:\s[^<>]*)?\/?>/g, "");
  return decodeHtmlEntities(out);
}

/**
 * Joins two adjacent soft-wrapped lines inside a single paragraph without introducing
 * spurious spaces around slashes, subscripts (Ka/Ks, dN/dS, COI), hyphenated wraps, or punctuation.
 */
function joinSoftWrappedLines(lines: readonly string[]): string {
  let acc = "";
  for (const rawLine of lines) {
    const next = rawLine.trim();
    if (!next) continue;
    if (!acc) {
      acc = next;
      continue;
    }
    // Hyphenated word wrap at end of line: "evolu-" + "tion" -> "evolution"
    if (/[A-Za-z]-$/.test(acc) && /^[a-z]/.test(next)) {
      acc = `${acc.slice(0, -1)}${next}`;
      continue;
    }
    // No space before closing punctuation or slash, or after opening bracket or slash
    if (
      /[\/(\[{“‘]$/.test(acc) ||
      /^[\/)\]}.,;:!?%”’]/.test(next)
    ) {
      acc = `${acc}${next}`;
      continue;
    }
    // Rejoin split subscript/superscript variable fragments: "K" + "a" -> "Ka", "K" + "s" -> "Ks", "d" + "N" -> "dN"
    if (
      /(?:^|[\s(/\[])(?:[KdRN]|CO|mt|H|O|CO2)$/.test(acc) &&
      /^(?:[asNS]|I{1,3}|\d{1,2})$/.test(next)
    ) {
      acc = `${acc}${next}`;
      continue;
    }
    // Rejoin trailing isolated single-character token after a slash like "Ka/" + "K" + "s"
    if (acc.endsWith("/") && next.length <= 2) {
      acc = `${acc}${next}`;
      continue;
    }
    // CJK characters don't need spaces between them
    if (/[\u4e00-\u9fff]$/.test(acc) && /^[\u4e00-\u9fff]/.test(next)) {
      acc = `${acc}${next}`;
      continue;
    }
    acc = `${acc} ${next}`;
  }
  return acc
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();
}

/**
 * Cleans an academic paper title for single-line/compact UI display:
 * strips raw inline HTML/JATS tags, decodes entities, and flattens all line breaks.
 */
export function cleanLiteratureTitle(raw: string | undefined | null): string {
  if (!raw) return "";
  const stripped = stripAcademicMarkup(raw, false);
  const lines = stripped.split("\n").map((l) => l.trim()).filter(Boolean);
  return joinSoftWrappedLines(lines);
}

/**
 * Cleans an academic abstract for comfortable reading:
 * - Strips inline HTML/JATS tags (`<i>`, `<sub>`, `<sup>`, `<jats:italic>`, etc.) without inserting newlines;
 * - Decodes HTML entities;
 * - Merges broken soft-wrapped lines and isolated short inline fragments (e.g. `cytochrome\n c\n oxidase`, `K\na\n/\nK\ns`)
 *   back into fluent sentences while preserving genuine paragraph blank lines (`\n\n`).
 */
export function cleanLiteratureAbstract(raw: string | undefined | null): string {
  if (!raw) return "";
  const stripped = stripAcademicMarkup(raw, true);
  const paragraphs = stripped
    .split(/\n[ \t]*\n+/)
    .map((para) => joinSoftWrappedLines(para.split("\n")))
    .filter(Boolean);
  return paragraphs.join("\n\n");
}
