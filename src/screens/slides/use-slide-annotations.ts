import { effect, signal, untracked, type MouseEvent, type PressEvent } from "nsh";
import { stageCommentRefsInMap } from "../../app/artifact-comments-staging";
import { toArtifactCommentRef } from "../../app/artifact-comments-store";
import {
  classifyPinOrRegionGesture,
  computeDragBoxStageRect,
  type Point2D,
  type Rect2D,
  type Size2D,
} from "../../app/artifact-image-viewport";
import type { ArtifactComment, ArtifactCommentAnchor, DroneClient } from "../../client";
import type { SlideDeckSnapshot } from "../../client/protocol.generated";
import type { PickedWebElement } from "../literature/webview-element-picker";

interface LockedCommentTarget {
  readonly slideIndex: number;
  readonly relativePath: string;
}

export interface UseSlideAnnotationsOptions {
  readonly client: () => DroneClient;
  readonly snapshot: () => SlideDeckSnapshot;
  readonly currentIndex: () => number;
  readonly activeRelPath: () => string;
  readonly activeCanvasSize: () => Size2D;
  readonly naturalDims: () => Size2D;
  readonly annotateMode: () => boolean;
}

let localCommentSeq = 0;

/**
 * Encapsulates C-key annotation state, persisted comment hydration, SVG region-drag
 * gestures, and locked slide-target cleanup for `SlideCanvasStage`.
 */
export function createSlideAnnotations(options: UseSlideAnnotationsOptions) {
  const svgAnnotateSubmode = signal<"element" | "region">("element");
  const comments = signal<readonly ArtifactComment[]>([]);
  const pendingAnchor = signal<ArtifactCommentAnchor | null>(null);
  const editingComment = signal<ArtifactComment | null>(null);
  const lockedTarget = signal<LockedCommentTarget | null>(null);
  const dragStart = signal<Point2D | null>(null);
  const draftDragRect = signal<Rect2D | null>(null);

  let commentsReqSeq = 0;
  let lastContextKey = "";

  const closeCommentCard = () => {
    pendingAnchor.set(null);
    editingComment.set(null);
    lockedTarget.set(null);
  };

  const openNewComment = (anchor: ArtifactCommentAnchor) => {
    const slideIndex = options.currentIndex();
    const relativePath = options.activeRelPath();
    lockedTarget.set({ slideIndex, relativePath });
    pendingAnchor.set({ ...anchor, page: slideIndex });
    editingComment.set(null);
  };

  const openEditComment = (comment: ArtifactComment) => {
    lockedTarget.set({ slideIndex: comment.anchor.page ?? options.currentIndex(), relativePath: comment.relativePath });
    pendingAnchor.set(null);
    editingComment.set(comment);
  };

  // Reset open comment draft on slide/deck/mode change and hydrate persisted comments.
  effect(() => {
    const snap = options.snapshot();
    const deckDir = snap.deck.deckDir;
    const deckId = snap.deck.id;
    const slideIdx = options.currentIndex();
    const relPath = options.activeRelPath();
    const contextKey = `${deckId}\0${slideIdx}\0${relPath}`;
    const contextChanged = contextKey !== lastContextKey;
    lastContextKey = contextKey;
    const seq = ++commentsReqSeq;
    if (contextChanged) {
      queueMicrotask(() => {
        if (seq !== commentsReqSeq) return;
        closeCommentCard();
      });
    }
    const listFn = options.client().comments?.list;
    if (!listFn || !deckId || !relPath) return;
    void untracked(() => listFn({ projectCwd: deckDir, relativePath: relPath })).then((rows) => {
      if (seq !== commentsReqSeq) return;
      comments.set(Array.isArray(rows) ? rows : []);
    }).catch(() => undefined);
  });

  // Close open comment card if the locked slide disappears during a hot-refresh.
  effect(() => {
    const slides = options.snapshot().slides;
    const locked = untracked(() => lockedTarget());
    if (!locked) return;
    const stillExists = slides.some((s) => s.index === locked.slideIndex);
    if (!stillExists) queueMicrotask(closeCommentCard);
  });

  const handleElementPicked = (el: PickedWebElement) => {
    openNewComment({
      kind: "web_element",
      selector: el.selector,
      tagName: el.tagName,
      elementText: el.elementText,
      x: el.x,
      y: el.y,
      width: el.width,
      height: el.height,
    });
  };

  const handleRegionPointerDown = (ev: PressEvent) => {
    if (!options.annotateMode() || svgAnnotateSubmode() !== "region") return;
    dragStart.set({ x: ev.position.x, y: ev.position.y });
    draftDragRect.set(null);
  };

  const handleRegionPointerMove = (ev: MouseEvent) => {
    const start = dragStart();
    if (!start) return;
    draftDragRect.set(
      computeDragBoxStageRect(start, { x: ev.position.x, y: ev.position.y }, options.activeCanvasSize(), options.naturalDims()),
    );
  };

  const handleRegionPointerUp = (ev: MouseEvent) => {
    const start = dragStart();
    dragStart.set(null);
    draftDragRect.set(null);
    if (!start) return;
    const anchor = classifyPinOrRegionGesture(
      start,
      { x: ev.position.x, y: ev.position.y },
      options.activeCanvasSize(),
      options.naturalDims(),
    );
    if (anchor) openNewComment(anchor);
  };

  const handleSaveComment = async (input: { readonly id?: string; readonly anchor: ArtifactCommentAnchor; readonly body: string }) => {
    const deck = options.snapshot().deck;
    const target = lockedTarget() ?? { slideIndex: options.currentIndex(), relativePath: options.activeRelPath() };
    const anchorWithPage: ArtifactCommentAnchor = { ...input.anchor, page: input.anchor.page ?? target.slideIndex };
    let saved: ArtifactComment;
    const client = options.client();
    if (client.comments?.save) {
      saved = await client.comments.save({
        id: input.id,
        projectCwd: deck.deckDir,
        relativePath: target.relativePath,
        anchor: anchorWithPage,
        body: input.body,
        sessionId: deck.sessionId,
      });
    } else {
      const prev = input.id ? comments().find((c) => c.id === input.id) : undefined;
      saved = {
        id: input.id ?? `slide-c-${++localCommentSeq}`,
        projectCwd: deck.deckDir,
        relativePath: target.relativePath,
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
    closeCommentCard();
  };

  const handleDeleteComment = async (id: string) => {
    const target = comments().find((c) => c.id === id);
    await options.client().comments?.delete?.({
      id,
      projectCwd: options.snapshot().deck.deckDir,
      relativePath: target?.relativePath ?? options.activeRelPath(),
    }).catch(() => undefined);
    comments.set(comments().filter((c) => c.id !== id));
    if (editingComment()?.id === id) closeCommentCard();
  };

  const pageComments = () =>
    comments().filter((c) => (c.anchor.page ?? options.currentIndex()) === options.currentIndex());

  return {
    svgAnnotateSubmode,
    pendingAnchor,
    editingComment,
    draftDragRect,
    pageComments,
    closeCommentCard,
    openNewComment,
    openEditComment,
    handleElementPicked,
    handleRegionPointerDown,
    handleRegionPointerMove,
    handleRegionPointerUp,
    handleSaveComment,
    handleDeleteComment,
  };
}
