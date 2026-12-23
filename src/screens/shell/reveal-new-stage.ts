import { batch, signal, untracked } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { isStageDismissed, restoreStage } from "./stage-dismiss";
import {
  collectActiveLayoutPanelKeys,
  focusPanelKey,
  insertPanelKey,
  layoutHasPanelKey,
} from "./window-layout-ops";
import {
  STAGE_PANEL_KEY,
  workbenchWindowRegistry,
  type WorkbenchWindowRegistry,
} from "./workbench-window-registry";

export interface DockNewSessionBridge {
  readonly revealStage: (sessionId: string) => void;
  readonly isStageActive: () => boolean;
}

export interface RevealNewStageOptions {
  readonly registry?: WorkbenchWindowRegistry;
  readonly focusWindow?: boolean;
  readonly requestComposerFocus?: boolean;
  readonly sessionId?: string | null;
}

export interface NewSessionComposerFocusRequest {
  readonly seq: number;
  readonly sessionId: string | null;
}

let composerFocusSeq = 0;
let consumedComposerFocusSeq = 0;
const composerFocusRequest = signal<NewSessionComposerFocusRequest | null>(null);
const optimisticDismissHandlers = new Map<string, () => void>();
const optimisticDismissVersion = signal(0);

/** Reactive signal announcing a pending foreground new-session composer auto-focus request. */
export function newSessionComposerFocusRequest(): NewSessionComposerFocusRequest | null {
  const cur = composerFocusRequest();
  return cur && cur.seq > consumedComposerFocusSeq ? cur : null;
}

/** Queue a one-shot composer auto-focus request for the newly created foreground session. */
export function requestNewSessionComposerFocus(sessionId: string | null): number {
  composerFocusSeq += 1;
  composerFocusRequest.set({ seq: composerFocusSeq, sessionId });
  return composerFocusSeq;
}

/**
 * When an optimistic session resolves to its real `sessionId` before the composer finishes mounting,
 * remap the pending focus request so auto-focus still lands on the same session without re-triggering.
 */
export function remapNewSessionComposerFocus(fromSessionId: string, toSessionId: string): void {
  const cur = untracked(composerFocusRequest);
  if (!cur || cur.seq <= consumedComposerFocusSeq || cur.sessionId !== fromSessionId) return;
  composerFocusRequest.set({ seq: cur.seq, sessionId: toSessionId });
}

/**
 * Consume the pending composer auto-focus request iff it targets `sessionId` (or is untargeted).
 * Uses a non-signal sequence watermark so calling inside an `effect` triggers zero reactive re-runs.
 */
export function consumeNewSessionComposerFocus(sessionId: string | null | undefined): boolean {
  const cur = untracked(composerFocusRequest);
  if (!cur || cur.seq <= consumedComposerFocusSeq) return false;
  if (cur.sessionId !== null && cur.sessionId !== sessionId) return false;
  consumedComposerFocusSeq = cur.seq;
  return true;
}

/** Cancel a pending composer auto-focus request (e.g. user navigated away or dismissed before mount). */
export function clearNewSessionComposerFocus(sessionId?: string | null): void {
  const cur = untracked(composerFocusRequest);
  if (!cur || cur.seq <= consumedComposerFocusSeq) return;
  if (sessionId !== undefined && cur.sessionId !== sessionId) return;
  consumedComposerFocusSeq = cur.seq;
}

/** Register an inline dismiss handler for a pending optimistic session (used by the failure banner). */
export function registerOptimisticDismiss(pendingCreateId: string, handler: () => void): void {
  optimisticDismissHandlers.set(pendingCreateId, handler);
  optimisticDismissVersion.update((v) => v + 1);
}

/** Remove a pending optimistic session's inline dismiss handler after resolution or dismissal. */
export function unregisterOptimisticDismiss(pendingCreateId: string): void {
  if (!optimisticDismissHandlers.delete(pendingCreateId)) return;
  optimisticDismissVersion.update((v) => v + 1);
}

/** Reactive check for whether an inline dismiss action is available for `pendingCreateId`. */
export function hasOptimisticDismiss(pendingCreateId: string | null | undefined): boolean {
  void optimisticDismissVersion();
  return Boolean(pendingCreateId && optimisticDismissHandlers.has(pendingCreateId));
}

/** Invoke the registered inline dismiss handler for `pendingCreateId`, if present. */
export function triggerOptimisticDismiss(pendingCreateId: string): boolean {
  const handler = optimisticDismissHandlers.get(pendingCreateId);
  if (!handler) return false;
  handler();
  return true;
}

/**
 * Guarantee `stage` exists in `layout` and is the active tab of its group, without closing sibling
 * split panes (e.g. Swarm board or Literature side split). When `stage` was removed from the layout,
 * re-insert it into the main window's center tab group and activate it.
 */
export function ensureStageInMainLayout(layout: DockAreaLayout): DockAreaLayout {
  if (layoutHasPanelKey(layout, STAGE_PANEL_KEY)) {
    return focusPanelKey(layout, STAGE_PANEL_KEY);
  }
  return focusPanelKey(insertPanelKey(layout, STAGE_PANEL_KEY, "center"), STAGE_PANEL_KEY);
}

/** True when `stage` is currently visible (not dismissed) and active in the main Dock layout. */
export function isStageActiveInRegistry(registry: WorkbenchWindowRegistry = workbenchWindowRegistry): boolean {
  if (isStageDismissed()) return false;
  return collectActiveLayoutPanelKeys(registry.mainLayout()).includes(STAGE_PANEL_KEY);
}

/**
 * Unified foreground new-research stage reveal hook (Item #571-E):
 * - Restores `stage` if previously dismissed/closed;
 * - Re-inserts `stage` into the main window center group if absent, keeping sibling splits intact;
 * - Calls `focusPanelKey("stage")` synchronously so Frame 0 immediately shows the optimistic page;
 * - Queues composer auto-focus for the newly created session on mount.
 */
export function revealStageForNewSession(options?: RevealNewStageOptions): DockAreaLayout {
  const reg = options?.registry ?? workbenchWindowRegistry;
  let nextLayout = reg.mainLayout();
  batch(() => {
    restoreStage();
    const cur = reg.mainLayout();
    nextLayout = ensureStageInMainLayout(cur);
    if (nextLayout !== cur) {
      reg.setMainLayout(nextLayout);
    }
    if (options?.requestComposerFocus !== false) {
      requestNewSessionComposerFocus(options?.sessionId ?? null);
    }
  });
  if (options?.focusWindow !== false) {
    reg.windowRef("main")?.focus();
  }
  return nextLayout;
}
