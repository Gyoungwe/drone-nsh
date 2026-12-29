/**
 * Anti-Slop static analysis rules (`DESIGN.md` §6):
 * 1. `countNoAllCapsHeading`: ALL-CAPS English section headings (excluding allowlisted acronyms)
 *    and `letterSpacing >= 0.4`.
 * 2. `countNoEmDashCopy`: em-dash (`—` / `\u2014`) inside user-facing sentence copy
 *    (excluding comments and standalone `"—"` empty-value placeholders).
 * 3. `countCountBadge`: `<CountBadge` occurrences repo-wide.
 * 4. `countBoxInBox`: bordered `<CardFrame>` containing nested `borderWidth: 1` or `<CardFrame>`.
 */

export const ALLOWED_UPPERCASE_ACRONYMS = new Set([
  // Core computing, web & protocol acronyms
  "API", "MCP", "ACP", "PDF", "URL", "URI", "CPU", "GPU", "MEM", "RAM", "SSD", "HDD",
  "ID", "IDS", "SSH", "UI", "UX", "OS", "JSON", "JSONL", "CSV", "TSV", "XML", "HTML",
  "CSS", "DOM", "YAML", "TOML", "SQL", "PNG", "SVG", "JPG", "JPEG", "WEBP", "GIF",
  "HTTP", "HTTPS", "SHA", "MD5", "KB", "MB", "GB", "TB", "UTC", "GMT", "ISO", "UTF",
  "ASCII", "MIME", "AI", "KPI", "LLM", "RAG", "OCR", "CLI", "SDK", "IDE", "NSH", "TCC",
  "DNS", "TCP", "UDP", "TLS", "SSL", "VPN", "IPC", "RPC", "SSE", "WS", "WSS", "JWT",
  "OAUTH", "CORS", "CSP", "XSS", "CSRF", "RBAC", "MFA", "SSO", "SAML", "STDIO", "TTY",
  "PTY", "PID", "GID", "UID", "ENV", "RPM", "TPM", "DPI", "FPS", "MS", "HZ", "PX", "PT",
  "DP", "RGB", "RGBA", "HSL", "HEX", "OKLAB", "SRGB", "SH", "ZSH", "BASH", "WSL",
  "MACOS", "WIN", "WIN32", "ARM64", "X64", "X86", "POSIX", "ANSI",
  // Scientific & bioinformatics acronyms / formats
  "DNA", "RNA", "DOI", "PMID", "PMCID", "NCBI", "FDA", "VEP", "GTEX", "ENCODE", "JASPAR",
  "OLS", "CLINVAR", "GNOMAD", "DBSNP", "FASTA", "FASTQ", "BAM", "SAM", "VCF", "BED",
  "GTF", "GFF", "GFF3", "PDB", "CIF", "KEGG", "GO", "HP", "DOID", "UBERON", "JATS",
  "NEXUS", "PHYLIP", "SEQ", "CHIP", "ATAC", "RNASEQ", "SCRNA", "WGS", "WES", "GWAS",
  "EQTL", "PQTL", "QTL", "SNP", "SNV", "CNV", "INDEL", "SV", "ORF", "UTR", "CDS", "TSS",
  "TF", "TFBS", "PWM", "PFM", "HMM", "PCA", "UMAP", "TSNE", "ROC", "AUC", "FDR", "ANOVA",
  "SD", "SEM", "IQR", "MAD", "BP", "BMI",
  // File extensions, currency, date/keycaps, priority & version codes
  "MD", "TXT", "DOCX", "XLSX", "PPTX", "ZIP", "TAR", "GZ", "CNY", "USD", "EUR",
  "YYYY", "MM", "DD", "HH", "SS", "AM", "PM", "ESC", "TAB", "CMD", "CTRL", "ALT",
  "OK", "NA", "PR", "CI", "CD", "QA", "E2E", "A11Y", "I18N", "L10N",
  "P0", "P1", "P2", "P3", "S1", "S2", "S3", "T1", "T2", "V1", "V2", "V3", "K3",
]);

const LETTER_SPACING_RE = /\bletterSpacing\s*:\s*(-?\d+(?:\.\d+)?)\b/g;
const COUNT_BADGE_RE = /<CountBadge\b/g;
const NESTED_BORDER_ONE_RE = /\bborderWidth\s*:\s*1(?![.\d])/g;
const COMPARISON_PREFIX_RE = /(?:===|!==|==|!=|\bcase)\s*$/;
const HEADING_PROP_NAMES = new Set(["title", "label", "heading", "header", "sectionTitle", "eyebrow"]);

