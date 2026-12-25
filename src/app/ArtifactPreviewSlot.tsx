import { cleanup, Clipboard, effect, keymap, signal, Text, View, windowSize, type Point } from "nsh";
import { TextView, type TextViewRef } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../client";
import { language } from "../i18n";
import { V2Button } from "../primitives";
import { openLocalAttachment } from "../screens/conversation/files";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { sanitizeBotDocPreviewMarkdown } from "../screens/ops/doc-preview";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import {
  activeCommentsRuntime, buildTextViewSearchMatches, createArtifactCommentsStore,
  isArtifactReadyForCommentJump, matchesArtifactCommentJumpPath, pendingCommentJump,
  requestDirectCommentSubmit, resolveRelativeArtifactPath, stageCommentRefs, toArtifactCommentRef,
} from "./artifact-comments-store";
import { submittedCommentIdsEvent } from "./artifact-comments-staging";
import { copyArtifactPathWithToast, openArtifactContextMenu, type ArtifactContextMenuOptions } from "./artifact-context-menu";
import { ArtifactCommentPopover, type MarkdownSelectionDraft } from "./ArtifactCommentPopover";
import {
  buildMarkdownQuoteAnchor, buildPreviewBadgeText, buildPreviewCommentAction, computeHtmlPreviewHeight,
  dispatchQuickAnnotateShortcut, isTextZoomablePreview, sanitizeAnchorText, stepBoundedZoom, stepTextZoom,
} from "./artifact-preview-actions";
import { buildHtmlPreviewDocument, detectArtifactFormat, formatJsonContent, parseDelimitedTable } from "./artifact-preview-format";
import { ArtifactCodeEditor, detectCodeEditorLanguage } from "./ArtifactCodeEditor";
import { ArtifactDataTablePreview, isTabDelimitedText } from "./ArtifactDataTablePreview";
import { ArtifactImagePreview, type ImageFocusRequest, type ImageZoomCommand } from "./ArtifactImagePreview";
import { sanitizeImageDimensions } from "./artifact-image-viewport";
import { createArtifactImageNavigation, type ArtifactSiblingImage } from "./artifact-image-siblings";
import { ArtifactPdfPreview } from "./ArtifactPdfPreview";
import { ArtifactPreviewHeaderBar } from "./ArtifactPreviewHeaderBar";
import { ArtifactMarkdownPreview, ArtifactTextPreview, normalizePlainTextContent } from "./ArtifactTextPreview";
import type { ArtifactPreviewState } from "./use-drone-app";

export interface ArtifactPreviewSlotProps {
  readonly artifact: ArtifactPreviewState;
  readonly onClose: () => void;
  readonly onSaveFile?: (path: string, content: string) => Promise<void> | void;
  readonly onCiteSelection?: (markdown: string) => void;
  readonly onSubmitComments?: (items: readonly ArtifactComment[]) => void;
  readonly onStageComments?: (items: readonly ArtifactComment[]) => void;
  readonly onNavigateArtifact?: (next: { readonly path: string; readonly title: string }) => void;
  readonly siblingImages?: readonly ArtifactSiblingImage[];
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
  const pdfPage = signal(1); const pdfPageCount = signal(0); const pdfZoom = signal(1);
  const webZoom = signal(1); const textZoom = signal(1); const annotateMode = signal(false);
  const mdSelection = signal<MarkdownSelectionDraft | null>(null);
  const pendingAnchor = signal<ArtifactCommentAnchor | null>(null);
  const editingComment = signal<ArtifactComment | null>(null);
  const activeCommentId = signal<string | null>(null);
  const activeMatchIndex = signal<number | null>(null);
  const activeCodeLine = signal<number | null>(null);
  const lastTableSelection = signal<string>("");
  const imageDimensions = signal<{ width: number; height: number } | null>(null);
  const imageZoomCmd = signal<ImageZoomCommand | null>(null);
  const imageFocusReq = signal<ImageFocusRequest | null>(null);
  let textViewRef: TextViewRef | undefined; let plainTextViewRef: TextViewRef | undefined;
  let lastJumpSeq = 0; let lastSubmittedSyncSeq = 0; let zoomCmdSeq = 0; let focusSeq = 0; let artifactGen = 0;

