import { computed, Scroll, View, type ContextMenuEvent } from "nsh";
import {
  TextView,
  type TextViewDocument,
  type TextViewInline,
  type TextViewMenuItem,
  type TextViewRange,
  type TextViewRef,
  type TextViewSelectionEvent,
} from "nsh/base";
import type { ArtifactComment } from "../client";
import { language } from "../i18n";
import { openSafePreviewLink } from "../screens/ops/doc-preview";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { buildMarkdownTextViewContextMenu } from "./artifact-context-menu";
import { buildHighlightedMarkdownDocument } from "./artifact-markdown-highlight";
import { ArtifactCommentSelectionBar, type MarkdownSelectionDraft } from "./ArtifactCommentPopover";
import { ArtifactMarginCommentGutter, type MarginCommentCluster } from "./ArtifactMarginCommentGutter";
import { computeScaledFontSize } from "./artifact-preview-actions";

/** Normalizes raw plain-text content for deterministic offset math and TextView rendering. */
export function normalizePlainTextContent(raw: string, emptyFallback: string): string {
  const text = raw.replace(/\r\n?/g, "\n");
  return text.length > 0 ? text : emptyFallback;
}

/**
 * Builds a pure plain-text `TextViewDocument` (zero Markdown parsing, zero link execution,
 * zero HTML interpretation) using a single paragraph with explicit `{ type: "break" }` nodes
 * so users can drag-select across multiple lines seamlessly.
 */
export function buildPlainTextDocument(raw: string, emptyFallback = "(Empty file)"): TextViewDocument {
  const normalized = normalizePlainTextContent(raw, emptyFallback);
  const lines = normalized.split("\n");
  const inline: TextViewInline[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (i > 0) inline.push({ type: "break" });
    const line = lines[i] ?? "";
    if (line.length > 0) inline.push({ type: "text", text: line });
  }
  if (inline.length === 0) inline.push({ type: "text", text: emptyFallback });
  return { blocks: [{ type: "paragraph", content: inline }] };
}

/** Builds the unified `TextView` contextMenu descriptor list for plain-text / source views. */
export function buildPlainTextViewContextMenu(
  zh: boolean,
  supportsSourceToggle: boolean,
  hasPath: boolean,
): TextViewMenuItem[] {
  const items: TextViewMenuItem[] = [
    { id: "copy", label: zh ? "复制选中内容" : "Copy Selection" },
    { id: "addComment", label: zh ? "对选中内容添加批注" : "Add Comment to Selection" },
    { id: "addFullComment", label: zh ? "对全文添加批注" : "Comment Whole Document" },
  ];
  if (supportsSourceToggle) {
    items.push({ id: "toggleViewMode", label: zh ? "切换渲染视图" : "Switch to Rendered View" });
  }
  items.push(
    { id: "zoomIn", label: zh ? "放大字号 (⌘+)" : "Increase Font Size (⌘+)" },
    { id: "zoomOut", label: zh ? "缩小字号 (⌘-)" : "Decrease Font Size (⌘-)" },
    { id: "zoomReset", label: zh ? "重置字号 (⌘0)" : "Reset Font Size (⌘0)" },
    { id: "copyContent", label: zh ? "复制文件内容" : "Copy File Content" },
  );
  if (hasPath) {
    items.push(
      { id: "copyPath", label: zh ? "复制文件路径" : "Copy File Path" },
      { id: "revealInFolder", label: zh ? "在访达中显示" : "Reveal in Folder" },
      { id: "openExternal", label: zh ? "用系统默认应用打开" : "Open with Default App" },
    );
  }
  return items;
}

function toSelectionDraft(e: TextViewSelectionEvent): MarkdownSelectionDraft | null {
  if (e.dragging || !e.text.trim()) return null;
  const start = typeof e.start === "number" ? e.start : undefined;
  const b = e.bounds;
  return {
    text: e.text,
    start,
    end: start !== undefined ? start + e.text.length : undefined,
    bounds: b ? { x: b.origin.x, y: b.origin.y, width: b.size.width, height: b.size.height } : undefined,
  };
}

