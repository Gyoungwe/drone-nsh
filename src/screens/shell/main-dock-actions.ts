import { batch } from "nsh";
import { sessionTitle } from "../conversation/layout";
import { dropTerminalTabAtEdge, mergeTerminalTabIntoPane, parseTerminalDragId } from "../terminal/terminal-panes";
import type { DockPanelId } from "./DockLayoutManager";
import { isExtraPanelKey } from "./panel-registry";
import type { SessionSplitDragPayload, SplitEdgeZone } from "./session-split-drag";
import { dismissStage } from "./stage-dismiss";
import { mergePanelKeyIntoPane } from "./window-layout-ops";
import type { WorkbenchWindowRegistry } from "./workbench-window-registry";
import { createMainDockOutsideDropHandler } from "./WorkbenchDockChrome";

/** The session a newly displayed pane tab shows: `session:<id>` → id, `stage` → the active session. */
export function sessionIdForActivatedPanel(panel: string, activeSessionId: string | null | undefined): string | null {
  if (panel.startsWith("session:")) return panel.slice("session:".length) || null;
  if (panel === "stage") return activeSessionId ?? null;
  return null;
}

/**
 * Merge a session (dragged from the top bar, a sidebar row or another pane) into the pane holding
 * `anchor` as a displayed tab. A session living in a secondary window is pulled into main first.
 */
export function mergeSessionIntoMainPane(registry: WorkbenchWindowRegistry, sessionId: string, title: string, anchor: string): boolean {
  const key = `session:${sessionId}`;
  let ok = false;
  batch(() => {
    const owner = registry.ownerOf(key);
    if (owner && owner !== "main") registry.movePanelToWindow(key, "main", "center", { sessionId, title });
    const next = mergePanelKeyIntoPane(registry.mainLayout(), anchor, key);
    if (next) {
      registry.setMainLayout(next);
      ok = true;
    }
  });
  return ok;
}

export interface MainDockActionsOptions {
  readonly registry: WorkbenchWindowRegistry;
  readonly isLocked: () => boolean;
  readonly sessions: () => readonly { readonly id: string; readonly title: string }[];
  readonly activeSessionId: () => string | null | undefined;
  readonly closeDockPanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: DockPanelId, screenPoint: { x: number; y: number } | null) => void;
  /** Focus a session shown in a pane: the inspector and project folder follow it. */
  readonly onFocusSession?: (sessionId: string) => void;
}

/** Main-window DockArea actions (titles, tear-out, close, registry panels, session split/merge, focus). */
export function createMainDockActions(opts: MainDockActionsOptions) {
  const { registry } = opts;
  const resolveTitle = (panelKey: string): string | undefined => {
    if (!panelKey.startsWith("session:")) return undefined;
    const sid = panelKey.slice("session:".length);
    const matched = opts.sessions().find((s) => s.id === sid);
    return matched ? sessionTitle(matched.title) : registry.metaFor(panelKey)?.title;
  };
  return {
    resolveTitle,
    dropOutside: createMainDockOutsideDropHandler({ isLocked: opts.isLocked, registry }),
    tearOut: (panelKey: string) => {
      if (panelKey === "stage" || opts.isLocked()) return;
      if (isExtraPanelKey(panelKey)) {
        const sessionId = panelKey.startsWith("session:") ? panelKey.slice("session:".length) : undefined;
        registry.openPanelInSecondaryWindow(panelKey, { title: resolveTitle(panelKey), sessionId });
        return;
      }
      if (opts.onTearOutPanel) opts.onTearOutPanel(panelKey as DockPanelId, null);
      else registry.openPanelInSecondaryWindow(panelKey);
    },
    close: (panelKey: string) => {
      // 首页 closes (hides) only while another center tab remains; its pane folds away.
      if (panelKey === "stage") return void (!opts.isLocked() && dismissStage(registry.mainLayout()));
      registry.closePanel(panelKey);
      if (!isExtraPanelKey(panelKey)) opts.closeDockPanel(panelKey as DockPanelId);
    },
    /** Open a first-class registry panel (`swarm`, `settings`…) as a live split, or focus it where it lives. */
    openRegistryPanel: (panelKey: string) => {
      if (!opts.isLocked()) registry.focusOrRevealPanel(panelKey, { openInMain: (key) => registry.movePanelToWindow(key, "main", "right") });
    },
    dropSessionSplit: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => {
      if (opts.isLocked()) return;
      if (parseTerminalDragId(payload.sessionId)) return void dropTerminalTabAtEdge(payload.sessionId, edge, { registry });
      registry.movePanelToWindow(`session:${payload.sessionId}`, "main", edge, { sessionId: payload.sessionId, title: payload.title });
    },
    mergeSession: (payload: SessionSplitDragPayload, anchor: string) => {
      if (opts.isLocked()) return;
      if (parseTerminalDragId(payload.sessionId)) return void mergeTerminalTabIntoPane(payload.sessionId, anchor, { registry });
      if (mergeSessionIntoMainPane(registry, payload.sessionId, payload.title, anchor)) opts.onFocusSession?.(payload.sessionId);
    },
    panelActivated: (panel: string) => {
      const sid = sessionIdForActivatedPanel(panel, opts.activeSessionId());
      if (sid) opts.onFocusSession?.(sid);
    },
  };
}
