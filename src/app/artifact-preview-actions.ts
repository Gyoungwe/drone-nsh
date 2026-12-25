import type { ArtifactCommentAnchor, ArtifactCommentRef } from "../client";
import type { EditorSelection } from "nsh/base";
import type { ArtifactFormatInfo } from "./artifact-preview-format";
import type { ParsedDelimitedTable } from "./artifact-table-format";

export interface PreviewCommentActionDescriptor {
  readonly testID: string;
  readonly label: string;
  readonly active?: boolean;
  readonly onPress: () => void;
}

export const MAX_ANCHOR_EXACT_LENGTH = 500;
export const MAX_ANCHOR_AFFIX_LENGTH = 128;

/** Strips NUL bytes, trims, and caps anchor `exact` text to backend `MAX_COMMENT_EXACT_LENGTH` (500). */
export function sanitizeAnchorText(raw: string | undefined, maxLen = MAX_ANCHOR_EXACT_LENGTH): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/\0/g, "").trim();
  if (!cleaned) return undefined;
  return cleaned.length > maxLen ? cleaned.slice(0, maxLen) : cleaned;
}

/** Strips NUL bytes and caps contextual `prefix`/`suffix` without trimming boundary whitespace. */
export function sanitizeAnchorAffix(
  raw: string | undefined,
  side: "prefix" | "suffix",
  maxLen = MAX_ANCHOR_AFFIX_LENGTH,
): string | undefined {
  if (typeof raw !== "string") return undefined;
  const cleaned = raw.replace(/\0/g, "");
  if (!cleaned) return undefined;
  if (cleaned.length <= maxLen) return cleaned;
  return side === "prefix" ? cleaned.slice(-maxLen) : cleaned.slice(0, maxLen);
}

export function buildPreviewBadgeText(opts: {
  readonly fmt: ArtifactFormatInfo;
  readonly isZh: boolean;
  readonly isContentReady: boolean;
  readonly parsedTable: ParsedDelimitedTable | null;
  readonly pdfPage: number;
  readonly pdfPageCount: number;
}): string {
  const base = opts.isZh ? opts.fmt.labelZh : opts.fmt.labelEn;
  if (opts.fmt.kind === "table" && opts.isContentReady && opts.parsedTable && opts.parsedTable.totalCols > 0) {
    return opts.isZh
      ? `${base} · ${opts.parsedTable.totalRows}行×${opts.parsedTable.totalCols}列`
      : `${base} · ${opts.parsedTable.totalRows}×${opts.parsedTable.totalCols}`;
  }
  if (opts.fmt.kind === "pdf" && opts.pdfPageCount > 0) {
    return opts.isZh
      ? `PDF · 第 ${opts.pdfPage}/${opts.pdfPageCount} 页`
      : `PDF · Page ${opts.pdfPage}/${opts.pdfPageCount}`;
  }
  return base;
}

export function buildPreviewCommentAction(opts: {
  readonly fmt: ArtifactFormatInfo;
  readonly isZh: boolean;
  readonly isContentReady: boolean;
  readonly isTabularData: boolean;
  readonly viewMode: "rendered" | "source";
  readonly annotateMode: boolean;
  readonly pdfPage: number;
  readonly lastTableSelection: string;
  readonly onToggleAnnotate: () => void;
  readonly onSetPendingAnchor: (anchor: ArtifactCommentAnchor) => void;
}): PreviewCommentActionDescriptor | null {
  if (!opts.isContentReady) return null;
  if (opts.fmt.kind === "image") {
    return {
      testID: "artifact-comment-toggle-pin-btn",
      label: opts.annotateMode
        ? (opts.isZh ? "退出批注 (Esc)" : "Exit Annotate (Esc)")
        : (opts.isZh ? "+ 批注 (C)" : "+ Annotate (C)"),
      active: opts.annotateMode,
      onPress: opts.onToggleAnnotate,
    };
  }
  if (opts.fmt.kind === "html" && opts.viewMode === "rendered") {
    return {
      testID: "artifact-comment-toggle-web-picker-btn",
      label: opts.annotateMode
        ? (opts.isZh ? "退出拾取 (Esc)" : "Exit Picker (Esc)")
        : (opts.isZh ? "+ 拾取元素 (C)" : "+ Pick Element (C)"),
      active: opts.annotateMode,
      onPress: opts.onToggleAnnotate,
    };
  }
  if (opts.fmt.kind === "pdf") {
    return {
      testID: "artifact-comment-add-page-btn",
      label: opts.isZh ? `+ 按页批注 (P${opts.pdfPage})` : `+ Comment Page ${opts.pdfPage}`,
      onPress: () => opts.onSetPendingAnchor({ kind: "page", page: opts.pdfPage }),
    };
  }
  if (opts.isTabularData) {
    return {
      testID: "artifact-comment-add-table-btn",
      label: opts.isZh ? "+ 批注选中行" : "+ Comment Rows",
      onPress: () =>
        opts.onSetPendingAnchor({
          kind: "table_row",
          exact: sanitizeAnchorText(opts.lastTableSelection),
        }),
    };
  }
  return null;
}