export interface ArtifactTextPreviewProps {
  readonly content: string;
  readonly maxHeight: number;
  readonly fontScale: number;
  readonly searchMatches: TextViewRange[];
  readonly currentSearchMatch: number | null;
  readonly selection: MarkdownSelectionDraft | null;
  readonly comments?: readonly ArtifactComment[];
  readonly activeCommentId?: string | null;
  readonly hasPendingDraft?: boolean;
  readonly pendingTopY?: number;
  readonly supportsSourceToggle: boolean;
  readonly hasPath: boolean;
  readonly onTextViewRef?: (ref: TextViewRef | undefined) => void;
  readonly onSelectionChange: (sel: MarkdownSelectionDraft | null) => void;
  readonly onAddSelectionComment: (sel: MarkdownSelectionDraft) => void;
  readonly onQuoteSelection?: (sel: MarkdownSelectionDraft) => void;
  readonly onSelectCommentCluster?: (cluster: MarginCommentCluster) => void;
  readonly onAddFullComment: () => void;
  readonly onToggleViewMode?: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomReset: () => void;
  readonly onCopyContent: () => void;
  readonly onCopyPath: () => void;
  readonly onRevealInFolder: () => void;
  readonly onOpenExternal: () => void;
  readonly onOuterContextMenu: (e: ContextMenuEvent) => void;
}

/**
 * Selectable plain-text & source-mode previewer built on native `<TextView document={...} />`.
 * Features soft highlight for commented spans, right-margin circular comment bubble gutter,
 * and floating dual-button selection pill (`评论 C` | `引用 ⌘L`).
 */
export function ArtifactTextPreview(props: ArtifactTextPreviewProps) {
  const isZh = () => language() === "zh";
  const emptyLabel = () => (isZh() ? "(空文件)" : "(Empty file)");
  const normalizedText = () => normalizePlainTextContent(props.content, emptyLabel());
  const doc = () => buildPlainTextDocument(props.content, emptyLabel());
  const scaledFontSize = () => computeScaledFontSize(TYPOGRAPHY.fontSize.xs, props.fontScale);
  const scaledLineHeight = () => Math.round(scaledFontSize() * 1.45);

  return (
    <View style={{ width: "100%", position: "relative" }}>
      <View style={{ width: "100%", flexDirection: "row", alignItems: "stretch", gap: 4 }}>
        <Scroll
          onContextMenu={props.onOuterContextMenu}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: Math.min(props.maxHeight, 180),
            maxHeight: props.maxHeight,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 10,
          }}
        >
          <View testID="artifact-preview-code">
            <TextView
              ref={(r) => props.onTextViewRef?.(r)}
              document={doc()}
              selectable={true}
              searchMatches={props.searchMatches}
              currentSearchMatch={props.currentSearchMatch}
              onSelectionChange={(e) => {
                const draft = toSelectionDraft(e);
                if (draft) props.onSelectionChange(draft);
                else if (!e.text.trim()) props.onSelectionChange(null);
              }}
              contextMenu={[]}
              onContextMenu={props.onOuterContextMenu}
              styles={{
                paragraph: {
                  fontFamily: "monospace",
                  fontSize: scaledFontSize(),
                  lineHeight: scaledLineHeight(),
                  color: palette().ink,
                },
                searchMatch: { backgroundColor: palette().infoSurface },
                currentSearchMatch: { backgroundColor: palette().chips.paper.bg },
              }}
            />
          </View>
        </Scroll>

        <ArtifactMarginCommentGutter
          comments={props.comments ?? []}
          activeCommentId={props.activeCommentId}
          plainText={normalizedText()}
          totalLines={normalizedText().split("\n").length}
          containerHeight={props.maxHeight}
          hasPendingDraft={props.hasPendingDraft}
          pendingTopY={props.pendingTopY}
          onSelectCluster={(cluster) => props.onSelectCommentCluster?.(cluster)}
        />
      </View>

      <ArtifactCommentSelectionBar
        selection={props.selection}
        containerHeight={props.maxHeight}
        rightOffset={(props.comments ?? []).some((c) => c.status !== "outdated" && !c.archivedHistory) || props.hasPendingDraft ? 42 : 14}
        onAddComment={props.onAddSelectionComment}
        onQuoteSelection={props.onQuoteSelection}
        onDismiss={() => props.onSelectionChange(null)}
      />
    </View>
  );
}

