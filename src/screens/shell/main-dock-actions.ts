import { batch, effect } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { sessionTitle } from "../conversation/layout";
import { dropTerminalTabAtEdge, mergeTerminalTabIntoPane, parseTerminalDragId } from "../terminal/terminal-panes";
import type { DockPanelId } from "./DockLayoutManager";
import { hasPanelRenderer, isExtraPanelKey } from "./panel-registry";
import type { SessionSplitDragPayload, SplitEdgeZone } from "./session-split-drag";
import { dismissStage, isStageDismissed, preserveHiddenStage } from "./stage-dismiss";
import {
  collectLayoutPanelKeys,
  focusPanelKey,
  hasSessionPanelKeys,
  layoutHasPanelKey,
  mergePanelKeyIntoPane,
  mergeStandardAndSessionLayout,
  stripSessionPanelKeys,
} from "./window-layout-ops";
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

/**
 * Open or focus `session:<id>` as a tab in the main DockArea (Item #568).
 * - If owned by a secondary window, raises that window instead of duplicating.
 * - If already present in main, focuses its tab immediately.
 * - Otherwise inserts it beside an existing `session:*` tab (or beside `stage` in the first group).
 */
export function openSessionTabInMain(
  registry: WorkbenchWindowRegistry,
  sessionId: string,
  title: string,
): "focused-secondary" | "focused-main" | "opened-main" {
  const key = `session:${sessionId}`;
  const owner = registry.ownerOf(key);
  if (owner && owner !== "main") {
    registry.focusOrRevealPanel(key, { meta: { sessionId, title } });
    return "focused-secondary";
  }
  const layout = registry.mainLayout();
  if (owner === "main" || layoutHasPanelKey(layout, key)) {
    registry.setMainLayout(focusPanelKey(layout, key));
    return "focused-main";
  }
  const centerKeys = collectLayoutPanelKeys(layout);
  const existingSession = centerKeys.find((k) => k.startsWith("session:"));
  const anchor = existingSession ?? (centerKeys.includes("stage") ? "stage" : centerKeys[0]);
  if (anchor && mergeSessionIntoMainPane(registry, sessionId, title, anchor)) {
    return "opened-main";
  }
  registry.movePanelToWindow(key, "main", "center", { sessionId, title });
  return "opened-main";
}

/** Route a session pick to a Dock `session:<id>` tab on desktop (when live panel renderer is registered). */
export function routeSessionSelection(opts: {
  readonly registry: WorkbenchWindowRegistry;
  readonly sessionId: string;
  readonly sessions: readonly SessionSummary[];
  readonly compact: boolean;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onSelectSessionTab?: (sessionId: string) => void;
  readonly onCloseMobileSheet?: () => void;
}): void {
  if (!opts.compact && hasPanelRenderer()) {
    const owner = opts.registry.ownerOf(`session:${opts.sessionId}`);
    if (owner && owner !== "main") {
      opts.onSelectSession(opts.sessionId);
      return;
    }
    const found = opts.sessions.find((s) => s.id === opts.sessionId);
    openSessionTabInMain(opts.registry, opts.sessionId, sessionTitle(found?.title ?? ""));
    if (opts.onSelectSessionTab) opts.onSelectSessionTab(opts.sessionId);
    else opts.onSelectSession(opts.sessionId);
    return;
  }
  opts.onSelectSession(opts.sessionId);
  if (opts.compact) opts.onCloseMobileSheet?.();
}

/** Resolve the effective route/session for the `[◨]` inspector toggle across Dock session tabs. */
export function resolveFocusedDockSession(input: {
  readonly layout: ReturnType<WorkbenchWindowRegistry["mainLayout"]>;
  readonly route: string;
  readonly sessions: readonly SessionSummary[];
  readonly activeSessionId?: string | null;
  readonly focusedSessionId?: string | null;
}): { readonly effectiveRoute: string; readonly session: SessionSummary | null } {
  const hasTab =
    hasSessionPanelKeys(input.layout) &&
    Boolean(input.focusedSessionId && collectLayoutPanelKeys(input.layout).includes(`session:${input.focusedSessionId}`));
  const targetId = input.focusedSessionId || input.activeSessionId;
  const session = targetId ? input.sessions.find((s) => s.id === targetId && !s.archived) ?? null : null;
  return { effectiveRoute: hasTab ? "conversation" : input.route, session };
}

/** Close zombie `session:<id>` tabs when archived/deleted and focus `stage` on non-conversation route changes. */
export function bindSessionTabPruning(
  registry: WorkbenchWindowRegistry,
  sessions: () => readonly SessionSummary[],
  route: () => string,
  isCompact: () => boolean,
): void {
  effect(() => {
    const list = sessions();
    if (list.length === 0) return;
    const alive = new Set(list.filter((s) => !s.archived).map((s) => s.id));
    for (const key of collectLayoutPanelKeys(registry.mainLayout())) {
      if (!key.startsWith("session:")) continue;
      const sid = key.slice("session:".length);
      if (!sid.startsWith("optimistic-") && !alive.has(sid)) registry.closePanel(key);
    }
  });
  let lastRoute: string | null = null;
  effect(() => {
    const next = route();
    if (lastRoute !== null && next !== lastRoute && next !== "conversation" && !isCompact()) {
      const layout = registry.mainLayout();
      if (collectLayoutPanelKeys(layout).includes("stage")) registry.setMainLayout(focusPanelKey(layout, "stage"));
    }
    lastRoute = next;
  });
}

/** Bidirectional sync between the standard persisted Dock layout and the registry's full layout. */
export function bindMainDockRegistrySync(
  registry: WorkbenchWindowRegistry,
  getEffectiveDockLayout: () => DockAreaLayout,
  onStandardLayoutChange: (layout: DockAreaLayout) => void,
): (nextLayout: DockAreaLayout) => void {
  let lastDockSyncKey = "";
  let lastRegSyncKey = "";
  effect(() => {
    const next = getEffectiveDockLayout();
    const key = JSON.stringify(next);
    if (key === lastDockSyncKey) return;
    lastDockSyncKey = key;
    const merged = mergeStandardAndSessionLayout(next, registry.mainLayout());
    lastRegSyncKey = JSON.stringify(merged);
    registry.setMainLayout(merged);
  });
  effect(() => {
    const regLayout = registry.mainLayout();
    const key = JSON.stringify(regLayout);
    if (key === lastRegSyncKey) return;
    lastRegSyncKey = key;
    const standardOnly = stripSessionPanelKeys(regLayout);
    if (!standardOnly) return;
    const stdKey = JSON.stringify(standardOnly);
    if (stdKey !== lastDockSyncKey) {
      lastDockSyncKey = stdKey;
      onStandardLayoutChange(standardOnly);
    }
  });
  return (nextLayout: DockAreaLayout) => {
    const modelLayout = isStageDismissed() ? preserveHiddenStage(nextLayout) : nextLayout;
    lastRegSyncKey = JSON.stringify(modelLayout);
    registry.setMainLayout(modelLayout);
    const standardOnly = stripSessionPanelKeys(modelLayout);
    if (standardOnly) {
      lastDockSyncKey = JSON.stringify(standardOnly);
      onStandardLayoutChange(standardOnly);
    }
  };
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
