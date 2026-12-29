import { cleanup, Clipboard, effect, keymap, signal, Text, View, windowSize, type Point } from "nsh";
import { type TextViewRef } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../client";
import { language } from "../i18n";
import { V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { openLocalAttachment } from "../screens/conversation/files";
import { LazyArtifactWebView } from "../screens/literature/LazyArtifactWebView";
import { sanitizeBotDocPreviewMarkdown } from "../screens/ops/doc-preview";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import {
  activeCommentsRuntime, buildTextViewSearchMatches, createArtifactCommentsStore,
  isArtifactReadyForCommentJump, matchesArtifactCommentJumpPath, pendingCommentJump,
  requestDirectCommentSubmit, resolveRelativeArtifactPath, toArtifactCommentRef,
} from "./artifact-comments-store";
import { stageCommentRefsInMap, submittedCommentIdsEvent } from "./artifact-comments-staging";
import { copyArtifactPathWithToast, openArtifactContextMenu, type ArtifactContextMenuOptions } from "./artifact-context-menu";
import { extractMarkdownPlainText } from "./artifact-markdown-highlight";
import type { MarkdownSelectionDraft } from "./ArtifactCommentPopover";
import { ArtifactFloatingCommentCard } from "./ArtifactFloatingCommentCard";
import { ArtifactCornerCommentBadges, ArtifactMarginCommentGutter, findMarginClusterForComment, MARGIN_BUBBLE_SIZE, type MarginCommentCluster } from "./ArtifactMarginCommentGutter";
import {
  buildMarkdownQuoteAnchor, buildPreviewBadgeText, buildPreviewCommentAction, buildSelectionQuoteRef,
  computeHtmlPreviewHeight, dispatchQuickAnnotateShortcut, isTextZoomablePreview, sanitizeAnchorText,
  stepBoundedZoom, stepTextZoom,
} from "./artifact-preview-actions";
import { buildHtmlPreviewDocument, detectArtifactFormat, formatJsonContent, parseDelimitedTable } from "./artifact-preview-format";
import { ArtifactCodeEditor, detectCodeEditorLanguage } from "./ArtifactCodeEditor";
import { ArtifactDataTablePreview, isTabDelimitedText } from "./ArtifactDataTablePreview";
import { ArtifactImagePreview, type ImageFocusRequest, type ImageZoomCommand } from "./ArtifactImagePreview";
import { sanitizeImageDimensions } from "./artifact-image-viewport";
import { createArtifactImageNavigation, type ArtifactSiblingImage } from "./artifact-image-siblings";
import { ArtifactPdfPreview } from "./ArtifactPdfPreview";
import { ArtifactPreviewHeaderBar } from "./ArtifactPreviewHeaderBar";
import { createOutdatedCommentsController } from "./artifact-comments-version";
import { ArtifactOutdatedCommentsBar } from "./ArtifactOutdatedCommentsBar";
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
  const mdSelection = signal<MarkdownSelectionDraft | null>(null); const codeSelection = signal<MarkdownSelectionDraft | null>(null);
  const pendingAnchor = signal<ArtifactCommentAnchor | null>(null); const editingComment = signal<ArtifactComment | null>(null);
  const activeCluster = signal<readonly ArtifactComment[]>([]); const floatingTopY = signal<number | undefined>(undefined); const floatingAnchorH = signal<number | undefined>(undefined);
  const activeCommentId = signal<string | null>(null); const activeMatchIndex = signal<number | null>(null);
  const activeCodeLine = signal<number | null>(null); const lastTableSelection = signal<string>("");
  const stageHeight = signal<number | null>(null);
  const imageDimensions = signal<{ width: number; height: number } | null>(null);
  const imageZoomCmd = signal<ImageZoomCommand | null>(null); const imageFocusReq = signal<ImageFocusRequest | null>(null);
  let textViewRef: TextViewRef | undefined; let plainTextViewRef: TextViewRef | undefined;
  let lastJumpSeq = 0; let lastSubmittedSyncSeq = 0; let zoomCmdSeq = 0; let focusSeq = 0; let artifactGen = 0;

  const fmt = () => {
    const { dataUrl, path, title } = props.artifact;
    const dataSrc = dataUrl?.startsWith("data:image/") ? dataUrl : path.startsWith("data:") ? path : null;
    if (dataSrc) { const t = detectArtifactFormat(title); return t.kind === "image" ? t : detectArtifactFormat(dataSrc); }
    return detectArtifactFormat(path || title);
  };
  const previewMaxHeight = () => computeArtifactPreviewHeight(windowSize().height);
  const effectiveClient = () => props.client ?? activeCommentsRuntime().client;
  const effectiveCwd = () => props.projectCwd ?? activeCommentsRuntime().projectCwd;
  const effectiveSessionId = () => (props.sessionId !== undefined ? props.sessionId : activeCommentsRuntime().sessionId);
  const relativePath = () => resolveRelativeArtifactPath(effectiveCwd(), props.artifact.path || props.artifact.title);

  const imageNav = createArtifactImageNavigation({
    getPath: () => props.artifact.path || "", isImage: () => !props.artifact.readOnly && fmt().kind === "image",
    getExplicitSiblings: () => props.siblingImages, getClient: effectiveClient,
    getSessionId: effectiveSessionId, getCwd: effectiveCwd, onNavigate: (next) => props.onNavigateArtifact?.(next),
  });
  const commentsStore = createArtifactCommentsStore({
    client: effectiveClient, projectCwd: effectiveCwd, relativePath, sessionId: effectiveSessionId,
  });
  const startNewAnchor = (anchor: ArtifactCommentAnchor, topY?: number, anchorH?: number) => { editingComment.set(null); activeCluster.set([]); activeCommentId.set(null); floatingTopY.set(topY); floatingAnchorH.set(anchorH); pendingAnchor.set(anchor); };
  const outdatedCtrl = createOutdatedCommentsController({ getComments: commentsStore.comments, saveComment: commentsStore.saveComment, resolveComment: commentsStore.resolveComment, setAnnotateMode: (n) => annotateMode.set(n), onStartNewAnchor: startNewAnchor });
  const setAnnotate = (next: boolean) => { if (!next) outdatedCtrl.cancelReanchor(); else annotateMode.set(true); };

  effect(() => {
    void props.artifact.id; void props.artifact.path;
    artifactGen += 1; cleanup(() => { artifactGen += 1; });
    viewMode.set("rendered"); pdfPage.set(1); pdfPageCount.set(0); pdfZoom.set(1); webZoom.set(1); textZoom.set(1);
    annotateMode.set(false); mdSelection.set(null); codeSelection.set(null); pendingAnchor.set(null);
    editingComment.set(null); activeCluster.set([]); floatingTopY.set(undefined); floatingAnchorH.set(undefined);
    activeCommentId.set(null); activeMatchIndex.set(null); activeCodeLine.set(null); lastTableSelection.set(""); imageDimensions.set(null); outdatedCtrl.reset();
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
  const markdownPlainText = () => extractMarkdownPlainText(renderedMarkdown());
  const activeTextPlain = () => (showSourceView() ? plainSourceText() : markdownPlainText());
  const markdownMatches = () => buildTextViewSearchMatches(markdownPlainText(), commentsStore.comments());
  const plainTextMatches = () => buildTextViewSearchMatches(plainSourceText(), commentsStore.comments());

  const openEditComment = (comment: ArtifactComment, cluster?: readonly ArtifactComment[], topY?: number, anchorH?: number) => { pendingAnchor.set(null); editingComment.set(comment); activeCluster.set(cluster && cluster.length > 0 ? cluster : [comment]); activeCommentId.set(comment.id); floatingTopY.set(topY); floatingAnchorH.set(anchorH); };
  const closeFloatingCard = () => { pendingAnchor.set(null); editingComment.set(null); activeCluster.set([]); activeCommentId.set(null); floatingTopY.set(undefined); floatingAnchorH.set(undefined); };

  const fireImageZoom = (action: ImageZoomCommand["action"]) => imageZoomCmd.set({ seq: ++zoomCmdSeq, action });
  const triggerCodeLineComment = (line1: number) => {
    const lines = (fmt().kind === "json" ? (formattedJson()?.formatted ?? "") : (props.artifact.content ?? "")).split("\n");
    activeCodeLine.set(line1);
    startNewAnchor({ kind: "lines", startLine: line1, endLine: line1, exact: sanitizeAnchorText(lines[Math.max(0, Math.min(lines.length - 1, line1 - 1))]) }, Math.round(16 + ((line1 - 1) / Math.max(1, lines.length)) * 220));
  };
  const zoomTextIn = () => textZoom.set(stepTextZoom(textZoom(), "in"));
  const zoomTextOut = () => textZoom.set(stepTextZoom(textZoom(), "out"));
  const zoomTextReset = () => textZoom.set(1);

  const openSelectionComment = (sel: MarkdownSelectionDraft) => { const anchor = buildMarkdownQuoteAnchor(sel, activeTextPlain()); if (anchor) { startNewAnchor(anchor, sel.bounds?.y, sel.bounds?.height); mdSelection.set(null); } };
  const quoteSelectionToComposer = (sel: MarkdownSelectionDraft, fromCode = false) => {
    const targetSid = effectiveSessionId()?.trim() ?? "";
    if (!targetSid) { droneToast.push({ title: isZh() ? "当前无活跃会话，无法引用" : "No active session to quote into", tone: "info", kind: "info" }); return; }
    const anchor: ArtifactCommentAnchor | null = fromCode ? { kind: "lines", startLine: sel.startLine ?? 1, endLine: sel.endLine ?? sel.startLine ?? 1, exact: sanitizeAnchorText(sel.text) } : buildMarkdownQuoteAnchor(sel, activeTextPlain());
    const ref = anchor ? buildSelectionQuoteRef({ relativePath: relativePath(), anchor, text: sel.text }) : null;
    if (!ref) return;
    stageCommentRefsInMap([ref], targetSid, null); mdSelection.set(null); codeSelection.set(null);
    droneToast.push({ title: isZh() ? "已引用到输入框" : "Quoted into composer", tone: "info", kind: "info" });
  };

  effect(() => {
    if (!isContentReady()) return;
    const hasSelection = Boolean(mdSelection()?.text.trim() || codeSelection()?.text.trim());
    const bindings: Record<string, () => void> = {
      c: () => dispatchQuickAnnotateShortcut({
        kind: fmt().kind, viewMode: viewMode(), showSourceView: showSourceView(), isCodeEditable: isCodeEditable(), isTabularData: isTabularData(),
        hasSelection, pdfPage: pdfPage(), activeCodeLine: activeCodeLine(), lastTableSelection: lastTableSelection(),
        onToggleVisualAnnotate: () => setAnnotate(!annotateMode()),
        onCommentSelection: () => {
          const s = mdSelection(); if (s?.text.trim()) { openSelectionComment(s); return; }
          const cs = codeSelection(); if (cs?.text.trim()) { startNewAnchor({ kind: "lines", startLine: cs.startLine ?? 1, endLine: cs.endLine ?? cs.startLine ?? 1, exact: sanitizeAnchorText(cs.text) }, cs.bounds?.y); codeSelection.set(null); }
        },
        onCommentFullDocument: () => startNewAnchor({ kind: "block" }),
        onCommentCodeLine: (line1) => {
          const cs = codeSelection();
          if (cs?.text.trim()) { startNewAnchor({ kind: "lines", startLine: cs.startLine ?? 1, endLine: cs.endLine ?? cs.startLine ?? 1, exact: sanitizeAnchorText(cs.text) }, cs.bounds?.y); codeSelection.set(null); }
          else triggerCodeLineComment(line1);
        },
        onCommentTableRow: (exact) => startNewAnchor({ kind: "table_row", exact: sanitizeAnchorText(exact) }),
        onCommentPdfPage: (page) => startNewAnchor({ kind: "page", page }),
      }),
    };
    if (hasSelection) bindings["mod+l"] = () => { const md = mdSelection(); if (md?.text.trim()) { quoteSelectionToComposer(md, false); return; } const cs = codeSelection(); if (cs?.text.trim()) quoteSelectionToComposer(cs, true); };
    if (annotateMode()) bindings.escape = () => outdatedCtrl.cancelReanchor();
    if (isTextZoomable()) { bindings["mod+plus"] = zoomTextIn; bindings["mod+="] = zoomTextIn; bindings["mod+minus"] = zoomTextOut; bindings["mod+0"] = zoomTextReset; }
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
  const resolveAnchorBox = (comment: ArtifactComment) => {
    if (fmt().kind === "image") return { topY: imgAnchorY(comment.anchor.y), anchorH: 22, cluster: undefined };
    if (fmt().kind === "pdf" || (fmt().kind === "html" && viewMode() === "rendered")) return { topY: 10, anchorH: MARGIN_BUBBLE_SIZE, cluster: undefined };
    const plain = isTabularData() ? "" : activeTextPlain();
    const cl = findMarginClusterForComment(commentsStore.comments(), comment.id, plain, isTabularData() ? (parsedTable()?.totalRows ?? 10) : plain.split("\n").length, Math.min(previewMaxHeight(), stageHeight() ?? previewMaxHeight()));
    return { topY: cl?.topY, anchorH: MARGIN_BUBBLE_SIZE, cluster: cl?.comments };
  };
  const handleJumpToComment = (comment: ArtifactComment, openEditor = false, topY?: number, anchorH?: number, preserveImageZoom = true) => {
    activeCommentId.set(comment.id);
    if (openEditor) {
      const box = topY === undefined ? resolveAnchorBox(comment) : { topY, anchorH: anchorH ?? MARGIN_BUBBLE_SIZE, cluster: undefined };
      openEditComment(comment, box.cluster ?? [comment], box.topY, box.anchorH);
    }
    if (fmt().kind === "image" && (comment.anchor.kind === "image_pin" || comment.anchor.kind === "image_region")) { imageFocusReq.set({ seq: ++focusSeq, commentId: comment.id, anchor: comment.anchor, preserveZoom: preserveImageZoom }); return; }
    if (showSourceView()) { revealTextMatch(plainTextMatches(), comment.id, () => plainTextViewRef); return; }
    if (fmt().kind === "markdown") { revealTextMatch(markdownMatches(), comment.id, () => textViewRef); return; }
    if (comment.anchor.startLine != null) activeCodeLine.set(comment.anchor.startLine);
    else if (fmt().kind === "pdf" && comment.anchor.page != null) pdfPage.set(comment.anchor.page);
  };
  const handleSelectCluster = (cluster: MarginCommentCluster) => { openEditComment(cluster.primary, cluster.comments, cluster.topY, MARGIN_BUBBLE_SIZE); handleJumpToComment(cluster.primary, false); };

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
    if (hit) { lastJumpSeq = target.seq; handleJumpToComment(hit, true); return; }
    if (commentsStore.loading()) return;
    lastJumpSeq = target.seq;
    if (fmt().kind === "image" && (target.anchor.kind === "image_pin" || target.anchor.kind === "image_region")) imageFocusReq.set({ seq: ++focusSeq, commentId: target.commentId, anchor: target.anchor, preserveZoom: true });
    else if (target.anchor.startLine != null) activeCodeLine.set(target.anchor.startLine);
    else if (fmt().kind === "pdf" && target.anchor.page != null) pdfPage.set(target.anchor.page);
    else if (target.anchor.exact) {
      const idx = activeTextPlain().indexOf(target.anchor.exact);
      if (idx >= 0) (showSourceView() ? plainTextViewRef : textViewRef)?.revealRange({ start: idx, end: idx + target.anchor.exact.length });
    }
  });

  const canCopyText = () => !fmt().skipTextRead && isContentReady() && typeof props.artifact.content === "string";
  const handleCopy = async (): Promise<boolean> => { try { return (await Clipboard.writeText(props.artifact.content ?? "")) !== "failed"; } catch { return false; } };
  const handleOpenExternal = () => { if (!props.artifact.readOnly && props.artifact.path) void openLocalAttachment(props.artifact.path, { activeCwd: effectiveCwd() }); };
  const handleRevealInFolder = () => { const fn = effectiveClient()?.workspace?.revealInFolder; if (!props.artifact.readOnly && props.artifact.path && typeof fn === "function") void fn({ path: props.artifact.path, cwd: effectiveCwd() }).catch(() => {}); };
  const openContextMenu = (extra: Partial<ArtifactContextMenuOptions>, at?: Point) => {
    const gen = artifactGen, ro = Boolean(props.artifact.readOnly);
    openArtifactContextMenu({ kind: fmt().kind, path: props.artifact.path || "", readOnly: ro, zh: isZh(), client: effectiveClient(), projectCwd: effectiveCwd(), viewMode: viewMode(), isStale: () => gen !== artifactGen, onCopyContent: canCopyText() ? () => { void handleCopy(); } : undefined, onOpenExternal: !ro && props.artifact.path ? handleOpenExternal : undefined, onRevealInFolder: !ro ? handleRevealInFolder : undefined, ...extra }, at);
  };
  const badgeText = () => buildPreviewBadgeText({ fmt: fmt(), isZh: isZh(), isContentReady: isContentReady(), parsedTable: parsedTable(), pdfPage: pdfPage(), pdfPageCount: pdfPageCount() });
  const commentAction = () => buildPreviewCommentAction({
    fmt: fmt(), isZh: isZh(), isContentReady: isContentReady(), isTabularData: isTabularData(), viewMode: viewMode(), annotateMode: annotateMode(), pdfPage: pdfPage(),
    lastTableSelection: lastTableSelection(), onToggleAnnotate: () => setAnnotate(!annotateMode()), onSetPendingAnchor: (a) => { void outdatedCtrl.handlePickedAnchor(a); },
  });
  const imageZoomMenuActions = { onZoomIn: () => fireImageZoom("in"), onZoomOut: () => fireImageZoom("out"), onZoomFit: () => fireImageZoom("fit"), onZoomActual: () => fireImageZoom("actual") };
  const textZoomMenuActions = { onZoomIn: zoomTextIn, onZoomOut: zoomTextOut, onZoomReset: zoomTextReset };
  const imgAnchorY = (y?: number) => (typeof y === "number" ? Math.round(y * Math.max(240, previewMaxHeight() - 88)) : undefined);
  const textMenuActions = (kind: "markdown" | "text", toggleTo?: "rendered" | "source") => ({
    kind, hasSelection: Boolean(mdSelection()?.text.trim()), ...textZoomMenuActions,
    onCopySelection: () => { const s = mdSelection()?.text; if (s) void Clipboard.writeText(s).catch(() => {}); },
    onAddSelectionComment: () => { const s = mdSelection(); if (s?.text.trim()) openSelectionComment(s); },
    onAddFullComment: () => startNewAnchor({ kind: "block" }), onCopyAllText: () => { void handleCopy(); },
    onToggleViewMode: toggleTo ? () => { mdSelection.set(null); viewMode.set(toggleTo); } : undefined,
  });

  return (
    <View testID="artifact-preview-slot" style={{ width: "100%", gap: 8 }}>
      <ArtifactPreviewHeaderBar
        path={props.artifact.path} formatLabel={fmt().kind === "image" ? (fmt().ext || "IMG").toUpperCase() : badgeText()}
        isImage={fmt().kind === "image"} dimensions={imageDimensions()} siblings={imageNav.siblings()} activeSiblingIndex={imageNav.activeIndex()} onStepSibling={imageNav.step}
        client={effectiveClient()} projectCwd={effectiveCwd()} canCopyText={canCopyText()} onCopyText={handleCopy}
        supportsSourceToggle={fmt().supportsSourceToggle && isContentReady()} viewMode={viewMode()}
        onToggleViewMode={() => { setAnnotate(false); mdSelection.set(null); codeSelection.set(null); viewMode.set(viewMode() === "rendered" ? "source" : "rendered"); }}
        onOpenExternal={!props.artifact.readOnly && props.artifact.path ? handleOpenExternal : undefined}
        readOnly={props.artifact.readOnly} onPullToLocal={props.artifact.onPullToLocal}
        commentButtonLabel={commentAction()?.label} commentButtonTestID={commentAction()?.testID} commentButtonActive={commentAction()?.active} onAddComment={commentAction()?.onPress}
        textZoomScale={isTextZoomable() ? textZoom() : undefined} onResetTextZoom={zoomTextReset}
      />

      <ArtifactOutdatedCommentsBar comments={commentsStore.comments()} isImage={fmt().kind === "image"} showOutdatedGhost={outdatedCtrl.showOutdatedGhost()} reanchoringComment={outdatedCtrl.reanchoringComment()} onToggleGhost={outdatedCtrl.toggleGhost} onStartReanchor={outdatedCtrl.startReanchor} onCancelReanchor={outdatedCtrl.cancelReanchor} onArchiveHistory={outdatedCtrl.archiveComment} />

      <If when={Boolean(props.artifact.loading)}>
        <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 12 }}><Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "正在读取文件内容…" : "Loading file preview…"}</Text></View>
      </If>
      <If when={Boolean(props.artifact.error)}>
        <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().destructive, backgroundColor: palette().surface, padding: 10, gap: 6 }}><Text testID="artifact-preview-error" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>{props.artifact.error ?? ""}</Text></View>
      </If>

      <View testID="artifact-preview-stage" onLayout={(e) => { const h = e.bounds?.size?.height; if (h && h > 0) stageHeight.set(h); }} style={{ width: "100%", position: "relative", minHeight: pendingAnchor() !== null || editingComment() !== null ? 168 : undefined }}>
        <If when={showSourceView()}>
          <ArtifactTextPreview
            content={props.artifact.content ?? ""} maxHeight={previewMaxHeight()} fontScale={textZoom()}
            searchMatches={plainTextMatches().matches} currentSearchMatch={activeMatchIndex()} selection={mdSelection()}
            comments={commentsStore.comments()} activeCommentId={activeCommentId()} hasPendingDraft={pendingAnchor() !== null} pendingTopY={floatingTopY()}
            supportsSourceToggle={fmt().supportsSourceToggle} hasPath={Boolean(props.artifact.path)}
            onTextViewRef={(r) => { plainTextViewRef = r; }} onSelectionChange={(sel) => mdSelection.set(sel)}
            onAddSelectionComment={openSelectionComment} onQuoteSelection={(sel) => quoteSelectionToComposer(sel, false)}
            onSelectCommentCluster={handleSelectCluster} onAddFullComment={() => startNewAnchor({ kind: "block" })}
            onToggleViewMode={fmt().supportsSourceToggle ? () => { mdSelection.set(null); viewMode.set("rendered"); } : undefined}
            onZoomIn={zoomTextIn} onZoomOut={zoomTextOut} onZoomReset={zoomTextReset}
            onCopyContent={() => { void handleCopy(); }} onCopyPath={() => { void copyArtifactPathWithToast(props.artifact.path, isZh()); }}
            onRevealInFolder={handleRevealInFolder} onOpenExternal={handleOpenExternal}
            onOuterContextMenu={(e) => openContextMenu(textMenuActions(fmt().kind === "markdown" ? "markdown" : "text", fmt().supportsSourceToggle ? "rendered" : undefined), e.pagePosition)}
          />
        </If>

        <If when={isContentReady() && fmt().kind === "markdown" && viewMode() === "rendered"}>
          <ArtifactMarkdownPreview
            markdown={renderedMarkdown()} plainText={markdownPlainText()} maxHeight={previewMaxHeight()} fontScale={textZoom()}
            searchMatches={markdownMatches().matches} currentSearchMatch={activeMatchIndex()} selection={mdSelection()}
            comments={commentsStore.comments()} activeCommentId={activeCommentId()} hasPendingDraft={pendingAnchor() !== null} pendingTopY={floatingTopY()}
            viewMode={viewMode()} hasPath={Boolean(props.artifact.path)} readOnly={props.artifact.readOnly}
            onTextViewRef={(r) => { textViewRef = r; }} onSelectionChange={(sel) => mdSelection.set(sel)}
            onAddSelectionComment={openSelectionComment} onQuoteSelection={(sel) => quoteSelectionToComposer(sel, false)}
            onSelectCommentCluster={handleSelectCluster} onAddFullComment={() => startNewAnchor({ kind: "block" })}
            onToggleViewMode={() => { mdSelection.set(null); viewMode.set("source"); }}
            onZoomIn={zoomTextIn} onZoomOut={zoomTextOut} onZoomReset={zoomTextReset}
            onCopyContent={() => { void handleCopy(); }} onCopyPath={() => { void copyArtifactPathWithToast(props.artifact.path, isZh()); }}
            onRevealInFolder={handleRevealInFolder} onOpenExternal={handleOpenExternal}
            onOuterContextMenu={(e) => openContextMenu(textMenuActions("markdown", "source"), e.pagePosition)}
          />
        </If>

        <If when={isContentReady() && isTabularData() && viewMode() === "rendered"}>
          <View style={{ width: "100%", flexDirection: "row", alignItems: "stretch", gap: 4 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <ArtifactDataTablePreview
                testID="artifact-preview-table" path={props.artifact.path || props.artifact.title} title={props.artifact.title}
                content={props.artifact.content ?? ""} delimiter={fmt().delimiter} maxHeight={previewMaxHeight()} fontScale={textZoom()}
                onCiteSelection={(md) => { lastTableSelection.set(md); props.onCiteSelection?.(md); }}
                onTableContextMenu={(info) => openContextMenu({ kind: "table", tableRow: info.rowIdx, hasSelection: Boolean(info.selectionMarkdown), ...textZoomMenuActions, onCopySelection: () => { if (info.selectionMarkdown) void Clipboard.writeText(info.selectionMarkdown).catch(() => {}); }, onAddTableRowComment: (rowIdx) => startNewAnchor({ kind: "table_row", startLine: rowIdx !== undefined ? rowIdx + 1 : undefined, endLine: rowIdx !== undefined ? rowIdx + 1 : undefined, exact: sanitizeAnchorText(info.selectionMarkdown) }) }, info.pagePosition)}
              />
            </View>
            <ArtifactMarginCommentGutter comments={commentsStore.comments()} activeCommentId={activeCommentId()} totalLines={parsedTable()?.totalRows ?? 10} containerHeight={previewMaxHeight()} hasPendingDraft={pendingAnchor() !== null} pendingTopY={floatingTopY()} onSelectCluster={handleSelectCluster} />
          </View>
        </If>

        <If when={isContentReady() && isCodeEditable() && viewMode() === "rendered"}>
          <View testID="artifact-preview-code" style={{ width: "100%" }}>
            <ArtifactCodeEditor
              path={props.artifact.path || props.artifact.title} content={fmt().kind === "json" ? (formattedJson()?.formatted ?? "") : (props.artifact.content ?? "")}
              language={fmt().language} readOnly={props.artifact.readOnly} height={previewMaxHeight()} fontScale={textZoom()} comments={commentsStore.comments()} selection={codeSelection()}
              activeCommentId={activeCommentId()} activeCommentLine={activeCodeLine()} hasPendingDraft={pendingAnchor() !== null} pendingTopY={floatingTopY()}
              onRequestNewAnchor={(anchor, topY) => startNewAnchor(anchor, topY)} onSelectCommentCluster={handleSelectCluster}
              onQuoteSelection={(sel) => quoteSelectionToComposer(sel, true)} onSelectionChange={(sel) => codeSelection.set(sel)}
              onSave={!props.artifact.readOnly && props.onSaveFile && props.artifact.path ? async (next) => { await props.onSaveFile?.(props.artifact.path, next); await commentsStore.reanchorComments(); } : undefined}
              onCodeContextMenu={(info) => openContextMenu({ kind: fmt().kind === "json" ? "json" : "code", codeLine: info.line1, onCopySelection: info.copySelection, onAddCodeLineComment: triggerCodeLineComment, ...textZoomMenuActions }, info.pagePosition)}
            />
          </View>
        </If>

        <If when={isContentReady() && fmt().kind === "image" && (!props.artifact.readOnly || Boolean(props.artifact.dataUrl))}>
          <ArtifactImagePreview
            path={props.artifact.dataUrl || props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()} client={effectiveClient()} projectCwd={effectiveCwd()} annotateMode={annotateMode()} showOutdatedGhost={outdatedCtrl.showOutdatedGhost()} reanchoringComment={outdatedCtrl.reanchoringComment()} comments={commentsStore.comments()} activeCommentId={activeCommentId()}
            zoomCommand={imageZoomCmd()} focusRequest={imageFocusReq()} onOpenExternal={!props.artifact.readOnly && props.artifact.path ? handleOpenExternal : undefined} onDimensionsChange={(dims) => imageDimensions.set(dims)}
            onCreateAnchor={(anchor) => { void outdatedCtrl.handlePickedAnchor(anchor, imgAnchorY(anchor.y), 22); }}
            onSelectComment={(c) => { setAnnotate(false); handleJumpToComment(c, true, imgAnchorY(c.anchor.y), 22, true); }}
            onCommentContextMenu={(comment, e) => openContextMenu({ kind: "image", hitComment: comment, ...imageZoomMenuActions, onEditComment: (c) => openEditComment(c, [c], imgAnchorY(c.anchor.y), 22), onSendCommentToAssistant: (c) => submitComments([c]), onDeleteComment: (c) => { void commentsStore.deleteComment(c.id); }, onAddPinAtPoint: () => annotateMode.set(true) }, e.pagePosition)}
            onImageContextMenu={(info) => openContextMenu({ kind: "image", normalizedPoint: info.normalizedPoint, ...imageZoomMenuActions, onAddPinAtPoint: (pt) => { const dims = sanitizeImageDimensions(imageDimensions()); if (pt && pt.inside) void outdatedCtrl.handlePickedAnchor({ kind: "image_pin", x: pt.x, y: pt.y, ...(dims ? { imageWidth: dims.width, imageHeight: dims.height } : {}) }, imgAnchorY(pt.y), 22); else annotateMode.set(true); } }, info.pagePosition)}
          />
        </If>

        <If when={isContentReady() && fmt().kind === "pdf" && !props.artifact.readOnly}>
          <View style={{ width: "100%", position: "relative" }}>
            <ArtifactPdfPreview
              path={props.artifact.path} title={props.artifact.title} maxHeight={previewMaxHeight()} targetPage={pdfPage()} zoomScale={pdfZoom()} onOpenExternal={handleOpenExternal}
              onPageStateChange={(page, count) => { pdfPage.set(page); pdfPageCount.set(count); }}
              onPdfContextMenu={(e, page) => openContextMenu({ kind: "pdf", pdfPage: page, onAddPdfPageComment: (p) => { void outdatedCtrl.handlePickedAnchor({ kind: "page", page: p }, 36); }, onZoomIn: () => pdfZoom.set(stepBoundedZoom(pdfZoom(), "in")), onZoomOut: () => pdfZoom.set(stepBoundedZoom(pdfZoom(), "out")), onZoomReset: () => pdfZoom.set(1) }, e.pagePosition)}
            />
            <ArtifactCornerCommentBadges comments={commentsStore.comments()} activeCommentId={activeCommentId()} onSelectComment={(c) => handleJumpToComment(c, true, 10, MARGIN_BUBBLE_SIZE)} />
          </View>
        </If>

        <If when={isContentReady() && fmt().kind === "html" && viewMode() === "rendered"}>
          <View testID="artifact-preview-html" style={{ width: "100%", flex: 1, minHeight: 280, position: "relative" }}>
            <LazyArtifactWebView
              open={true} kind="html" hideHeader={true} height={computeHtmlPreviewHeight(previewMaxHeight(), false)} zoom={webZoom() !== 1 ? String(webZoom()) : undefined}
              pdfHtml={buildHtmlPreviewDocument(props.artifact.content ?? "", fmt().isSvg)} enableElementPicker={true} elementPickerActive={annotateMode()}
              onElementPicked={(el) => { void outdatedCtrl.handlePickedAnchor({ kind: "web_element", selector: el.selector, tagName: el.tagName, elementText: el.elementText || undefined, x: el.x, y: el.y, width: el.width, height: el.height, exact: sanitizeAnchorText(el.elementText || el.selector) }, 42); }}
              onWebContextMenu={() => openContextMenu({ kind: "html", onPickWebElement: () => annotateMode.set(true), onAddWebPageComment: () => startNewAnchor({ kind: "block" }, 42), onZoomIn: () => webZoom.set(stepBoundedZoom(webZoom(), "in")), onZoomOut: () => webZoom.set(stepBoundedZoom(webZoom(), "out")), onZoomReset: () => webZoom.set(1) })}
              testID="artifact-preview-webview" onClose={() => viewMode.set("source")} onRetry={() => { viewMode.set("source"); queueMicrotask(() => viewMode.set("rendered")); }}
            />
            <ArtifactCornerCommentBadges comments={commentsStore.comments()} activeCommentId={activeCommentId()} onSelectComment={(c) => handleJumpToComment(c, true, 10, MARGIN_BUBBLE_SIZE)} />
          </View>
        </If>

        <If when={isContentReady() && (fmt().kind === "binary" || (Boolean(props.artifact.readOnly) && ((fmt().kind === "image" && !props.artifact.dataUrl) || fmt().kind === "pdf")))}>
          <View testID="artifact-preview-binary-card" onContextMenu={(e) => openContextMenu({ kind: "binary" }, e.pagePosition)} style={{ width: "100%", borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: SPACE.lg, gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{props.artifact.title}</Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>{props.artifact.readOnly && props.artifact.content ? props.artifact.content : (isZh() ? (fmt().descriptionZh ?? "二进制数据文件，不支持纯文本直接展示。") : (fmt().descriptionEn ?? "Binary file. Open with the system default application."))}</Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>{props.artifact.path}</Text>
            <View style={{ flexDirection: "row", paddingTop: 4 }}><V2Button testID="artifact-preview-binary-open-btn" variant="primary" size="xs" onPress={() => { if (props.artifact.readOnly && props.artifact.onPullToLocal) void props.artifact.onPullToLocal(); else handleOpenExternal(); }}>{props.artifact.readOnly && props.artifact.onPullToLocal ? (isZh() ? "拉取到本地" : "Pull to Local") : (isZh() ? "用系统默认应用打开" : "Open with Default App")}</V2Button></View>
          </View>
        </If>

        <ArtifactFloatingCommentCard
          pendingAnchor={pendingAnchor()} editingComment={editingComment()} clusterComments={activeCluster()}
          anchorTopY={floatingTopY()} anchorHeight={floatingAnchorH()} containerHeight={stageHeight() ?? previewMaxHeight()} rightOffset={fmt().kind === "image" ? 16 : 42}
          onSaveComment={async (input) => { const gen = artifactGen; await commentsStore.saveComment(input); if (gen === artifactGen && (input.id ? editingComment()?.id === input.id : pendingAnchor() === input.anchor)) closeFloatingCard(); }}
          onCancelDraft={closeFloatingCard}
          onDeleteComment={async (id) => { if (editingComment()?.id === id) closeFloatingCard(); await commentsStore.deleteComment(id); }}
          onSelectClusterComment={(c) => { editingComment.set(c); activeCommentId.set(c.id); handleJumpToComment(c, false); }}
        />
      </View>
    </View>
  );
}