export function findJsxOpenTagEnd(codeOnly, startAfterTag) {
  let i = startAfterTag;
  let braceDepth = 0;
  while (i < codeOnly.length) {
    const c = codeOnly[i];
    if (c === "{") braceDepth++;
    else if (c === "}") {
      if (braceDepth > 0) braceDepth--;
    } else if (braceDepth === 0 && c === ">") {
      return i + 1;
    }
    i++;
  }
  return i;
}

function extractTagSpans(codeOnly, tagName, outermostOnly = false) {
  const spans = [];
  const prefix = `<${tagName}`;
  const closeTag = `</${tagName}>`;
  let idx = 0;
  while ((idx = codeOnly.indexOf(prefix, idx)) !== -1) {
    const after = codeOnly[idx + prefix.length] ?? "";
    if (!/[\s/>]/.test(after)) {
      idx += prefix.length;
      continue;
    }
    const openEnd = findJsxOpenTagEnd(codeOnly, idx + prefix.length);
    if (codeOnly.slice(idx, openEnd).endsWith("/>")) {
      spans.push({ openStart: idx, openEnd, bodyStart: openEnd, bodyEnd: openEnd });
      idx = openEnd;
      continue;
    }
    let depth = 1;
    let cursor = openEnd;
    let matchedClose = -1;
    while (cursor < codeOnly.length && depth > 0) {
      const nextOpen = codeOnly.indexOf(prefix, cursor);
      const nextClose = codeOnly.indexOf(closeTag, cursor);
      if (nextClose === -1) break;
      if (nextOpen !== -1 && nextOpen < nextClose) {
        const nextAfter = codeOnly[nextOpen + prefix.length] ?? "";
        if (/[\s/>]/.test(nextAfter)) {
          const nestedEnd = findJsxOpenTagEnd(codeOnly, nextOpen + prefix.length);
          if (!codeOnly.slice(nextOpen, nestedEnd).endsWith("/>")) depth++;
          cursor = nestedEnd;
        } else {
          cursor = nextOpen + prefix.length;
        }
      } else {
        depth--;
        if (depth === 0) {
          matchedClose = nextClose;
          break;
        }
        cursor = nextClose + closeTag.length;
      }
    }
    if (matchedClose !== -1) {
      spans.push({ openStart: idx, openEnd, bodyStart: openEnd, bodyEnd: matchedClose });
      idx = outermostOnly ? matchedClose + closeTag.length : openEnd;
    } else {
      idx = openEnd;
    }
  }
  return spans;
}

export function isAllCapsHeadingText(raw) {
  if (typeof raw !== "string") return false;
  const trimmed = raw.trim();
  if (trimmed.length < 4 || /[a-z\u4e00-\u9fff]/.test(trimmed)) return false;
  if (trimmed.includes("_") || trimmed.startsWith("/")) return false;
  if (!/^[A-Z0-9\s&/·•:+\-,().]+$/.test(trimmed)) return false;

  const words = trimmed.match(/[A-Z][A-Z0-9]*/g) ?? [];
  if (words.length === 0) return false;

  const nonAcronymAlpha = words.filter(
    (w) => /^[A-Z]{2,}$/.test(w) && !ALLOWED_UPPERCASE_ACRONYMS.has(w),
  );
  if (nonAcronymAlpha.length === 0 || !nonAcronymAlpha.some((w) => w.length >= 3)) return false;
  return words.length >= 2 ? true : nonAcronymAlpha[0].length >= 4;
}

function collectHeadingPropValueRanges(codeOnly) {
  const ranges = [];
  const propRe = /\b(title|label|heading|header|sectionTitle|eyebrow)\s*=\s*/g;
  let m;
  while ((m = propRe.exec(codeOnly)) !== null) {
    if (!HEADING_PROP_NAMES.has(m[1])) continue;
    let i = m.index + m[0].length;
    if (i >= codeOnly.length) break;
    if (codeOnly[i] === '"' || codeOnly[i] === "'") {
      const q = codeOnly[i];
      const start = i;
      i++;
      while (i < codeOnly.length && codeOnly[i] !== q) i++;
      if (i < codeOnly.length) i++;
      ranges.push([start, i]);
    } else if (codeOnly[i] === "{") {
      const start = i;
      let depth = 1;
      i++;
      while (i < codeOnly.length && depth > 0) {
        if (codeOnly[i] === "{") depth++;
        else if (codeOnly[i] === "}") depth--;
        i++;
      }
      ranges.push([start, i]);
    }
  }
  return ranges;
}