  const fmt = () => detectArtifactFormat(props.artifact.path || props.artifact.title);
  const previewMaxHeight = () => computeArtifactPreviewHeight(windowSize().height);
  const effectiveClient = () => props.client ?? activeCommentsRuntime().client;
  const effectiveCwd = () => props.projectCwd ?? activeCommentsRuntime().projectCwd;
  const effectiveSessionId = () => (props.sessionId !== undefined ? props.sessionId : activeCommentsRuntime().sessionId);
  const relativePath = () => resolveRelativeArtifactPath(effectiveCwd(), props.artifact.path || props.artifact.title);

  const imageNav = createArtifactImageNavigation({
    getPath: () => props.artifact.path || "", isImage: () => fmt().kind === "image",
    getExplicitSiblings: () => props.siblingImages, getClient: effectiveClient,
    getSessionId: effectiveSessionId, getCwd: effectiveCwd, onNavigate: (next) => props.onNavigateArtifact?.(next),
  });
  const commentsStore = createArtifactCommentsStore({
    client: effectiveClient, projectCwd: effectiveCwd, relativePath, sessionId: effectiveSessionId,
  });

  effect(() => {
    void props.artifact.id; void props.artifact.path;
    artifactGen += 1; cleanup(() => { artifactGen += 1; });
    viewMode.set("rendered"); pdfPage.set(1); pdfPageCount.set(0); pdfZoom.set(1); webZoom.set(1); textZoom.set(1);
    annotateMode.set(false); mdSelection.set(null); pendingAnchor.set(null); editingComment.set(null);
    activeCommentId.set(null); activeMatchIndex.set(null); activeCodeLine.set(null); lastTableSelection.set(""); imageDimensions.set(null);
    void commentsStore.load(true);
  });

  const isContentReady = () => !props.artifact.loading && !props.artifact.error;
  const isCodeEditable = () => fmt().kind === "code" || fmt().kind === "json" || detectCodeEditorLanguage(props.artifact.path || props.artifact.title).isCode;
  const isTabularData = () => fmt().kind === "table" || (fmt().ext === "txt" && isTabDelimitedText(props.artifact.content ?? ""));
  const showSourceView = () => isContentReady() && !fmt().skipTextRead && ((fmt().kind === "text" && !isCodeEditable() && !isTabularData()) || viewMode() === "source");
  const isTextZoomable = () => isContentReady() && isTextZoomablePreview({ kind: fmt().kind, isCodeEditable: isCodeEditable(), isTabularData: isTabularData(), showSourceView: showSourceView() });

  const parsedTable = () => fmt().kind === "table" ? parseDelimitedTable(props.artifact.content ?? "", fmt().delimiter ?? ",") : null;
  const formattedJson = () => fmt().kind === "json" ? formatJsonContent(props.artifact.content ?? "", fmt().isJsonl) : null;
  const renderedMarkdown = () => (props.artifact.content ?? "").trim() ? sanitizeBotDocPreviewMarkdown(props.artifact.content ?? "") : (isZh() ? "*（空 Markdown 文档）*" : "*(Empty Markdown document)*");
  const plainSourceText = () => normalizePlainTextContent(props.artifact.content ?? "", isZh() ? "(空文件)" : "(Empty file)");
  const markdownPlainText = () => {
    const md = renderedMarkdown();
    try { if (typeof TextView.parse === "function" && typeof TextView.plainText === "function") return TextView.plainText(TextView.parse(md, { math: true, alerts: true, links: true })); } catch { /* fallback */ }
    return md;
  };
  const activeTextPlain = () => (showSourceView() ? plainSourceText() : markdownPlainText());
  const markdownMatches = () => buildTextViewSearchMatches(markdownPlainText(), commentsStore.comments());
  const plainTextMatches = () => buildTextViewSearchMatches(plainSourceText(), commentsStore.comments());
  const startNewAnchor = (anchor: ArtifactCommentAnchor) => { editingComment.set(null); pendingAnchor.set(anchor); };
  const fireImageZoom = (action: ImageZoomCommand["action"]) => imageZoomCmd.set({ seq: ++zoomCmdSeq, action });
  const triggerCodeLineComment = (line1: number) => { const g = artifactGen; activeCodeLine.set(null); queueMicrotask(() => { if (g === artifactGen) activeCodeLine.set(line1); }); };
  const zoomTextIn = () => textZoom.set(stepTextZoom(textZoom(), "in"));
  const zoomTextOut = () => textZoom.set(stepTextZoom(textZoom(), "out"));
  const zoomTextReset = () => textZoom.set(1);

