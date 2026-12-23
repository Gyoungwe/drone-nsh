import { Clipboard, effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { TextView, type TextViewRef } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../client";
import { language } from "../i18n";
import { MetaTag, V2Button } from "../primitives";
import { openLocalAttachment } from "../screens/conversation/files";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "../screens/ops/doc-preview";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import {
  activeCommentsRuntime,
  buildTextViewSearchMatches,
  createArtifactCommentsStore,
  isArtifactReadyForCommentJump,
  matchesArtifactCommentJumpPath,
  pendingCommentJump,
  requestDirectCommentSubmit,
  resolveRelativeArtifactPath,
  stageCommentRefs,
  toArtifactCommentRef,
} from "./artifact-comments-store";
import { ArtifactCommentPopover, ArtifactCommentSelectionBar, type MarkdownSelectionDraft } from "./ArtifactCommentPopover";
import { buildHtmlPreviewDocument, detectArtifactFormat, formatJsonContent, parseDelimitedTable } from "./artifact-preview-format";
import { ArtifactCodeEditor, detectCodeEditorLanguage } from "./ArtifactCodeEditor";
import { ArtifactDataTablePreview, isTabDelimitedText } from "./ArtifactDataTablePreview";
import { ArtifactImagePreview } from "./ArtifactImagePreview";
import { ArtifactPdfPreview } from "./ArtifactPdfPreview";
import type { ArtifactPreviewState } from "./use-drone-app";

export interface ArtifactPreviewSlotProps {
  readonly artifact: ArtifactPreviewState;
  readonly onClose: () => void;
  readonly onSaveFile?: (path: string, content: string) => Promise<void> | void;
  readonly onCiteSelection?: (markdown: string) => void;
  readonly onSubmitComments?: (items: readonly ArtifactComment[]) => void;
  readonly onStageComments?: (items: readonly ArtifactComment[]) => void;
  readonly client?: DroneClient;
  readonly projectCwd?: string;
  readonly sessionId?: string | null;
}

/** Shared vertical viewport budget for all right-rail previewers (Markdown, JSON/Code, Image, PDF, HTML/SVG). */
export function computeArtifactPreviewHeight(windowHeight: number): number {
  return Math.max(360, windowHeight - 210);
}

export function ArtifactPreviewSlot(props: ArtifactPreviewSlotProps) {
  const isZh = () => language() === "zh";
  const viewMode = signal<"rendered" | "source">("rendered");
  const copied = signal(false);
  const pdfPage = signal(1);
  const pdfPageCount = signal(0);
  const mdSelection = signal<MarkdownSelectionDraft | null>(null);
  const pendingAnchor = signal<ArtifactCommentAnchor | null>(null);
  const activeCommentId = signal<string | null>(null);
  const activeMatchIndex = signal<number | null>(null);
  const activeCodeLine = signal<number | null>(null);
  const lastTableSelection = signal<string>("");
  let textViewRef: TextViewRef | undefined;
  let lastJumpSeq = 0;

  const fmt = () => detectArtifactFormat(props.artifact.path || props.artifact.title);
  const previewMaxHeight = () => computeArtifactPreviewHeight(windowSize().height);
  const effectiveClient = () => props.client ?? activeCommentsRuntime().client;
  const effectiveCwd = () => props.projectCwd ?? activeCommentsRuntime().projectCwd;
  const effectiveSessionId = () => props.sessionId ?? activeCommentsRuntime().sessionId;
  const relativePath = () => resolveRelativeArtifactPath(effectiveCwd(), props.artifact.path || props.artifact.title);

  const commentsStore = createArtifactCommentsStore({
    client: effectiveClient,
    projectCwd: effectiveCwd,
    relativePath,
    sessionId: effectiveSessionId,
  });

  effect(() => {
    void props.artifact.id;
    void props.artifact.path;
    viewMode.set("rendered");
    copied.set(false);
    pdfPage.set(1);
    pdfPageCount.set(0);
    mdSelection.set(null);
    pendingAnchor.set(null);
    activeCommentId.set(null);
    activeMatchIndex.set(null);
    activeCodeLine.set(null);
    lastTableSelection.set("");
    void commentsStore.load(true);
  });

  const parsedTable = () => {
    const currentFmt = fmt();
    if (currentFmt.kind !== "table") return null;
    return parseDelimitedTable(props.artifact.content ?? "", currentFmt.delimiter ?? ",");
  };

  const formattedJson = () => {
    const currentFmt = fmt();
    if (currentFmt.kind !== "json") return null;
    return formatJsonContent(props.artifact.content ?? "", currentFmt.isJsonl);
  };

  const renderedMarkdown = () =>
    (props.artifact.content ?? "").trim()
      ? sanitizeBotDocPreviewMarkdown(props.artifact.content ?? "")
      : (isZh() ? "*（空 Markdown 文档）*" : "*(Empty Markdown document)*");

  const markdownPlainText = () => {
    const md = renderedMarkdown();
    try {
      if (typeof TextView.parse === "function" && typeof TextView.plainText === "function") {
        return TextView.plainText(TextView.parse(md, { math: true, alerts: true, links: true }));
      }
    } catch {
      // Fallback to raw markdown text in headless/test environments.
    }
    return md;
  };

  const markdownMatches = () => buildTextViewSearchMatches(markdownPlainText(), commentsStore.comments());

  const handleJumpToComment = (comment: ArtifactComment) => {
    activeCommentId.set(comment.id);
    if (fmt().kind === "markdown") {
      const info = markdownMatches(), idx = info.matchIndexById.get(comment.id);
      if (idx !== undefined && info.matches[idx]) {
        const range = info.matches[idx]!, p = props.artifact.path;
        activeMatchIndex.set(idx);
        if (textViewRef) textViewRef.revealRange(range); else queueMicrotask(() => { if (props.artifact.path === p) textViewRef?.revealRange(range); });
      }
    } else if (comment.anchor.startLine != null) activeCodeLine.set(comment.anchor.startLine);
    else if (fmt().kind === "pdf" && comment.anchor.page != null) pdfPage.set(comment.anchor.page);
  };

  effect(() => {
    const target = pendingCommentJump();
    if (!target || target.seq <= lastJumpSeq || !isArtifactReadyForCommentJump(props.artifact)) return;
    if (!matchesArtifactCommentJumpPath(props.artifact.path, relativePath(), target.relativePath)) return;
    const hit = commentsStore.comments().find((c) => c.id === target.commentId);
    if (hit) { lastJumpSeq = target.seq; handleJumpToComment(hit); return; }
    if (!commentsStore.loading()) {
      lastJumpSeq = target.seq;
      if (target.anchor.startLine != null) activeCodeLine.set(target.anchor.startLine);
      else if (fmt().kind === "pdf" && target.anchor.page != null) pdfPage.set(target.anchor.page);
    }
  });

  const badgeText = (): string => {
    const currentFmt = fmt();
    const base = isZh() ? currentFmt.labelZh : currentFmt.labelEn;
    if (currentFmt.kind === "table" && !props.artifact.loading && !props.artifact.error) {
      const tbl = parsedTable();
      if (tbl && tbl.totalCols > 0) {
        return isZh() ? `${base} · ${tbl.totalRows}行×${tbl.totalCols}列` : `${base} · ${tbl.totalRows}×${tbl.totalCols}`;
      }
    }
    if (currentFmt.kind === "pdf" && pdfPageCount() > 0) {
      return isZh() ? `PDF · 第 ${pdfPage()}/${pdfPageCount()} 页` : `PDF · Page ${pdfPage()}/${pdfPageCount()}`;
    }
    return base;
  };

  const canCopyText = () =>
    !fmt().skipTextRead && !props.artifact.loading && !props.artifact.error && typeof props.artifact.content === "string";

  const handleCopy = () => {
    void Clipboard.writeText(props.artifact.content ?? "")
      .then((res) => { if (res === "written") { copied.set(true); setTimeout(() => copied.set(false), 1600); } })
      .catch(() => {});
  };

  const handleOpenExternal = () => {
    if (props.artifact.path) void openLocalAttachment(props.artifact.path, { activeCwd: effectiveCwd() });
  };

  const openSelectionComment = (sel: MarkdownSelectionDraft) => {
    const exact = sel.text.trim();
    if (!exact) return;
    const plain = markdownPlainText();
    const lead = sel.text.indexOf(exact);
    const startOffset = sel.start !== undefined && lead >= 0 ? sel.start + lead : sel.start;
    const endOffset = startOffset !== undefined ? startOffset + exact.length : sel.end;
    const prefix = startOffset !== undefined && startOffset > 0 ? plain.slice(Math.max(0, startOffset - 24), startOffset) : undefined;
    const suffix = endOffset !== undefined ? plain.slice(endOffset, endOffset + 24) : undefined;
    pendingAnchor.set({ kind: "quote", exact, startOffset, endOffset, prefix, suffix });
    mdSelection.set(null);
  };

  const isContentReady = () => !props.artifact.loading && !props.artifact.error;
  const isCodeEditable = () =>
    fmt().kind === "code" || fmt().kind === "json" || detectCodeEditorLanguage(props.artifact.path || props.artifact.title).isCode;
  const isTabularData = () =>
    fmt().kind === "table" || (fmt().ext === "txt" && isTabDelimitedText(props.artifact.content ?? ""));
  const showSourceView = () =>
    isContentReady() && !fmt().skipTextRead && ((fmt().kind === "text" && !isCodeEditable() && !isTabularData()) || viewMode() === "source");

  return (
    <View testID="artifact-preview-slot" style={{ width: "100%", gap: 8 }}>
      <View testID="artifact-preview-toolbar" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 6, paddingBottom: 2 }}>
        <MetaTag tone="accent" testID="artifact-preview-format-badge">{badgeText()}</MetaTag>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}>
          <If when={isContentReady() && fmt().kind === "pdf"}>
            <V2Button testID="artifact-comment-add-page-btn" variant="secondary" size="xs" onPress={() => pendingAnchor.set({ kind: "page", page: pdfPage() })}>
              {isZh() ? `+ 按页批注 (P${pdfPage()})` : `+ Comment Page ${pdfPage()}`}
            </V2Button>
          </If>
          <If when={isContentReady() && fmt().kind === "image"}>
            <V2Button testID="artifact-comment-add-image-btn" variant="secondary" size="xs" onPress={() => pendingAnchor.set({ kind: "image" })}>
              {isZh() ? "+ 整图批注" : "+ Comment Image"}
            </V2Button>
          </If>
          <If when={isContentReady() && isTabularData()}>
            <V2Button testID="artifact-comment-add-table-btn" variant="secondary" size="xs" onPress={() => pendingAnchor.set({ kind: "table_row", exact: lastTableSelection().trim() || undefined })}>
              {isZh() ? "+ 批注选中行" : "+ Comment Rows"}
            </V2Button>
          </If>
          <If when={fmt().supportsSourceToggle && isContentReady()}>
            <V2Button testID="artifact-preview-mode-toggle" variant="ghost" size="xs" onPress={() => viewMode.set(viewMode() === "rendered" ? "source" : "rendered")}>
              {viewMode() === "rendered" ? (isZh() ? "源码" : "Source") : (isZh() ? "渲染" : "Rendered")}
            </V2Button>
          </If>
          <If when={canCopyText()}>
            <V2Button testID="artifact-preview-copy" variant="ghost" size="xs" onPress={handleCopy}>
              {copied() ? (isZh() ? "已复制" : "Copied") : (isZh() ? "复制" : "Copy")}
            </V2Button>
          </If>
          <If when={Boolean(props.artifact.path)}>
            <V2Button testID="artifact-preview-open-external" variant="secondary" size="xs" onPress={handleOpenExternal}>
              {isZh() ? "系统打开" : "Open"}
            </V2Button>
          </If>
        </View>
      </View>

      <If when={Boolean(props.artifact.loading)}>
        <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 12 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "正在读取文件内容…" : "Loading file preview…"}</Text>
        </View>
      </If>

      <If when={Boolean(props.artifact.error)}>
        <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().destructive, backgroundColor: palette().surface, padding: 10, gap: 6 }}>
          <Text testID="artifact-preview-error" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>{props.artifact.error ?? ""}</Text>
        </View>
      </If>

      <If when={showSourceView()}>
        <Scroll style={{ width: "100%", maxHeight: previewMaxHeight(), borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: 10 }}>
          <Text testID="artifact-preview-code" style={{ fontFamily: "monospace", fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 17, color: palette().ink }}>
            {props.artifact.content || (isZh() ? "(空文件)" : "(Empty file)")}
          </Text>
        </Scroll>
      </If>

      <If when={isContentReady() && fmt().kind === "markdown" && viewMode() === "rendered"}>
        <View style={{ width: "100%", gap: 6 }}>
          <ArtifactCommentSelectionBar selection={mdSelection()} onAddComment={openSelectionComment} onDismiss={() => mdSelection.set(null)} />
          <Scroll style={{ width: "100%", maxHeight: previewMaxHeight(), borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, paddingHorizontal: 12, paddingVertical: 10 }}>
            <View testID="artifact-preview-markdown">
              <TextView
                ref={(r) => { textViewRef = r; }}
                markdown={renderedMarkdown()}
                selectable={true}
                searchMatches={markdownMatches().matches}
                currentSearchMatch={activeMatchIndex()}
                onSelectionChange={(e) => {
                  if (!e.dragging && e.text.trim()) {
                    const start = typeof e.start === "number" ? e.start : undefined;
                    mdSelection.set({ text: e.text, start, end: start !== undefined ? start + e.text.length : undefined });
                  } else if (!e.text.trim()) {
                    mdSelection.set(null);
                  }
                }}
                contextMenu={[
                  { id: "copy" },
                  { id: "addComment", label: isZh() ? "对选中内容添加批注" : "Add comment to selection" },
                ]}
                onContextMenuSelect={(e) => {
                  if (e.id === "addComment") {
                    const sel = mdSelection();
                    if (sel?.text.trim()) openSelectionComment(sel);
                  }
                }}
                onLinkPress={(e) => openSafePreviewLink(e.url)}
                options={{ math: true, alerts: true, links: true }}
                codeBlockActions={[{ id: "copy" }]}
                styles={{
                  heading1: { fontSize: 15, fontWeight: "600", lineHeight: 22, color: palette().ink },
                  heading2: { fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", lineHeight: 20, color: palette().ink },
                  heading3: { fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", lineHeight: 18, color: palette().ink },
                  paragraph: { color: palette().ink, fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 19 },
                }}
              />
            </View>
          </Scroll>
        </View>
      </If>

      <If when={isContentReady() && isTabularData() && viewMode() === "rendered"}>
        <ArtifactDataTablePreview
          testID="artifact-preview-table"
          path={props.artifact.path || props.artifact.title}
          title={props.artifact.title}
          content={props.artifact.content ?? ""}
          delimiter={fmt().delimiter}
          maxHeight={previewMaxHeight()}
          onCiteSelection={(md) => { lastTableSelection.set(md); props.onCiteSelection?.(md); }}
        />
      </If>

      <If when={isContentReady() && isCodeEditable() && viewMode() === "rendered"}>
        <View testID="artifact-preview-code" style={{ width: "100%" }}>
          <ArtifactCodeEditor
            path={props.artifact.path || props.artifact.title}
            content={fmt().kind === "json" ? (formattedJson()?.formatted ?? "") : (props.artifact.content ?? "")}
            language={fmt().language}
            height={previewMaxHeight()}
            comments={commentsStore.comments()}
            activeCommentLine={activeCodeLine()}
            onSaveComment={async (input) => { await commentsStore.saveComment(input); }}
            onResolveComment={async (id, resolved) => { await commentsStore.resolveComment(id, resolved); }}
            onDeleteComment={async (id) => { await commentsStore.deleteComment(id); }}
            onStageComment={(c) => {
              if (props.onStageComments) props.onStageComments([c]);
              else stageCommentRefs([toArtifactCommentRef(c)], effectiveSessionId());
            }}
            onSave={props.onSaveFile && props.artifact.path ? async (next) => { await props.onSaveFile?.(props.artifact.path, next); await commentsStore.reanchorComments(); } : undefined}
          />
        </View>
      </If>

      <If when={isContentReady() && fmt().kind === "image"}>
        <ArtifactImagePreview path={props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()} onOpenExternal={props.artifact.path ? handleOpenExternal : undefined} />
      </If>

      <If when={isContentReady() && fmt().kind === "pdf"}>
        <ArtifactPdfPreview
          path={props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()}
          targetPage={pdfPage()} onOpenExternal={handleOpenExternal}
          onPageStateChange={(page, count) => { pdfPage.set(page); pdfPageCount.set(count); }}
        />
      </If>

      <If when={isContentReady() && fmt().kind === "html" && viewMode() === "rendered"}>
        <View testID="artifact-preview-html" style={{ width: "100%" }}>
          <LazyArtifactWebView
            open={true}
            kind="html"
            hideHeader={true}
            height={previewMaxHeight()}
            pdfHtml={buildHtmlPreviewDocument(props.artifact.content ?? "", fmt().isSvg)}
            testID="artifact-preview-webview"
            onClose={() => viewMode.set("source")}
            onRetry={() => { viewMode.set("source"); queueMicrotask(() => viewMode.set("rendered")); }}
          />
        </View>
      </If>

      <If when={isContentReady() && fmt().kind === "binary"}>
        <View testID="artifact-preview-binary-card" style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 14, gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{props.artifact.title}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {isZh() ? (fmt().descriptionZh ?? "二进制数据文件，不支持纯文本直接展示。") : (fmt().descriptionEn ?? "Binary file. Open with the system default application.")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>{props.artifact.path}</Text>
          <View style={{ flexDirection: "row", paddingTop: 4 }}>
            <V2Button testID="artifact-preview-binary-open-btn" variant="primary" size="xs" onPress={handleOpenExternal}>
              {isZh() ? "用系统默认应用打开" : "Open with Default App"}
            </V2Button>
          </View>
        </View>
      </If>

      <ArtifactCommentPopover
        comments={commentsStore.comments()}
        pendingAnchor={pendingAnchor()}
        activeCommentId={activeCommentId()}
        loading={commentsStore.loading()}
        onSaveComment={async (input) => { await commentsStore.saveComment(input); pendingAnchor.set(null); }}
        onCancelDraft={() => pendingAnchor.set(null)}
        onDeleteComment={async (id) => { await commentsStore.deleteComment(id); }}
        onResolveComment={async (id, resolved) => { await commentsStore.resolveComment(id, resolved); }}
        onJumpToComment={handleJumpToComment}
        onSubmitDrafts={(drafts) => {
          commentsStore.markSubmitted(drafts.map((d) => d.id));
          if (props.onSubmitComments) props.onSubmitComments(drafts);
          else requestDirectCommentSubmit(drafts.map(toArtifactCommentRef), { sessionId: effectiveSessionId() });
        }}
        onStageComments={(items) => {
          if (props.onStageComments) props.onStageComments(items);
          else stageCommentRefs(items.map(toArtifactCommentRef), effectiveSessionId());
        }}
      />
    </View>
  );
}
