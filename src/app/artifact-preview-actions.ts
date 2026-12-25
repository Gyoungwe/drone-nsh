import type { ArtifactCommentAnchor } from "../client";
import type { ArtifactFormatInfo } from "./artifact-preview-format";
import type { ParsedDelimitedTable } from "./artifact-table-format";

export interface PreviewCommentActionDescriptor {
  readonly testID: string;
  readonly label: string;
  readonly active?: boolean;
  readonly onPress: () => void;
  readonly secondaryTestID?: string;
  readonly secondaryLabel?: string;
  readonly onSecondary?: () => void;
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
        : (opts.isZh ? "+ 定点批注 (C)" : "+ Pin Comment (C)"),
      active: opts.annotateMode,
      onPress: opts.onToggleAnnotate,
      secondaryTestID: "artifact-comment-add-image-btn",
      secondaryLabel: opts.isZh ? "+ 整图批注" : "+ Whole Image",
      onSecondary: () => opts.onSetPendingAnchor({ kind: "image" }),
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
      secondaryTestID: "artifact-comment-add-web-page-btn",
      secondaryLabel: opts.isZh ? "+ 整页批注" : "+ Comment Page",
      onSecondary: () => opts.onSetPendingAnchor({ kind: "block" }),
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
          exact: opts.lastTableSelection.trim() || undefined,
        }),
    };
  }
  return null;
}

export function stepBoundedZoom(current: number, direction: "in" | "out", min = 0.5, max = 3): number {
  const next = direction === "in" ? current * 1.25 : current / 1.25;
  return Math.max(min, Math.min(max, Math.round(next * 100) / 100));
}

export function buildMarkdownQuoteAnchor(
  sel: { readonly text: string; readonly start?: number; readonly end?: number },
  plain: string,
): ArtifactCommentAnchor | null {
  const exact = sel.text.trim();
  if (!exact) return null;
  const lead = sel.text.indexOf(exact);
  const startOffset = sel.start !== undefined && lead >= 0 ? sel.start + lead : sel.start;
  const endOffset = startOffset !== undefined ? startOffset + exact.length : sel.end;
  const prefix = startOffset !== undefined && startOffset > 0 ? plain.slice(Math.max(0, startOffset - 24), startOffset) : undefined;
  const suffix = endOffset !== undefined ? plain.slice(endOffset, endOffset + 24) : undefined;
  return { kind: "quote", exact, startOffset, endOffset, prefix, suffix };
}
