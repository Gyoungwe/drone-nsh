import { effect, keymap, signal, View, type MouseEvent, type PressEvent } from "nsh";
import { ArtifactFloatingCommentCard } from "../../app/ArtifactFloatingCommentCard";
import { ArtifactImagePinOverlay } from "../../app/ArtifactImagePinOverlay";
import { ArtifactImagePreview } from "../../app/ArtifactImagePreview";
import { stageCommentRefsInMap } from "../../app/artifact-comments-staging";
import { toArtifactCommentRef } from "../../app/artifact-comments-store";
import { classifyPinOrRegionGesture, computeDragBoxStageRect, type Point2D, type Rect2D, type Size2D } from "../../app/artifact-image-viewport";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../../client";
import type { SlideDeckSnapshot, SlidePagePreviewResult } from "../../client/protocol.generated";
import { EmptyState } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { LazyArtifactWebView } from "../literature/LazyArtifactWebView";
import { buildSandboxedHtmlPreview } from "../literature/reader-continuous-pdf";
import type { PickedWebElement } from "../literature/webview-element-picker";
import { SlideStageToolbar } from "./SlideStageToolbar";
import { st } from "./slide-strings";

export interface SlideCanvasStageProps {
  readonly client: DroneClient;
  readonly snapshot: SlideDeckSnapshot;
  readonly preview: SlidePagePreviewResult | null;
  readonly currentIndex: number;
  readonly active: boolean;
  readonly exporting: boolean;
  readonly onBack: () => void;
  readonly onStepSlide: (delta: -1 | 1) => void;
  readonly onExportPptx: () => void;
  readonly onOpenPptx: (revealOnly?: boolean) => void;
  readonly testID?: string;
}

let localCommentSeq = 0;

/**
 * State C center stage: single-row restrained toolbar, 16:9 canvas with at most ONE
 * `<LazyArtifactWebView>` (SVG) or `<ArtifactImagePreview>` (PNG review), and C-key
 * annotation loop (element picker + region box overlay + floating comment card).
 */