  const openSelectionComment = (sel: MarkdownSelectionDraft) => {
    const anchor = buildMarkdownQuoteAnchor(sel, activeTextPlain());
    if (!anchor) return;
    startNewAnchor(anchor);
    mdSelection.set(null);
  };

  effect(() => {
    if (!isContentReady()) return;
    const bindings: Record<string, () => void> = {
      c: () => dispatchQuickAnnotateShortcut({
        kind: fmt().kind, viewMode: viewMode(), showSourceView: showSourceView(),
        isCodeEditable: isCodeEditable(), isTabularData: isTabularData(),
        hasSelection: Boolean(mdSelection()?.text.trim()), pdfPage: pdfPage(),
        activeCodeLine: activeCodeLine(), lastTableSelection: lastTableSelection(),
        onToggleVisualAnnotate: () => annotateMode.set(!annotateMode()),
        onCommentSelection: () => { const s = mdSelection(); if (s?.text.trim()) openSelectionComment(s); },
        onCommentFullDocument: () => startNewAnchor({ kind: "block" }),
        onCommentCodeLine: triggerCodeLineComment,
        onCommentTableRow: (exact) => startNewAnchor({ kind: "table_row", exact: sanitizeAnchorText(exact) }),
        onCommentPdfPage: (page) => startNewAnchor({ kind: "page", page }),
      }),
    };
    if (annotateMode()) bindings.escape = () => annotateMode.set(false);
    if (isTextZoomable()) {
      bindings["mod+plus"] = zoomTextIn; bindings["mod+="] = zoomTextIn;
      bindings["mod+minus"] = zoomTextOut; bindings["mod+0"] = zoomTextReset;
    }
    return keymap.bind(bindings, { when: "notEditing" });
  });

  const submitComments = (items: readonly ArtifactComment[]) => {
    commentsStore.markSubmitted(items.map((d) => d.id));
    if (props.onSubmitComments) props.onSubmitComments(items);
    else requestDirectCommentSubmit(items.map(toArtifactCommentRef), { sessionId: effectiveSessionId() });
  };

  const revealTextMatch = (info: ReturnType<typeof buildTextViewSearchMatches>, commentId: string, getRef: () => TextViewRef | undefined) => {
    const idx = info.matchIndexById.get(commentId);
    if (idx === undefined || !info.matches[idx]) return;
    const range = info.matches[idx]!, p = props.artifact.path;
    activeMatchIndex.set(idx);
    const ref = getRef();
    if (ref) ref.revealRange(range); else queueMicrotask(() => { if (props.artifact.path === p) getRef()?.revealRange(range); });
  };

  const handleJumpToComment = (comment: ArtifactComment) => {
    activeCommentId.set(comment.id);
    if (fmt().kind === "image" && (comment.anchor.kind === "image_pin" || comment.anchor.kind === "image_region")) {
      imageFocusReq.set({ seq: ++focusSeq, commentId: comment.id, anchor: comment.anchor });
      return;
    }
    if (showSourceView()) { revealTextMatch(plainTextMatches(), comment.id, () => plainTextViewRef); return; }
    if (fmt().kind === "markdown") { revealTextMatch(markdownMatches(), comment.id, () => textViewRef); return; }
    if (comment.anchor.startLine != null) activeCodeLine.set(comment.anchor.startLine);
    else if (fmt().kind === "pdf" && comment.anchor.page != null) pdfPage.set(comment.anchor.page);
  };

  effect(() => {
    const ev = submittedCommentIdsEvent();
    if (!ev || ev.seq <= lastSubmittedSyncSeq) return;
    lastSubmittedSyncSeq = ev.seq;
    commentsStore.markSubmitted(ev.ids);
  });

