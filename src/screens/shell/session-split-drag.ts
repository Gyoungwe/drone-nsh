import { signal, type PanEvent, type ViewProps } from "nsh";

export type SplitEdgeZone = "left" | "right" | "bottom";

export interface SessionSplitDragPayload {
  readonly sessionId: string;
  readonly title: string;
}

export const SESSION_DRAG_PREFIX = "drone-session-drag:v1:";

/** Reactive signal holding the currently dragged session capsule/row (single-window split). */
export const activeSessionSplitDrag = signal<SessionSplitDragPayload | null>(null);

/** Reactive signal holding the currently hovered split edge zone (if any). */
export const activeSessionSplitEdge = signal<SplitEdgeZone | null>(null);

/** Anchor panel of the pane whose merge zone the dragged session hovers (merge as a tab there). */
export const activeSessionMergeTarget = signal<string | null>(null);

let activeMergeHandler: ((payload: SessionSplitDragPayload, anchorPanel: string) => void) | null = null;

export function registerSessionMergeDropHandler(
  handler: (payload: SessionSplitDragPayload, anchorPanel: string) => void,
): () => void {
  activeMergeHandler = handler;
  return () => { if (activeMergeHandler === handler) activeMergeHandler = null; };
}

/** Hover a pane's merge zone (clears any split edge: the two previews never show together). */
export function setHoveredSessionMergeTarget(anchor: string | null): void {
  if (anchor !== null && activeSessionSplitEdge() !== null) activeSessionSplitEdge.set(null);
  if (activeSessionMergeTarget() !== anchor) activeSessionMergeTarget.set(anchor);
}

/** Complete an active session drag onto a pane's merge zone; `null` when no session drag was active. */
export function consumeSessionMergeDrop(
  anchor: string,
  onMerge: (payload: SessionSplitDragPayload, anchorPanel: string) => void,
): SessionSplitDragPayload | null {
  const payload = activeSessionSplitDrag();
  if (!payload) return null;
  endSessionSplitDrag();
  onMerge(payload, anchor);
  return payload;
}

let pendingEndTimer: ReturnType<typeof setTimeout> | null = null;
let activeDropHandler: ((payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void) | null = null;
let sessionDragSuppressed = false;

/** Temporarily block session/tab split drag initiation (e.g. while pressing a tab's `×` close button). */
export function suppressSessionDrag(active: boolean): void {
  sessionDragSuppressed = active;
  if (active && activeSessionSplitDrag() !== null) {
    endSessionSplitDrag();
  }
}

export function isSessionDragSuppressed(): boolean {
  return sessionDragSuppressed;
}

export function registerSessionSplitDropHandler(
  handler: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void,
): () => void {
  activeDropHandler = handler;
  return () => { if (activeDropHandler === handler) activeDropHandler = null; };
}

function cancelPendingEnd(): void {
  if (pendingEndTimer !== null) {
    clearTimeout(pendingEndTimer);
    pendingEndTimer = null;
  }
}

export function encodeSessionDragValue(payload: SessionSplitDragPayload): string {
  return `${SESSION_DRAG_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeSessionDragValue(raw: string | null | undefined): SessionSplitDragPayload | null {
  if (typeof raw !== "string" || !raw.startsWith(SESSION_DRAG_PREFIX)) return null;
  try {
    const parsed = JSON.parse(raw.slice(SESSION_DRAG_PREFIX.length)) as Partial<SessionSplitDragPayload>;
    if (typeof parsed.sessionId === "string" && parsed.sessionId.trim().length > 0) {
      return {
        sessionId: parsed.sessionId.trim(),
        title: typeof parsed.title === "string" ? parsed.title : parsed.sessionId.trim(),
      };
    }
  } catch {
    // Ignore malformed payload.
  }
  return null;
}

export function startSessionSplitDrag(payload: SessionSplitDragPayload): void {
  const id = payload.sessionId.trim();
  if (!id) return;
  cancelPendingEnd();
  activeSessionSplitDrag.set({ sessionId: id, title: payload.title || id });
  activeSessionSplitEdge.set(null);
}

export function setHoveredSessionSplitEdge(edge: SplitEdgeZone | null): void {
  if (edge !== null && activeSessionMergeTarget() !== null) activeSessionMergeTarget.set(null);
  if (activeSessionSplitEdge() !== edge) {
    activeSessionSplitEdge.set(edge);
  }
}

export function endSessionSplitDrag(): void {
  cancelPendingEnd();
  if (activeSessionSplitDrag() !== null) activeSessionSplitDrag.set(null);
  if (activeSessionSplitEdge() !== null) activeSessionSplitEdge.set(null);
  if (activeSessionMergeTarget() !== null) activeSessionMergeTarget.set(null);
}

/**
 * Complete an active single-window session drag onto a workbench edge hotzone.
 * Returns the delivered payload or `null` if no session drag was active.
 */
export function consumeSessionSplitDrop(
  edge: SplitEdgeZone,
  onSplitSession: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void,
): SessionSplitDragPayload | null {
  const payload = activeSessionSplitDrag();
  if (!payload) return null;
  endSessionSplitDrag();
  onSplitSession(payload, edge);
  return payload;
}

/**
 * NSH 0.9 `<View>` pan-gesture props for draggable session capsules (`ActiveSessionTabs`)
 * and sidebar session rows (`SidebarPane`). Works within the single window and cancels cleanly on Esc.
 */
export function sessionDragSourceProps(
  resolvePayload: () => SessionSplitDragPayload,
): Pick<ViewProps, "onPanStart" | "onPanEnd"> {
  return {
    onPanStart: () => {
      if (sessionDragSuppressed) return;
      startSessionSplitDrag(resolvePayload());
    },
    onPanEnd: (e: PanEvent) => {
      const current = resolvePayload();
      if (e.cancelled) {
        endSessionSplitDrag();
        return;
      }
      cancelPendingEnd();
      pendingEndTimer = setTimeout(() => {
        pendingEndTimer = null;
        if (activeSessionSplitDrag()?.sessionId !== current.sessionId) return;
        const hoveredEdge = activeSessionSplitEdge();
        const mergeAnchor = activeSessionMergeTarget();
        if (mergeAnchor && activeMergeHandler) {
          consumeSessionMergeDrop(mergeAnchor, activeMergeHandler);
        } else if (hoveredEdge && activeDropHandler) {
          consumeSessionSplitDrop(hoveredEdge, activeDropHandler);
        } else {
          endSessionSplitDrag();
        }
      }, 32);
    },
  };
}