export const TEXT_ZOOM_MIN = 0.8;
export const TEXT_ZOOM_MAX = 1.6;
export const TEXT_ZOOM_STEP = 0.1;

export function clampTextZoom(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.max(TEXT_ZOOM_MIN, Math.min(TEXT_ZOOM_MAX, Math.round(scale * 10) / 10));
}

export function stepTextZoom(current: number, direction: "in" | "out"): number {
  const safe = clampTextZoom(current);
  const delta = direction === "in" ? TEXT_ZOOM_STEP : -TEXT_ZOOM_STEP;
  return clampTextZoom(safe + delta);
}

export function computeScaledFontSize(baseSize: number, scale: number): number {
  return Math.max(10, Math.round(baseSize * clampTextZoom(scale)));
}

export function isTextZoomablePreview(opts: {
  readonly kind: ArtifactFormatInfo["kind"];
  readonly isCodeEditable: boolean;
  readonly isTabularData: boolean;
  readonly showSourceView: boolean;
}): boolean {
  if (opts.showSourceView) return true;
  if (opts.kind === "markdown" || opts.kind === "text") return true;
  return opts.isCodeEditable || opts.isTabularData;
}

export interface QuickAnnotateDispatchContext {
  readonly kind: ArtifactFormatInfo["kind"];
  readonly viewMode: "rendered" | "source";
  readonly showSourceView: boolean;
  readonly isCodeEditable: boolean;
  readonly isTabularData: boolean;
  readonly hasSelection: boolean;
  readonly pdfPage: number;
  readonly activeCodeLine: number | null;
  readonly lastTableSelection: string;
  readonly onToggleVisualAnnotate: () => void;
  readonly onCommentSelection: () => void;
  readonly onCommentFullDocument: () => void;
  readonly onCommentCodeLine: (line1: number) => void;
  readonly onCommentTableRow: (exact?: string) => void;
  readonly onCommentPdfPage: (page: number) => void;
}

/**
 * Unified press-`C` quick-annotate dispatcher across all 7 artifact formats (`when: "notEditing"`):
 * - Image / HTML(rendered): toggle visual annotate / element picker mode
 * - Markdown(rendered) / Plain text & source: quote selection if selected, else full-doc `block`
 * - Code / JSON: trigger inline line comment on focused line (default L1)
 * - CSV / TSV table: open `table_row` comment
 * - PDF: open `page` comment for current page
 */
export function dispatchQuickAnnotateShortcut(ctx: QuickAnnotateDispatchContext): boolean {
  if (ctx.kind === "image" || (ctx.kind === "html" && ctx.viewMode === "rendered")) {
    ctx.onToggleVisualAnnotate();
    return true;
  }
  if (ctx.showSourceView || (ctx.kind === "markdown" && ctx.viewMode === "rendered")) {
    if (ctx.hasSelection) ctx.onCommentSelection();
    else ctx.onCommentFullDocument();
    return true;
  }
  if (ctx.isCodeEditable && ctx.viewMode === "rendered") {
    ctx.onCommentCodeLine(Math.max(1, ctx.activeCodeLine ?? 1));
    return true;
  }
  if (ctx.isTabularData && ctx.viewMode === "rendered") {
    ctx.onCommentTableRow(ctx.lastTableSelection.trim() || undefined);
    return true;
  }
  if (ctx.kind === "pdf") {
    ctx.onCommentPdfPage(Math.max(1, ctx.pdfPage));
    return true;
  }
  return false;
}

