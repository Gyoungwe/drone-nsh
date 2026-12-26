import { effect, keymap, signal, View } from "nsh";
import { ArtifactFloatingCommentCard } from "../../app/ArtifactFloatingCommentCard";
import { ArtifactImagePinOverlay } from "../../app/ArtifactImagePinOverlay";
import { ArtifactImagePreview } from "../../app/ArtifactImagePreview";
import type { Size2D } from "../../app/artifact-image-viewport";
import { extractSlideErrorCode, sanitizeSlideError, type DroneClient } from "../../client";
import type {
  SlideDeckSnapshot, SlideElementOp, SlideElementStyle, SlideInsertKind,
  SlideMutationResult, SlideNativePayloadKind, SlidePagePreviewResult,
} from "../../client/protocol.generated";
import { language } from "../../i18n";
import { EmptyState, InlineBanner } from "../../primitives";
import { palette, RADIUS, SPACE } from "../../theme";
import { LazyArtifactWebView, type LazyArtifactWebViewHandle } from "../literature/LazyArtifactWebView";
import { buildSandboxedHtmlPreview } from "../literature/reader-continuous-pdf";
import { pickSlideImagePath, SlideElementPropertyBar } from "./SlideElementPropertyBar";
import { SlideNativeDataModal } from "./SlideNativeDataModal";
import { SlideNoticeBanner, SlideStageToolbar } from "./SlideStageToolbar";
import {
  buildSlideDirectEditorRestoreJs, buildSlideDirectEditorScript, createSlideEditorBridgeToken,
  parseSlideDirectEditorMessage, type SlideSelectedElementPayload,
} from "./slide-direct-editor-script";
import { st } from "./slide-strings";
import { createSlideAnnotations } from "./use-slide-annotations";
import type { SlideHistoryNotice } from "./use-slide-edit-history";

export interface SlideCanvasStageProps {
  readonly client: DroneClient;
  readonly snapshot: SlideDeckSnapshot;
  readonly preview: SlidePagePreviewResult | null;
  readonly currentIndex: number;
  readonly active: boolean;
  readonly exporting: boolean;
  readonly editMode?: boolean;
  readonly onEditModeChange?: (next: boolean) => void;
  readonly onInlineTextEditingChange?: (editing: boolean) => void;
  readonly onPatchElements?: (input: { readonly slideIndex: number; readonly ops: readonly SlideElementOp[]; readonly summary?: string }) => Promise<SlideMutationResult | null>;
  readonly onSlideMutated?: (svgContent?: string) => void;
  readonly canUndo?: boolean;
  readonly canRedo?: boolean;
  readonly headRevId?: string;
  readonly historyOpen?: boolean;
  readonly historyBusy?: boolean;
  readonly historyNotice?: SlideHistoryNotice | null;
  readonly onUndo?: () => void;
  readonly onRedo?: () => void;
  readonly onToggleHistory?: () => void;
  readonly onDismissNotice?: () => void;
  readonly onBack: () => void;
  readonly onStepSlide: (delta: -1 | 1) => void;
  readonly onExportPptx: () => void;
  readonly onOpenPptx: (revealOnly?: boolean) => void;
  readonly initialSelected?: SlideSelectedElementPayload | null;
  readonly testID?: string;
}

interface NativeModalState {
  readonly open: boolean; readonly kind: SlideNativePayloadKind;
  readonly elementId: string | null; readonly initialJson?: Readonly<Record<string, unknown>>;
}

export function parseSlideAspectRatio(raw?: string | number): number {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) return raw;
  return raw === "4:3" ? 4 / 3 : raw === "16:10" ? 16 / 10 : 16 / 9;
}

/** Computes the largest presentation card fitting `stage` at exact slide aspect ratio (zero letterbox bars). */
export function fitSlideCanvasSize(stage: Size2D, aspectRatio: string | number = "16:9", maxWidth = 960, padding = 36): Size2D {
  const ratio = parseSlideAspectRatio(aspectRatio);
  const availW = Math.max(160, Math.min(maxWidth, stage.width - padding));
  const availH = Math.max(90, stage.height - padding);
  let width = availW, height = width / ratio;
  if (height > availH) { height = availH; width = height * ratio; }
  return { width: Math.round(width), height: Math.round(height) };
}

/** Applies a deterministic +36/+36 (mod 4) stagger offset clamped inside the 1280x720 slide viewBox. */
export function staggerInsertBBox(base: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }, insertIndex: number, viewW = 1280, viewH = 720) {
  const step = (Math.max(0, insertIndex) % 4) * 36;
  return { x: Math.max(0, Math.min(viewW - base.w, base.x + step)), y: Math.max(0, Math.min(viewH - base.h, base.y + step)), w: base.w, h: base.h };
}