export function SlideCanvasStage(props: SlideCanvasStageProps) {
  const viewMode = signal<"svg" | "png">("svg");
  const annotateMode = signal(false);
  const svgAnnotateSubmode = signal<"element" | "region">("element");
  const comments = signal<readonly ArtifactComment[]>([]);
  const pendingAnchor = signal<ArtifactCommentAnchor | null>(null);
  const editingComment = signal<ArtifactComment | null>(null);
  const canvasSize = signal<Size2D>({ width: 640, height: 360 });
  const dragStart = signal<Point2D | null>(null);
  const draftDragRect = signal<Rect2D | null>(null);

  const hasReviewPng = () => Boolean(props.preview?.reviewPngAbsolutePath);
  const hasPptx = () => props.snapshot.pptxFiles.length > 0;
  const activeRelPath = () =>
    viewMode() === "png" && props.preview?.reviewPngAbsolutePath
      ? props.preview.reviewPngAbsolutePath
      : props.preview?.svgRelativePath ?? `svg_output/slide_${String(props.currentIndex).padStart(2, "0")}.svg`;

  const bindingBadge = () =>
    props.snapshot.deck.bindingMode === "project-bound"
      ? st("gallery.badge.project", { name: props.snapshot.deck.projectName || props.snapshot.deck.slug })
      : st("gallery.badge.standalone");

  const svgHtml = () => {
    const raw = props.preview?.svgContent;
    if (!raw) return undefined;
    return buildSandboxedHtmlPreview(raw, true, { fitCanvas: true });
  };

  effect(() => {
    if (!hasReviewPng() && viewMode() === "png") viewMode.set("svg");
  });

  effect(() => {
    if (!props.active) return;
    return keymap.bind(
      {
        c: () => {
          annotateMode.set(!annotateMode());
        },
        up: () => props.onStepSlide(-1),
        down: () => props.onStepSlide(1),
      },
      { when: "notEditing" },
    );
  });

  const handleElementPicked = (el: PickedWebElement) => {
    pendingAnchor.set({
      kind: "web_element",
      selector: el.selector,
      tagName: el.tagName,
      elementText: el.elementText,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
      page: props.currentIndex,
    });
    editingComment.set(null);
  };

  const handleRegionPointerDown = (ev: PressEvent) => {
    if (!annotateMode() || svgAnnotateSubmode() !== "region") return;
    const pt = { x: ev.position.x, y: ev.position.y };
    dragStart.set(pt);
    draftDragRect.set(null);
  };

  const handleRegionPointerMove = (ev: MouseEvent) => {
    const start = dragStart();
    if (!start) return;
    draftDragRect.set(
      computeDragBoxStageRect(start, { x: ev.position.x, y: ev.position.y }, canvasSize(), { width: 1600, height: 900 }),
    );
  };

  const handleRegionPointerUp = (ev: MouseEvent) => {
    const start = dragStart();
    dragStart.set(null);
    draftDragRect.set(null);
    if (!start) return;
    const size = canvasSize();
    const anchor = classifyPinOrRegionGesture(
      start,
      { x: ev.position.x, y: ev.position.y },
      size,
      { width: 1600, height: 900 },
    );
    if (anchor) {
      pendingAnchor.set({ ...anchor, page: props.currentIndex });
      editingComment.set(null);
    }
  };

  const handleSaveComment = async (input: { readonly id?: string; readonly anchor: ArtifactCommentAnchor; readonly body: string }) => {
    const deck = props.snapshot.deck;
    const relPath = activeRelPath();
    const anchorWithPage: ArtifactCommentAnchor = { ...input.anchor, page: input.anchor.page ?? props.currentIndex };
    let saved: ArtifactComment;
    if (props.client.comments?.save) {
      saved = await props.client.comments.save({
        id: input.id,
        projectCwd: deck.deckDir,
        relativePath: relPath,
        anchor: anchorWithPage,
        body: input.body,
        sessionId: deck.sessionId,
      });
    } else {
      const prev = input.id ? comments().find((c) => c.id === input.id) : undefined;
      saved = {
        id: input.id ?? `slide-c-${++localCommentSeq}`,
        projectCwd: deck.deckDir,
        relativePath: relPath,
        anchor: anchorWithPage,
        body: input.body,
        status: prev?.status ?? "draft",
        createdAt: prev?.createdAt ?? Date.now(),
        updatedAt: Date.now(),
      };
    }
    const exists = comments().some((c) => c.id === saved.id);
    comments.set(exists ? comments().map((c) => (c.id === saved.id ? saved : c)) : [...comments(), saved]);
    stageCommentRefsInMap([toArtifactCommentRef(saved)], deck.sessionId);
    pendingAnchor.set(null);
    editingComment.set(null);
  };

  const handleDeleteComment = async (id: string) => {
    const target = comments().find((c) => c.id === id);
    await props.client.comments?.delete?.({
      id,
      projectCwd: props.snapshot.deck.deckDir,
      relativePath: target?.relativePath ?? activeRelPath(),
    }).catch(() => undefined);
    comments.set(comments().filter((c) => c.id !== id));
  };

  const pageComments = () => comments().filter((c) => (c.anchor.page ?? props.currentIndex) === props.currentIndex);

  return (
    <View testID={props.testID ?? "slide-canvas-stage"} style={{ flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().canvas }}>
      <SlideStageToolbar
        title={props.snapshot.deck.title}
        bindingMode={props.snapshot.deck.bindingMode}
        bindingBadge={bindingBadge()}
        hasReviewPng={hasReviewPng()}
        hasPptx={hasPptx()}
        viewMode={viewMode()}
        annotateMode={annotateMode()}
        svgAnnotateSubmode={svgAnnotateSubmode()}
        exporting={props.exporting}
        onBack={props.onBack}
        onViewModeChange={(m) => viewMode.set(m)}
        onToggleAnnotate={() => annotateMode.set(!annotateMode())}
        onSvgAnnotateSubmodeChange={(m) => svgAnnotateSubmode.set(m)}
        onExportPptx={props.onExportPptx}
        onOpenPptx={props.onOpenPptx}
      />

      <View
        style={{
          flex: 1,
          minHeight: 0,
          position: "relative",
          padding: 18,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: palette().surfaceSubtle,
        }}
      >
        <If
          when={props.snapshot.slides.length > 0 && Boolean(props.preview)}
          else={
            <EmptyState
              testID="slide-canvas-empty"
              title={st("stage.emptyCanvasTitle")}
              hint={st("stage.emptyCanvasHint")}
            />
          }
        >
          <View
            testID="slide-canvas-frame"
            onLayout={(e) => {
              const { width, height } = e.bounds.size;
              if (width > 0 && height > 0) canvasSize.set({ width, height });
            }}
            style={{
              width: "100%",
              maxWidth: 960,
              flex: 1,
              minHeight: 240,
              position: "relative",
              backgroundColor: palette().canvas,
              borderWidth: 1,
              borderColor: palette().border,
              borderRadius: RADIUS.overlay,
              overflow: "hidden",
            }}
          >
            <If
              when={viewMode() === "png" && hasReviewPng()}
              else={
                <View style={{ flex: 1, position: "relative" }}>
                  <LazyArtifactWebView
                    testID="slide-canvas-webview"
                    open={true}
                    kind="html"
                    pdfHtml={svgHtml()}
                    hideHeader={true}
                    fillHeight={true}
                    enableElementPicker={true}
                    elementPickerActive={annotateMode() && svgAnnotateSubmode() === "element"}
                    onElementPicked={handleElementPicked}
                    onClose={() => undefined}
                  />
                  <If when={annotateMode() && svgAnnotateSubmode() === "region"}>
                    <View
                      testID="slide-svg-region-overlay"
                      onPressDown={handleRegionPointerDown}
                      onMouseMove={handleRegionPointerMove}
                      onMouseUp={handleRegionPointerUp}
                      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
                    >
                      <ArtifactImagePinOverlay
                        comments={pageComments()}
                        stageSize={canvasSize()}
                        naturalDims={{ width: 1600, height: 900 }}
                        annotateMode={true}
                        draftDragRect={draftDragRect()}
                        onSelectComment={(c) => {
                          pendingAnchor.set(null);
                          editingComment.set(c);
                        }}
                      />
                    </View>
                  </If>
                </View>
              }
            >
              <ArtifactImagePreview
                path={props.preview?.reviewPngAbsolutePath ?? ""}
                title={props.snapshot.deck.title}
                maxHeight={Math.max(320, canvasSize().height)}
                annotateMode={annotateMode()}
                comments={pageComments()}
                onCreateAnchor={(anchor) => {
                  pendingAnchor.set({ ...anchor, page: props.currentIndex });
                  editingComment.set(null);
                }}
                onSelectComment={(c) => {
                  pendingAnchor.set(null);
                  editingComment.set(c);
                }}
              />
            </If>
          </View>
        </If>

        <ArtifactFloatingCommentCard
          pendingAnchor={pendingAnchor()}
          editingComment={editingComment()}
          containerHeight={canvasSize().height}
          onSaveComment={handleSaveComment}
          onCancelDraft={() => {
            pendingAnchor.set(null);
            editingComment.set(null);
          }}
          onDeleteComment={handleDeleteComment}
        />
      </View>
    </View>
  );
}