  effect(() => {
    const target = pendingCommentJump();
    if (!target || target.seq <= lastJumpSeq || !isArtifactReadyForCommentJump(props.artifact) || !matchesArtifactCommentJumpPath(props.artifact.path, relativePath(), target.relativePath)) return;
    const hit = commentsStore.comments().find((c) => c.id === target.commentId);
    if (hit) { lastJumpSeq = target.seq; handleJumpToComment(hit); return; }
    if (commentsStore.loading()) return;
    lastJumpSeq = target.seq;
    if (fmt().kind === "image" && (target.anchor.kind === "image_pin" || target.anchor.kind === "image_region")) imageFocusReq.set({ seq: ++focusSeq, commentId: target.commentId, anchor: target.anchor });
    else if (target.anchor.startLine != null) activeCodeLine.set(target.anchor.startLine);
    else if (fmt().kind === "pdf" && target.anchor.page != null) pdfPage.set(target.anchor.page);
  });

  const canCopyText = () => !fmt().skipTextRead && isContentReady() && typeof props.artifact.content === "string";
  const handleCopy = async (): Promise<boolean> => { try { return (await Clipboard.writeText(props.artifact.content ?? "")) !== "failed"; } catch { return false; } };
  const handleOpenExternal = () => { if (props.artifact.path) void openLocalAttachment(props.artifact.path, { activeCwd: effectiveCwd() }); };
  const handleRevealInFolder = () => { const fn = effectiveClient()?.workspace?.revealInFolder; if (props.artifact.path && typeof fn === "function") void fn({ path: props.artifact.path, cwd: effectiveCwd() }).catch(() => {}); };

  const openContextMenu = (extra: Partial<ArtifactContextMenuOptions>, at?: Point) => {
    const gen = artifactGen;
    openArtifactContextMenu({ kind: fmt().kind, path: props.artifact.path || "", zh: isZh(), client: effectiveClient(), projectCwd: effectiveCwd(), viewMode: viewMode(), isStale: () => gen !== artifactGen, onCopyContent: canCopyText() ? () => { void handleCopy(); } : undefined, onOpenExternal: props.artifact.path ? handleOpenExternal : undefined, onRevealInFolder: handleRevealInFolder, ...extra }, at);
  };

  const badgeText = () => buildPreviewBadgeText({ fmt: fmt(), isZh: isZh(), isContentReady: isContentReady(), parsedTable: parsedTable(), pdfPage: pdfPage(), pdfPageCount: pdfPageCount() });
  const commentAction = () => buildPreviewCommentAction({
    fmt: fmt(), isZh: isZh(), isContentReady: isContentReady(), isTabularData: isTabularData(), viewMode: viewMode(), annotateMode: annotateMode(), pdfPage: pdfPage(),
    lastTableSelection: lastTableSelection(), onToggleAnnotate: () => annotateMode.set(!annotateMode()), onSetPendingAnchor: startNewAnchor,
  });
  const imageZoomMenuActions = { onZoomIn: () => fireImageZoom("in"), onZoomOut: () => fireImageZoom("out"), onZoomFit: () => fireImageZoom("fit"), onZoomActual: () => fireImageZoom("actual") };
  const textZoomMenuActions = { onZoomIn: zoomTextIn, onZoomOut: zoomTextOut, onZoomReset: zoomTextReset };