/**
 * State C center stage: single-row toolbar, mutually exclusive Preview / Direct Edit (E) /
 * Annotate (C) modes, single `<LazyArtifactWebView>` with host-injected direct editor,
 * floating `SlideElementPropertyBar`, and `SlideNativeDataModal`.
 */
export function SlideCanvasStage(props: SlideCanvasStageProps) {
  const viewMode = signal<"svg" | "png">("svg");
  const localEditMode = signal(false);
  const annotateMode = signal(false);
  const stageSize = signal<Size2D>({ width: 720, height: 480 });
  const canvasSize = signal<Size2D>({ width: 640, height: 360 });
  const selectedElement = signal<SlideSelectedElementPayload | null>(props.initialSelected ?? null);
  const patchBusy = signal(false);
  const editError = signal<string | null>(null);
  const localSvgOverride = signal<string | null>(null);
  const nativeModal = signal<NativeModalState>({ open: false, kind: "table", elementId: null });

  const bridgeToken = createSlideEditorBridgeToken();
  let webViewHandle: LazyArtifactWebViewHandle | null = null;
  let patchSeq = 0, inSelfPatch = 0, insertCount = 0;
  let lastSelfPatchedRev: number | null = null, lastSelfPatchedSvg: string | null = null;
  let lastDeckId = props.snapshot.deck.id, lastSlideIndex = props.currentIndex, lastPreviewRev = props.preview?.revision;

  const isEditMode = () => (props.editMode !== undefined ? props.editMode : localEditMode());
  const setEditMode = (next: boolean) => {
    if (next) { annotateMode.set(false); viewMode.set("svg"); }
    else selectedElement.set(null);
    editError.set(null);
    localEditMode.set(next);
    props.onEditModeChange?.(next);
  };
  const toggleAnnotateMode = () => {
    const next = !annotateMode();
    if (next && isEditMode()) setEditMode(false);
    annotateMode.set(next);
  };

  const slideRatio = () => parseSlideAspectRatio(props.snapshot.deck.aspectRatio);
  const frameSize = () => fitSlideCanvasSize(stageSize(), slideRatio());
  const naturalDims = (): Size2D => ({ width: 1600, height: Math.round(1600 / slideRatio()) });
  const activeCanvasSize = (): Size2D => {
    const m = canvasSize();
    return m.width > 0 && m.height > 0 ? m : frameSize();
  };
  const currentSlide = () => props.snapshot.slides.find((s) => s.index === props.currentIndex) ?? null;
  const hasReviewPng = () => Boolean(props.preview?.reviewPngAbsolutePath);
  const hasPptx = () => props.snapshot.pptxFiles.length > 0;
  const activeRelPath = () => {
    const slide = currentSlide();
    if (viewMode() === "png" && slide?.reviewPngRelativePath) return slide.reviewPngRelativePath;
    return props.preview?.svgRelativePath ?? slide?.svgRelativePath ?? `svg_output/slide_${String(props.currentIndex).padStart(2, "0")}.svg`;
  };

  const annotations = createSlideAnnotations({
    client: () => props.client, snapshot: () => props.snapshot, currentIndex: () => props.currentIndex,
    activeRelPath, activeCanvasSize, naturalDims, annotateMode: () => annotateMode(),
  });

  const bindingBadge = () =>
    props.snapshot.deck.bindingMode === "project-bound"
      ? st("gallery.badge.project", { name: props.snapshot.deck.projectName || props.snapshot.deck.slug })
      : st("gallery.badge.standalone");

  const svgHtml = () => {
    const raw = localSvgOverride() ?? props.preview?.svgContent;
    return raw ? buildSandboxedHtmlPreview(raw, true, { fitCanvas: true }) : undefined;
  };

  const directEditorJs = () => {
    const p = palette();
    return buildSlideDirectEditorScript({
      active: isEditMode(), token: bridgeToken, accentColor: p.primary, surfaceColor: p.popover,
      inkColor: p.ink, borderColor: p.borderStrong, lang: language(), selectedElementId: selectedElement()?.elementId ?? null,
    });
  };

  effect(() => {
    const deckId = props.snapshot.deck.id, idx = props.currentIndex, rev = props.preview?.revision, svg = props.preview?.svgContent;
    const slideChanged = deckId !== lastDeckId || idx !== lastSlideIndex;
    const revChanged = rev !== lastPreviewRev;
    lastDeckId = deckId; lastSlideIndex = idx; lastPreviewRev = rev;
    if (slideChanged) { insertCount = 0; lastSelfPatchedSvg = null; }
    if (!slideChanged && !revChanged) return;
    if (!slideChanged && (inSelfPatch > 0 || (rev !== undefined && rev === lastSelfPatchedRev) || (lastSelfPatchedSvg !== null && svg === lastSelfPatchedSvg))) {
      queueMicrotask(() => { localSvgOverride.set(null); });
      return;
    }
    patchSeq += 1; lastSelfPatchedRev = null; lastSelfPatchedSvg = null;
    queueMicrotask(() => { localSvgOverride.set(null); selectedElement.set(null); editError.set(null); patchBusy.set(false); props.onInlineTextEditingChange?.(false); });
  });

  effect(() => {
    if (isEditMode() && annotateMode()) queueMicrotask(() => annotateMode.set(false));
    if (!isEditMode()) queueMicrotask(() => props.onInlineTextEditingChange?.(false));
    if ((!hasReviewPng() || isEditMode()) && viewMode() === "png") queueMicrotask(() => viewMode.set("svg"));
  });

  effect(() => {
    if (!props.active) return;
    const bindings: Record<string, () => void> = { c: toggleAnnotateMode, up: () => props.onStepSlide(-1), down: () => props.onStepSlide(1) };
    if (!props.onEditModeChange) bindings.e = () => setEditMode(!isEditMode());
    return keymap.bind(bindings, { when: "notEditing" });
  });

  const runPatchOps = async (ops: readonly SlideElementOp[], summary: string, keepSelectionId?: string | null) => {
    if (patchBusy()) return;
    const seq = ++patchSeq, targetDeckId = props.snapshot.deck.id, targetIndex = props.currentIndex, baseRev = props.preview?.revision;
    const isSameSlide = () => seq === patchSeq && props.snapshot.deck.id === targetDeckId && props.currentIndex === targetIndex;
    patchBusy.set(true); editError.set(null); inSelfPatch += 1;
    try {
      const res = props.onPatchElements
        ? await props.onPatchElements({ slideIndex: targetIndex, ops, summary })
        : await props.client.slides?.patchElements({
            deckId: targetDeckId, slideIndex: targetIndex, ops,
            expectedHeadRev: props.snapshot.headRevId, summary, actor: "user", source: "canvas_edit",
          });
      if (!isSameSlide()) return;
      if (props.preview?.revision !== baseRev && props.preview?.revision !== undefined) lastSelfPatchedRev = props.preview.revision;
      if (res?.svgContent) { lastSelfPatchedSvg = res.svgContent; localSvgOverride.set(res.svgContent); }
      if (res) props.onSlideMutated?.(res.svgContent);
      if (keepSelectionId && webViewHandle) {
        queueMicrotask(() => { if (isSameSlide()) webViewHandle?.injectJavaScript(buildSlideDirectEditorRestoreJs(keepSelectionId)); });
      }
    } catch (err) {
      if (!isSameSlide()) return;
      const code = extractSlideErrorCode(err);
      if (code === "REVISION_CONFLICT") { editError.set(st("edit.error.conflict")); props.onSlideMutated?.(); }
      else if (code === "USER_EDIT_PROTECTED") { editError.set(st("edit.error.protected")); props.onSlideMutated?.(); }
      else if (code === "SLIDE_LOCKED_BY_USER") editError.set(st("edit.error.locked"));
      else editError.set(sanitizeSlideError(err));
    } finally { inSelfPatch = Math.max(0, inSelfPatch - 1); if (seq === patchSeq) patchBusy.set(false); }
  };

  const syncDirectEditorToWebView = (handle: LazyArtifactWebViewHandle | null) => {
    handle?.injectJavaScript(directEditorJs());
  };

  const handleBridgeMessage = (msg: unknown) => {
    const parsed = parseSlideDirectEditorMessage(msg, bridgeToken);
    if (!parsed) return;
    if (parsed.type === "slide_editor_ready") { syncDirectEditorToWebView(webViewHandle); return; }
    if (!isEditMode()) return;
    if (parsed.type === "slide_inline_editing") { props.onInlineTextEditingChange?.(parsed.editing); return; }
    if (parsed.type === "slide_deselect") { selectedElement.set(null); return; }
    if (parsed.type === "slide_select") { selectedElement.set(parsed); return; }
    if (parsed.type === "slide_open_native_data") {
      nativeModal.set({ open: true, kind: parsed.kind, elementId: parsed.elementId, initialJson: parsed.nativeJson });
      return;
    }
    const sel = selectedElement();
    if (sel && sel.elementId === parsed.elementId) {
      selectedElement.set(parsed.op === "update_text"
        ? { ...sel, text: parsed.text }
        : { ...sel, bbox: { x: sel.bbox.x + parsed.dx, y: sel.bbox.y + parsed.dy, w: parsed.width, h: parsed.height } });
    }
    const op: SlideElementOp = parsed.op === "update_text"
      ? { op: "update_text", elementId: parsed.elementId, text: parsed.text }
      : { op: "transform", elementId: parsed.elementId, dx: parsed.dx, dy: parsed.dy, width: parsed.width, height: parsed.height };
    void runPatchOps([op], parsed.op === "update_text" ? "Update slide text" : "Move or resize element", parsed.elementId);
  };

  const handleUpdateStyle = (patch: SlideElementStyle) => {
    const sel = selectedElement();
    if (!sel) return;
    selectedElement.set({ ...sel, style: { ...sel.style, ...patch } });
    void runPatchOps([{ op: "update_style", elementId: sel.elementId, ...patch }], "Update element style", sel.elementId);
  };

  const handleInsertElement = (kind: SlideInsertKind) => {
    if (kind === "table" || kind === "chart" || kind === "formula") {
      nativeModal.set({ open: true, kind, elementId: null, initialJson: undefined });
      return;
    }
    if (kind === "image") {
      void (async () => {
        const picked = await pickSlideImagePath(props.client);
        if (picked.cancelled) return;
        if (picked.invalidExt || !picked.path) { editError.set(st("edit.insert.imageInvalidExt")); return; }
        await runPatchOps([{ op: "insert", kind: "image", bbox: staggerInsertBBox({ x: 180, y: 160, w: 360, h: 240 }, insertCount++), props: { href: picked.path } }], "Insert image");
      })();
      return;
    }
    const bbox = staggerInsertBBox(kind === "text" ? { x: 120, y: 120, w: 420, h: 64 } : { x: 180, y: 180, w: 280, h: 160 }, insertCount++);
    const propsMap = kind === "text" ? { text: "New Text", fontSize: 28 } : { fill: palette().primary, rx: 8 };
    void runPatchOps([{ op: "insert", kind, bbox, props: propsMap }], `Insert ${kind}`);
  };

  const handleSubmitNativeData = (payload: { readonly elementId: string | null; readonly kind: SlideNativePayloadKind; readonly nativeJson: Readonly<Record<string, unknown>> }) => {
    nativeModal.set({ ...nativeModal(), open: false });
    const sel = selectedElement();
    if (payload.elementId && sel && sel.elementId === payload.elementId) selectedElement.set({ ...sel, nativeJson: payload.nativeJson });
    const op: SlideElementOp = payload.elementId
      ? { op: "update_native_payload", elementId: payload.elementId, kind: payload.kind, nativeJson: payload.nativeJson }
      : { op: "insert", kind: payload.kind, bbox: staggerInsertBBox({ x: 140, y: 160, w: 680, h: 360 }, insertCount++), nativeJson: payload.nativeJson };
    void runPatchOps([op], payload.elementId ? `Update native ${payload.kind}` : `Insert native ${payload.kind}`, payload.elementId);
  };

  return (
    <View testID={props.testID ?? "slide-canvas-stage"} style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}>
      <SlideStageToolbar
        title={props.snapshot.deck.title} bindingMode={props.snapshot.deck.bindingMode} bindingBadge={bindingBadge()}
        hasReviewPng={hasReviewPng()} hasPptx={hasPptx()} viewMode={viewMode()} editMode={isEditMode()}
        annotateMode={annotateMode()} svgAnnotateSubmode={annotations.svgAnnotateSubmode()} exporting={props.exporting}
        onBack={props.onBack} onViewModeChange={(m) => viewMode.set(m)} onToggleEdit={() => setEditMode(!isEditMode())}
        onToggleAnnotate={toggleAnnotateMode} onSvgAnnotateSubmodeChange={(m) => annotations.svgAnnotateSubmode.set(m)}
        onExportPptx={props.onExportPptx} onOpenPptx={props.onOpenPptx}
        canUndo={props.canUndo} canRedo={props.canRedo} headRevId={props.headRevId}
        historyOpen={props.historyOpen} historyBusy={props.historyBusy}
        onUndo={props.onUndo} onRedo={props.onRedo} onToggleHistory={props.onToggleHistory}
      />

      <If when={isEditMode()}>
        <SlideElementPropertyBar
          selected={selectedElement()}
          busy={patchBusy()}
          onUpdateStyle={handleUpdateStyle}
          onDeleteElement={(id) => { selectedElement.set(null); void runPatchOps([{ op: "delete", elementId: id }], "Delete element", null); }}
          onOpenNativeData={(elementId, kind, initialJson) => nativeModal.set({ open: true, kind, elementId, initialJson })}
          onInsertElement={handleInsertElement}
        />
      </If>

      <If when={Boolean(props.historyNotice)}>
        <SlideNoticeBanner notice={props.historyNotice!} onOpenPptx={props.onOpenPptx} onDismiss={props.onDismissNotice} />
      </If>

      <If when={Boolean(editError())}>
        <View style={{ paddingHorizontal: SPACE.md, paddingTop: SPACE.sm }}>
          <InlineBanner testID="slide-edit-error-banner" tone="warn" title={editError() ?? ""} />
        </View>
      </If>

      <View
        testID="slide-canvas-stage-viewport"
        onLayout={(e) => { if (e.bounds.size.width > 0 && e.bounds.size.height > 0) stageSize.set(e.bounds.size); }}
        style={{ flex: 1, minHeight: 0, position: "relative", padding: SPACE.lg, alignItems: "center", justifyContent: "center", backgroundColor: palette().surfaceSubtle }}
      >
        <If
          when={props.snapshot.slides.length > 0 && Boolean(props.preview)}
          else={<EmptyState testID="slide-canvas-empty" title={st("stage.emptyCanvasTitle")} hint={st("stage.emptyCanvasHint")} />}
        >
          <View
            testID="slide-canvas-frame"
            onLayout={(e) => { if (e.bounds.size.width > 0 && e.bounds.size.height > 0) canvasSize.set(e.bounds.size); }}
            style={{
              width: frameSize().width, height: frameSize().height, flexShrink: 0, position: "relative",
              backgroundColor: palette().canvas, borderWidth: viewMode() === "png" && hasReviewPng() ? 1 : 0,
              borderColor: palette().borderStrong, borderRadius: RADIUS.panel, overflow: "hidden",
            }}
          >
            <If
              when={viewMode() === "png" && hasReviewPng() && !isEditMode()}
              else={
                <View style={{ width: "100%", height: "100%", position: "relative" }}>
                  <LazyArtifactWebView
                    testID="slide-canvas-webview"
                    open={props.active}
                    kind="html"
                    pdfHtml={svgHtml()}
                    hideHeader={true}
                    fillHeight={false}
                    height={Math.max(88, frameSize().height - 2)}
                    enableElementPicker={!isEditMode()}
                    elementPickerActive={!isEditMode() && annotateMode() && annotations.svgAnnotateSubmode() === "element"}
                    onElementPicked={annotations.handleElementPicked}
                    extraBridgeJs={directEditorJs()}
                    onBridgeMessage={handleBridgeMessage}
                    onReady={(h) => { webViewHandle = h; syncDirectEditorToWebView(h); }}
                    onClose={() => undefined}
                  />
                  <If when={!isEditMode() && annotateMode() && annotations.svgAnnotateSubmode() === "region"}>
                    <View
                      testID="slide-svg-region-overlay"
                      onPressDown={annotations.handleRegionPointerDown}
                      onMouseMove={annotations.handleRegionPointerMove}
                      onMouseUp={annotations.handleRegionPointerUp}
                      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
                    >
                      <ArtifactImagePinOverlay
                        comments={annotations.pageComments()}
                        stageSize={activeCanvasSize()}
                        naturalDims={naturalDims()}
                        annotateMode={true}
                        draftDragRect={annotations.draftDragRect()}
                        onSelectComment={annotations.openEditComment}
                      />
                    </View>
                  </If>
                </View>
              }
            >
              <ArtifactImagePreview
                path={props.preview?.reviewPngAbsolutePath ?? ""} title={props.snapshot.deck.title}
                maxHeight={Math.max(120, frameSize().height)} annotateMode={annotateMode()}
                comments={annotations.pageComments()} onCreateAnchor={annotations.openNewComment}
                onSelectComment={annotations.openEditComment}
              />
            </If>
          </View>
        </If>

        <ArtifactFloatingCommentCard
          pendingAnchor={annotations.pendingAnchor()} editingComment={annotations.editingComment()}
          containerHeight={Math.max(360, stageSize().height)} onSaveComment={annotations.handleSaveComment}
          onCancelDraft={annotations.closeCommentCard} onDeleteComment={annotations.handleDeleteComment}
        />
      </View>

      <SlideNativeDataModal
        open={nativeModal().open} kind={nativeModal().kind} elementId={nativeModal().elementId}
        initialJson={nativeModal().initialJson} saving={patchBusy()}
        onClose={() => nativeModal.set({ ...nativeModal(), open: false })} onSubmit={handleSubmitNativeData}
      />
    </View>
  );
}
