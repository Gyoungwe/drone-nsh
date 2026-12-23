import type { TableSource } from "./table-source";

/** Strip inline Markdown syntax to plain readable text for width estimation and TSV export. */
export function readableCell(cell: string): string {
  const code: string[] = [];
  return cell
    .replace(/\u0000/g, "")
    .replace(/(`+)(.+?)\1/g, (_, _ticks, value: string) => `\0${code.push(value) - 1}\0`)
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/(\*\*\*|___)(.+?)\1/g, "$2")
    .replace(/(\*\*|__|~~|\*)(.+?)\1/g, "$2")
    .replace(/(^|\s)_([^_]+)_(?=\s|$)/g, "$1$2")
    .replace(/\0(\d+)\0/g, (_, index: string) => code[Number(index)]!)
    .replace(/\\\|/g, "|");
}

const NUMERIC_LITERAL_RE = /^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?(?:e[+-]?\d+)?%?$/i;
const NEGATIVE_NUMBER_RE = /^-(?:\d{1,3}(?:,\d{3})+|\d+|\.\d+)(?:\.\d*)?(?:e[+-]?\d+)?\s*$/i;

/** Whether a raw cell looks like a standalone numeric value (for tabular right-alignment). */
export function isNumericCell(cell: string): boolean {
  const text = readableCell(cell).trim();
  return text.length > 0 && NUMERIC_LITERAL_RE.test(text);
}

/**
 * Format a cell for Excel/Sheets TSV paste.
 * Flattens tabs/newlines, keeps empty cells and negative numbers (e.g. `-1.5`, `-1e-4`),
 * and prefixes formula-like strings (`=`, `+`, `@`, non-numeric `-`) with `'`.
 */
export function safeCell(cell: string): string {
  const text = readableCell(cell).replace(/[\t\r\n]+/g, " ");
  const value = text.replace(/^[\s\u0000-\u001f\u200b]+/, "");
  if (NEGATIVE_NUMBER_RE.test(value)) return text;
  return /^[=+@\-]/.test(value) ? `'${text}` : text;
}

/**
 * Export table content for clipboard copy.
 * Returns `null` while the table is still streaming/unclosed to prevent incomplete copies.
 */
export function copyText(table: TableSource, format: "Markdown" | "TSV"): string | null {
  if (table.pending) return null;
  if (format === "Markdown") return table.rawMarkdown;
  return [table.head, ...table.rows].map((row) => row.map(safeCell).join("\t")).join("\n");
}