export interface ArtifactMarkdownPreviewProps {
  readonly markdown: string;
  readonly plainText?: string;
  readonly maxHeight: number;
  readonly fontScale: number;
  readonly searchMatches: TextViewRange[];
  readonly currentSearchMatch: number | null;
  readonly selection: MarkdownSelectionDraft | null;
  readonly comments?: readonly ArtifactComment[];
  readonly activeCommentId?: string | null;
  readonly hasPendingDraft?: boolean;
  readonly pendingTopY?: number;
  readonly viewMode: "rendered" | "source";
  readonly hasPath: boolean;
  readonly readOnly?: boolean;
  readonly onTextViewRef?: (ref: TextViewRef | undefined) => void;
  readonly onSelectionChange: (sel: MarkdownSelectionDraft | null) => void;
  readonly onAddSelectionComment: (sel: MarkdownSelectionDraft) => void;
  readonly onQuoteSelection?: (sel: MarkdownSelectionDraft) => void;
  readonly onSelectCommentCluster?: (cluster: MarginCommentCluster) => void;
  readonly onAddFullComment: () => void;
  readonly onToggleViewMode: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomReset: () => void;
  readonly onCopyContent: () => void;
  readonly onCopyPath: () => void;
  readonly onRevealInFolder: () => void;
  readonly onOpenExternal: () => void;
  readonly onOuterContextMenu: (e: ContextMenuEvent) => void;
}

