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

let pendingEndTimer: ReturnType<typeof setTimeout> | null = null;
let activeDropHandler: ((payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void) | null = null;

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
  if (activeSessionSplitEdge() !== edge) {
    activeSessionSplitEdge.set(edge);
  }
}

export function endSessionSplitDrag(): void {
  cancelPendingEnd();
  if (activeSessionSplitDrag() !== null) activeSessionSplitDrag.set(null);
  if (activeSessionSplitEdge() !== null) activeSessionSplitEdge.set(null);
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
        if (hoveredEdge && activeDropHandler) {
          consumeSessionSplitDrop(hoveredEdge, activeDropHandler);
        } else {
          endSessionSplitDrag();
        }
      }, 32);
    },
  };
}