  return (
    <View testID="artifact-preview-slot" style={{ width: "100%", gap: 8 }}>
      <ArtifactPreviewHeaderBar
        path={props.artifact.path} formatLabel={fmt().kind === "image" ? (fmt().ext || "IMG").toUpperCase() : badgeText()}
        isImage={fmt().kind === "image"} dimensions={imageDimensions()}
        siblings={imageNav.siblings()} activeSiblingIndex={imageNav.activeIndex()} onStepSibling={imageNav.step}
        client={effectiveClient()} projectCwd={effectiveCwd()} canCopyText={canCopyText()} onCopyText={handleCopy}
        supportsSourceToggle={fmt().supportsSourceToggle && isContentReady()} viewMode={viewMode()}
        onToggleViewMode={() => { mdSelection.set(null); viewMode.set(viewMode() === "rendered" ? "source" : "rendered"); }}
        onOpenExternal={props.artifact.path ? handleOpenExternal : undefined}
        commentButtonLabel={commentAction()?.label} commentButtonTestID={commentAction()?.testID} commentButtonActive={commentAction()?.active} onAddComment={commentAction()?.onPress}
        textZoomScale={isTextZoomable() ? textZoom() : undefined} onResetTextZoom={zoomTextReset}
      />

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
        <ArtifactTextPreview
          content={props.artifact.content ?? ""} maxHeight={previewMaxHeight()} fontScale={textZoom()}
          searchMatches={plainTextMatches().matches} currentSearchMatch={activeMatchIndex()} selection={mdSelection()}
          supportsSourceToggle={fmt().supportsSourceToggle} hasPath={Boolean(props.artifact.path)}
          onTextViewRef={(r) => { plainTextViewRef = r; }} onSelectionChange={(sel) => mdSelection.set(sel)}
          onAddSelectionComment={openSelectionComment} onAddFullComment={() => startNewAnchor({ kind: "block" })}
          onToggleViewMode={fmt().supportsSourceToggle ? () => { mdSelection.set(null); viewMode.set("rendered"); } : undefined}
          onZoomIn={zoomTextIn} onZoomOut={zoomTextOut} onZoomReset={zoomTextReset}
          onCopyContent={() => { void handleCopy(); }} onCopyPath={() => { void copyArtifactPathWithToast(props.artifact.path, isZh()); }}
          onRevealInFolder={handleRevealInFolder} onOpenExternal={handleOpenExternal}
          onOuterContextMenu={(e) => openContextMenu({
            kind: fmt().kind === "markdown" ? "markdown" : "text", hasSelection: Boolean(mdSelection()?.text.trim()),
            onCopySelection: () => { const s = mdSelection()?.text; if (s) void Clipboard.writeText(s).catch(() => {}); },
            onAddSelectionComment: () => { const s = mdSelection(); if (s?.text.trim()) openSelectionComment(s); },
            onAddFullComment: () => startNewAnchor({ kind: "block" }), onCopyAllText: () => { void handleCopy(); },
            onToggleViewMode: fmt().supportsSourceToggle ? () => { mdSelection.set(null); viewMode.set("rendered"); } : undefined,
            ...textZoomMenuActions,
          }, e.pagePosition)}
        />
      </If>

      <If when={isContentReady() && fmt().kind === "markdown" && viewMode() === "rendered"}>
        <ArtifactMarkdownPreview
          markdown={renderedMarkdown()} maxHeight={previewMaxHeight()} fontScale={textZoom()}
          searchMatches={markdownMatches().matches} currentSearchMatch={activeMatchIndex()} selection={mdSelection()}
          viewMode={viewMode()} hasPath={Boolean(props.artifact.path)}
          onTextViewRef={(r) => { textViewRef = r; }} onSelectionChange={(sel) => mdSelection.set(sel)}
          onAddSelectionComment={openSelectionComment} onAddFullComment={() => startNewAnchor({ kind: "block" })}
          onToggleViewMode={() => { mdSelection.set(null); viewMode.set("source"); }}
          onZoomIn={zoomTextIn} onZoomOut={zoomTextOut} onZoomReset={zoomTextReset}
          onCopyContent={() => { void handleCopy(); }} onCopyPath={() => { void copyArtifactPathWithToast(props.artifact.path, isZh()); }}
          onRevealInFolder={handleRevealInFolder} onOpenExternal={handleOpenExternal}
          onOuterContextMenu={(e) => openContextMenu({
            kind: "markdown", hasSelection: Boolean(mdSelection()?.text.trim()),
            onCopySelection: () => { const s = mdSelection()?.text; if (s) void Clipboard.writeText(s).catch(() => {}); },
            onAddSelectionComment: () => { const s = mdSelection(); if (s?.text.trim()) openSelectionComment(s); },
            onAddFullComment: () => startNewAnchor({ kind: "block" }), onToggleViewMode: () => { mdSelection.set(null); viewMode.set("source"); },
            ...textZoomMenuActions,
          }, e.pagePosition)}
        />
      </If>

      <If when={isContentReady() && isTabularData() && viewMode() === "rendered"}>
        <ArtifactDataTablePreview
          testID="artifact-preview-table" path={props.artifact.path || props.artifact.title} title={props.artifact.title}
          content={props.artifact.content ?? ""} delimiter={fmt().delimiter} maxHeight={previewMaxHeight()} fontScale={textZoom()}
          onCiteSelection={(md) => { lastTableSelection.set(md); props.onCiteSelection?.(md); }}
          onTableContextMenu={(info) => openContextMenu({
            kind: "table", tableRow: info.rowIdx, hasSelection: Boolean(info.selectionMarkdown), ...textZoomMenuActions,
            onCopySelection: () => { if (info.selectionMarkdown) void Clipboard.writeText(info.selectionMarkdown).catch(() => {}); },
            onAddTableRowComment: (rowIdx) => startNewAnchor({ kind: "table_row", startLine: rowIdx !== undefined ? rowIdx + 1 : undefined, endLine: rowIdx !== undefined ? rowIdx + 1 : undefined, exact: sanitizeAnchorText(info.selectionMarkdown) }),
          }, info.pagePosition)}
        />
      </If>

      <If when={isContentReady() && isCodeEditable() && viewMode() === "rendered"}>
        <View testID="artifact-preview-code" style={{ width: "100%" }}>
          <ArtifactCodeEditor
            path={props.artifact.path || props.artifact.title}
            content={fmt().kind === "json" ? (formattedJson()?.formatted ?? "") : (props.artifact.content ?? "")}
            language={fmt().language} height={previewMaxHeight()} fontScale={textZoom()} comments={commentsStore.comments()} activeCommentLine={activeCodeLine()}
            onSaveComment={async (input) => { await commentsStore.saveComment(input); }}
            onResolveComment={async (id, resolved) => { await commentsStore.resolveComment(id, resolved); }}
            onDeleteComment={async (id) => { await commentsStore.deleteComment(id); }}
            onStageComment={(c) => { if (props.onStageComments) props.onStageComments([c]); else stageCommentRefs([toArtifactCommentRef(c)], effectiveSessionId()); }}
            onSave={props.onSaveFile && props.artifact.path ? async (next) => { await props.onSaveFile?.(props.artifact.path, next); await commentsStore.reanchorComments(); } : undefined}
            onCodeContextMenu={(info) => openContextMenu({ kind: fmt().kind === "json" ? "json" : "code", codeLine: info.line1, onCopySelection: info.copySelection, onAddCodeLineComment: triggerCodeLineComment, ...textZoomMenuActions }, info.pagePosition)}
          />
        </View>
      </If>

      <If when={isContentReady() && fmt().kind === "image"}>
        <ArtifactImagePreview
          path={props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()}
          annotateMode={annotateMode()} comments={commentsStore.comments()} activeCommentId={activeCommentId()}
          zoomCommand={imageZoomCmd()} focusRequest={imageFocusReq()}
          onOpenExternal={props.artifact.path ? handleOpenExternal : undefined} onDimensionsChange={(dims) => imageDimensions.set(dims)}
          onCreateAnchor={(anchor) => { startNewAnchor(anchor); annotateMode.set(false); }}
          onSelectComment={(c) => { annotateMode.set(false); pendingAnchor.set(null); editingComment.set(c); handleJumpToComment(c); }}
          onCommentContextMenu={(comment, e) => openContextMenu({
            kind: "image", hitComment: comment, ...imageZoomMenuActions,
            onEditComment: (c) => { pendingAnchor.set(null); editingComment.set(c); activeCommentId.set(c.id); },
            onSendCommentToAssistant: (c) => submitComments([c]), onDeleteComment: (c) => { void commentsStore.deleteComment(c.id); },
            onAddPinAtPoint: () => annotateMode.set(true),
          }, e.pagePosition)}
          onImageContextMenu={(info) => openContextMenu({
            kind: "image", normalizedPoint: info.normalizedPoint, ...imageZoomMenuActions,
            onAddPinAtPoint: (pt) => {
              const dims = sanitizeImageDimensions(imageDimensions());
              if (pt && pt.inside) startNewAnchor({ kind: "image_pin", x: pt.x, y: pt.y, ...(dims ? { imageWidth: dims.width, imageHeight: dims.height } : {}) });
              else annotateMode.set(true);
            },
          }, info.pagePosition)}
        />
      </If>

      <If when={isContentReady() && fmt().kind === "pdf"}>
        <ArtifactPdfPreview
          path={props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()}
          targetPage={pdfPage()} zoomScale={pdfZoom()} onOpenExternal={handleOpenExternal}
          onPageStateChange={(page, count) => { pdfPage.set(page); pdfPageCount.set(count); }}
          onPdfContextMenu={(e, page) => openContextMenu({
            kind: "pdf", pdfPage: page, onAddPdfPageComment: (p) => startNewAnchor({ kind: "page", page: p }),
            onZoomIn: () => pdfZoom.set(stepBoundedZoom(pdfZoom(), "in")), onZoomOut: () => pdfZoom.set(stepBoundedZoom(pdfZoom(), "out")), onZoomReset: () => pdfZoom.set(1),
          }, e.pagePosition)}
        />
      </If>

      <If when={isContentReady() && fmt().kind === "html" && viewMode() === "rendered"}>
        <View testID="artifact-preview-html" style={{ width: "100%", flex: 1, minHeight: 280 }}>
          <LazyArtifactWebView
            open={true} kind="html" hideHeader={true} height={computeHtmlPreviewHeight(previewMaxHeight(), commentsStore.comments().length > 0 || pendingAnchor() !== null || editingComment() !== null)} zoom={webZoom() !== 1 ? String(webZoom()) : undefined}
            pdfHtml={buildHtmlPreviewDocument(props.artifact.content ?? "", fmt().isSvg)}
            enableElementPicker={true} elementPickerActive={annotateMode()}
            onElementPicked={(el) => {
              annotateMode.set(false);
              startNewAnchor({ kind: "web_element", selector: el.selector, tagName: el.tagName, elementText: el.elementText || undefined, x: el.x, y: el.y, width: el.width, height: el.height, exact: sanitizeAnchorText(el.elementText || el.selector) });
            }}
            onWebContextMenu={() => openContextMenu({
              kind: "html", onPickWebElement: () => annotateMode.set(true), onAddWebPageComment: () => startNewAnchor({ kind: "block" }),
              onZoomIn: () => webZoom.set(stepBoundedZoom(webZoom(), "in")), onZoomOut: () => webZoom.set(stepBoundedZoom(webZoom(), "out")), onZoomReset: () => webZoom.set(1),
            })}
            testID="artifact-preview-webview"
            onClose={() => viewMode.set("source")} onRetry={() => { viewMode.set("source"); queueMicrotask(() => viewMode.set("rendered")); }}
          />
        </View>
      </If>

      <If when={isContentReady() && fmt().kind === "binary"}>
        <View testID="artifact-preview-binary-card" onContextMenu={(e) => openContextMenu({ kind: "binary" }, e.pagePosition)} style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 14, gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{props.artifact.title}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {isZh() ? (fmt().descriptionZh ?? "二进制数据文件，不支持纯文本直接展示。") : (fmt().descriptionEn ?? "Binary file. Open with the system default application.")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>{props.artifact.path}</Text>
          <View style={{ flexDirection: "row", paddingTop: 4 }}>
            <V2Button testID="artifact-preview-binary-open-btn" variant="primary" size="xs" onPress={handleOpenExternal}>{isZh() ? "用系统默认应用打开" : "Open with Default App"}</V2Button>
          </View>
        </View>
      </If>

      <ArtifactCommentPopover
        comments={commentsStore.comments()} pendingAnchor={pendingAnchor()} editingComment={editingComment()}
        activeCommentId={activeCommentId()} loading={commentsStore.loading()}
        onSaveComment={async (input) => {
          const gen = artifactGen;
          await commentsStore.saveComment(input);
          if (gen === artifactGen && (input.id ? editingComment()?.id === input.id : pendingAnchor() === input.anchor)) { pendingAnchor.set(null); editingComment.set(null); }
        }}
        onCancelDraft={() => { pendingAnchor.set(null); editingComment.set(null); }}
        onDeleteComment={async (id) => { if (editingComment()?.id === id) editingComment.set(null); await commentsStore.deleteComment(id); }}
        onResolveComment={async (id, resolved) => { await commentsStore.resolveComment(id, resolved); }}
        onJumpToComment={handleJumpToComment} onEditComment={(c) => { pendingAnchor.set(null); editingComment.set(c); activeCommentId.set(c.id); }} onSubmitDrafts={submitComments}
        onStageComments={(items) => { if (props.onStageComments) props.onStageComments(items); else stageCommentRefs(items.map(toArtifactCommentRef), effectiveSessionId()); }}
      />
    </View>
  );
}