/** Rendered Markdown preview with soft commented-text highlight, right-margin bubbles, and floating dual-button selection pill. */
export function ArtifactMarkdownPreview(props: ArtifactMarkdownPreviewProps) {
  const isZh = () => language() === "zh";
  const highlighted = computed(() =>
    buildHighlightedMarkdownDocument(props.markdown, props.comments ?? [], {
      activeCommentId: props.activeCommentId,
      highlightColor: palette().infoSurface,
      activeHighlightColor: palette().chips.paper.bg,
      parseOptions: { math: true, alerts: true, links: true, html: false, images: false },
    }),
  );
  const plain = () => props.plainText ?? highlighted().plainText;
  const tableCellFont = () => computeScaledFontSize(TYPOGRAPHY.fontSize.xs, props.fontScale);
  const tableCellLine = () => computeScaledFontSize(17, props.fontScale);

  return (
    <View style={{ width: "100%", position: "relative" }}>
      <View style={{ width: "100%", flexDirection: "row", alignItems: "stretch", gap: 4 }}>
        <Scroll
          onContextMenu={props.onOuterContextMenu}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: Math.min(props.maxHeight, 180),
            maxHeight: props.maxHeight,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            paddingHorizontal: 12,
            paddingVertical: 10,
          }}
        >
          <View testID="artifact-preview-markdown" style={{ width: "100%", minWidth: 0 }}>
            <TextView
              ref={(r) => props.onTextViewRef?.(r)}
              document={highlighted().doc ?? undefined}
              markdown={highlighted().doc ? undefined : props.markdown}
              selectable={true}
              tableScrollbar={true}
              searchMatches={props.searchMatches}
              currentSearchMatch={props.currentSearchMatch}
              style={{ width: "100%", minWidth: 0 }}
              onSelectionChange={(e) => {
                const draft = toSelectionDraft(e);
                if (draft) props.onSelectionChange(draft);
                else if (!e.text.trim()) props.onSelectionChange(null);
              }}
              contextMenu={buildMarkdownTextViewContextMenu(isZh(), props.viewMode, props.hasPath, Boolean(props.readOnly))}
              onContextMenuSelect={(e) => {
                if (e.id === "addComment") { const sel = props.selection; if (sel?.text.trim()) props.onAddSelectionComment(sel); }
                else if (e.id === "addFullComment") props.onAddFullComment();
                else if (e.id === "toggleViewMode") props.onToggleViewMode();
                else if (e.id === "zoomIn") props.onZoomIn();
                else if (e.id === "zoomOut") props.onZoomOut();
                else if (e.id === "zoomReset") props.onZoomReset();
                else if (e.id === "copyContent") props.onCopyContent();
                else if (e.id === "copyPath") props.onCopyPath();
                else if (e.id === "revealInFolder" && !props.readOnly) props.onRevealInFolder();
                else if (e.id === "openExternal" && !props.readOnly) props.onOpenExternal();
              }}
              onLinkPress={(e) => openSafePreviewLink(e.url)}
              options={{ math: true, alerts: true, links: true, html: false, images: false }}
              codeBlockActions={[{ id: "copy" }]}
              styles={{
                heading1: { fontSize: computeScaledFontSize(15, props.fontScale), fontWeight: "600", lineHeight: computeScaledFontSize(22, props.fontScale), color: palette().ink },
                heading2: { fontSize: computeScaledFontSize(TYPOGRAPHY.fontSize.md, props.fontScale), fontWeight: "600", lineHeight: computeScaledFontSize(20, props.fontScale), color: palette().ink },
                heading3: { fontSize: computeScaledFontSize(TYPOGRAPHY.fontSize.sm, props.fontScale), fontWeight: "600", lineHeight: computeScaledFontSize(18, props.fontScale), color: palette().ink },
                paragraph: { color: palette().ink, fontSize: computeScaledFontSize(TYPOGRAPHY.fontSize.sm, props.fontScale), lineHeight: computeScaledFontSize(19, props.fontScale) },
                highlight: { backgroundColor: palette().infoSurface },
                searchMatch: { backgroundColor: palette().infoSurface },
                currentSearchMatch: { backgroundColor: palette().chips.paper.bg },
                table: { width: "100%", maxWidth: "100%", minWidth: 0, marginVertical: 6, borderRadius: RADIUS.control },
                tableScroll: { width: "100%", maxWidth: "100%", minWidth: 0 },
                tableGrid: { borderWidth: 1, borderColor: palette().border, borderRadius: RADIUS.control, backgroundColor: palette().surface },
                tableHead: { backgroundColor: palette().surfaceSubtle, borderBottomWidth: 1, borderBottomColor: palette().borderStrong },
                tableRow: { borderBottomWidth: 1, borderBottomColor: palette().border },
                tableHeaderCell: { fontSize: tableCellFont(), lineHeight: tableCellLine(), fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.smOptical, borderRightWidth: 1, borderRightColor: palette().border },
                tableCell: { fontSize: tableCellFont(), lineHeight: tableCellLine(), color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums], paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.smOptical, borderRightWidth: 1, borderRightColor: palette().border },
              }}
            />
          </View>
        </Scroll>

        <ArtifactMarginCommentGutter
          comments={props.comments ?? []}
          activeCommentId={props.activeCommentId}
          plainText={plain()}
          totalLines={plain().split("\n").length}
          containerHeight={props.maxHeight}
          hasPendingDraft={props.hasPendingDraft}
          pendingTopY={props.pendingTopY}
          onSelectCluster={(cluster) => props.onSelectCommentCluster?.(cluster)}
        />
      </View>

      <ArtifactCommentSelectionBar
        selection={props.selection}
        containerHeight={props.maxHeight}
        rightOffset={(props.comments ?? []).some((c) => c.status !== "outdated" && !c.archivedHistory) || props.hasPendingDraft ? 42 : 14}
        onAddComment={props.onAddSelectionComment}
        onQuoteSelection={props.onQuoteSelection}
        onDismiss={() => props.onSelectionChange(null)}
      />
    </View>
  );
}
