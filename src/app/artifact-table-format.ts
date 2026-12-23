export interface ParsedDelimitedTable {
  readonly headers: string[];
  readonly rows: string[][];
  readonly totalRows: number;
  readonly totalCols: number;
  readonly truncated: boolean;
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