export function stepBoundedZoom(current: number, direction: "in" | "out", min = 0.5, max = 3): number {
  const next = direction === "in" ? current * 1.25 : current / 1.25;
  return Math.max(min, Math.min(max, Math.round(next * 100) / 100));
}

/** Balanced first-screen height for embedded HTML/SVG `<WebView>` so the comment panel stays visible. */
export function computeHtmlPreviewHeight(previewMaxHeight: number, hasCommentPanel: boolean): number {
  const factor = hasCommentPanel ? 0.56 : 0.7;
  return Math.max(280, Math.min(460, Math.round(previewMaxHeight * factor)));
}

export function buildMarkdownQuoteAnchor(
  sel: { readonly text: string; readonly start?: number; readonly end?: number },
  plain: string,
): ArtifactCommentAnchor | null {
  const rawExact = sel.text.trim();
  const exact = sanitizeAnchorText(rawExact, MAX_ANCHOR_EXACT_LENGTH);
  if (!exact) return null;
  const lead = sel.text.indexOf(rawExact);
  const startOffset = sel.start !== undefined && lead >= 0 ? sel.start + lead : sel.start;
  const endOffset = startOffset !== undefined ? startOffset + rawExact.length : sel.end;
  const prefix = startOffset !== undefined && startOffset > 0
    ? sanitizeAnchorAffix(plain.slice(Math.max(0, startOffset - 24), startOffset), "prefix")
    : undefined;
  const suffix = endOffset !== undefined
    ? sanitizeAnchorAffix(plain.slice(endOffset, endOffset + 24), "suffix")
    : undefined;
  return { kind: "quote", exact, startOffset, endOffset, prefix, suffix };
}

/** Extracts selected text and 1-based line bounds from native `<Editor>` selections. */
export function extractCodeSelection(
  content: string,
  selections: readonly EditorSelection[],
): { readonly text: string; readonly startLine: number; readonly endLine: number } | null {
  const primary = selections[0];
  if (!primary) return null;
  const a = primary.anchor;
  const b = primary.head;
  if (a.line === b.line && a.column === b.column) return null;
  const forward = a.line < b.line || (a.line === b.line && a.column <= b.column);
  const start = forward ? a : b;
  const end = forward ? b : a;
  const lines = content.split("\n");
  if (lines.length === 0) return null;
  const sLine = Math.max(0, Math.min(lines.length - 1, start.line));
  const eLine = Math.max(sLine, Math.min(lines.length - 1, end.line));
  let text = "";
  if (sLine === eLine) {
    text = (lines[sLine] ?? "").slice(Math.max(0, start.column), Math.max(0, end.column));
  } else {
    const parts: string[] = [
      (lines[sLine] ?? "").slice(Math.max(0, start.column)),
      ...lines.slice(sLine + 1, eLine),
      (lines[eLine] ?? "").slice(0, Math.max(0, end.column)),
    ];
    text = parts.join("\n");
  }
  if (!text.trim()) return null;
  return { text, startLine: sLine + 1, endLine: eLine + 1 };
}

let selectionQuoteSeq = 0;

/**
 * Builds a lightweight, path-safe `ArtifactCommentRef` for direct `引用 ⌘L` staging into the composer.
 * Never embeds absolute paths and carries exact quoted text + relative line/offset anchor for the model.
 */
export function buildSelectionQuoteRef(opts: {
  readonly relativePath: string;
  readonly anchor: ArtifactCommentAnchor;
  readonly text: string;
}): ArtifactCommentRef | null {
  const exact = sanitizeAnchorText(opts.text, MAX_ANCHOR_EXACT_LENGTH);
  const rel = opts.relativePath.replaceAll("\\", "/").replace(/^\/+/, "").trim();
  if (!exact || !rel) return null;
  const compact = exact.replace(/\s+/g, " ");
  const body = compact.length > 160 ? `${compact.slice(0, 159)}…` : compact;
  return {
    id: `quote-${Date.now()}-${++selectionQuoteSeq}`,
    relativePath: rel,
    anchor: { ...opts.anchor, exact: opts.anchor.exact ?? exact },
    body,
  };
}