function extractDirectJsxTextChunks(codeOnly, noComments) {
  const chunks = [];
  const openTagRe = /<([A-Z][A-Za-z0-9_.]*)(?=[\s/>])/g;
  let m;
  while ((m = openTagRe.exec(codeOnly)) !== null) {
    const openEnd = findJsxOpenTagEnd(codeOnly, m.index + 1 + m[1].length);
    if (openEnd <= m.index || codeOnly.slice(m.index, openEnd).endsWith("/>")) continue;
    let i = openEnd;
    while (i < noComments.length && noComments[i] !== "<" && noComments[i] !== "{" && noComments[i] !== "}") {
      i++;
    }
    if (i > openEnd && noComments[i] === "<") {
      const text = noComments.slice(openEnd, i);
      if (text.trim().length > 0) chunks.push({ text, start: openEnd, end: i });
    }
  }
  return chunks;
}

export function countNoAllCapsHeading(rel, codeOnly, noComments, stringTokens) {
  let count = 0;
  for (const match of codeOnly.matchAll(LETTER_SPACING_RE)) {
    const val = Number.parseFloat(match[1]);
    if (Number.isFinite(val) && val >= 0.4) count++;
  }
  if (rel.startsWith("src/theme/")) return count;

  const seenSpans = new Set();
  const markSpan = (start, end) => {
    const key = `${start}:${end}`;
    if (seenSpans.has(key)) return false;
    seenSpans.add(key);
    return true;
  };

  if (rel.endsWith(".tsx")) {
    const textSpans = extractTagSpans(codeOnly, "Text", false).map((s) => [s.bodyStart, s.bodyEnd]);
    const activeRanges = [...textSpans, ...collectHeadingPropValueRanges(codeOnly)];
    for (const chunk of extractDirectJsxTextChunks(codeOnly, noComments)) {
      if (isAllCapsHeadingText(chunk.text) && markSpan(chunk.start, chunk.end)) count++;
    }
    for (const tok of stringTokens) {
      if (!activeRanges.some(([s, e]) => tok.start >= s && tok.start < e)) continue;
      if (COMPARISON_PREFIX_RE.test(codeOnly.slice(Math.max(0, tok.start - 24), tok.start))) continue;
      if (isAllCapsHeadingText(tok.value) && markSpan(tok.start, tok.end)) count++;
    }
  } else if (/strings[^/]*\.ts$/i.test(rel)) {
    for (const tok of stringTokens) {
      if (codeOnly.slice(tok.end, Math.min(codeOnly.length, tok.end + 8)).trimStart().startsWith(":")) continue;
      if (COMPARISON_PREFIX_RE.test(codeOnly.slice(Math.max(0, tok.start - 24), tok.start))) continue;
      const words = tok.value.trim().match(/[A-Z][A-Z0-9]*/g) ?? [];
      if (words.length >= 2 && isAllCapsHeadingText(tok.value) && markSpan(tok.start, tok.end)) count++;
    }
  }
  return count;
}

export function countNoEmDashCopy(rel, noComments, stringTokens) {
  let count = 0;
  for (const tok of stringTokens) {
    if (tok.value.includes("\u2014") && tok.value.trim() !== "\u2014") count++;
  }
  if (rel.endsWith(".tsx")) {
    for (const m of noComments.matchAll(/>([^<>{}\n]*\u2014[^<>{}\n]*)</g)) {
      if (m[1].trim() !== "\u2014") count++;
    }
  }
  return count;
}

export function countCountBadge(codeOnly) {
  return (codeOnly.match(COUNT_BADGE_RE) ?? []).length;
}

export function countBoxInBox(rel, codeOnly) {
  if (!rel.endsWith(".tsx") || rel.startsWith("src/primitives/") || !codeOnly.includes("<CardFrame")) {
    return 0;
  }
  let count = 0;
  for (const frame of extractTagSpans(codeOnly, "CardFrame", true)) {
    const body = codeOnly.slice(frame.bodyStart, frame.bodyEnd);
    count += (body.match(/<CardFrame\b/g) ?? []).length;
    count += (body.match(NESTED_BORDER_ONE_RE) ?? []).length;
  }
  return count;
}
