import { effect, signal, untracked } from "nsh";
import { Application, isAvailable, Window } from "nsh/desktop";
import {
  defaultPanelTitle,
  workbenchWindowRegistry,
  type FocusRevealResult,
  type WorkbenchWindowRegistry,
} from "../screens/shell/workbench-window-registry";
import { terminalControllerRegistry } from "../screens/terminal/terminal-controller-registry";
import type { InspectorLinkTarget } from "../screens/shell/InspectorLinksTab";
import { saveDirtyPanels } from "./UnsavedCloseDialog";

export interface DroneWindowRoutingDeps {
  readonly registry?: WorkbenchWindowRegistry;
  readonly openSessionInMain: (sessionId: string) => void;
  readonly openNoteInMain: (relPath: string) => void;
  readonly openPaperInMain: (paperId?: string) => void;
  readonly openTerminalInMain: () => void;
  readonly onSelectInspectorLinkFallback: (target: InspectorLinkTarget) => void;
  readonly onRefreshLiterature: () => void;
  readonly onRefreshKnowledge: () => void;
}

export interface DroneWindowRoutingHandle {
  readonly pendingQuitDirtyPanels: () => readonly string[];
  readonly pendingQuitDirtyLabels: () => readonly string[];
  readonly revealPaper: (paperId?: string) => FocusRevealResult;
  readonly revealNote: (relPath: string) => FocusRevealResult;
  readonly revealSession: (sessionId: string) => FocusRevealResult;
  readonly revealTerminal: () => FocusRevealResult;
  readonly revealInspectorLink: (target: InspectorLinkTarget) => void;
  readonly handleQuitSaveAndClose: () => Promise<void>;
  readonly handleQuitDiscardAndClose: () => void;
  readonly handleQuitCancel: () => void;
}

/**
 * Application-level multi-window bridge for `DroneApp`:
 * - Binds the main `<Window id="main">` bounds, focus Z-order, and pre-quit global dirty check.
 * - Routes notifications, `drone://` deep links, `Cmd+K`, and `@文献`/`@笔记` link clicks via
 *   `focusOrRevealPanel` so panels already open in a secondary window raise that window instead of duplicating.
 * - Triggers lightweight state sync on `onFocusRefresh` (Orca `#69397`) and cleans up PTYs on quit.
 */
export function useDroneWindowRouting(deps: DroneWindowRoutingDeps): DroneWindowRoutingHandle {
  const reg = deps.registry ?? workbenchWindowRegistry;
  const pendingQuitDirty = signal<readonly string[]>([]);

  const performCleanQuit = () => {
    pendingQuitDirty.set([]);
    terminalControllerRegistry.disposeAll();
    for (const win of reg.secondaryWindows()) {
      reg.closeSecondaryWindow(win.id, { force: true });
    }
    try {
      const mainWin = Window.get("main");
      if (mainWin) mainWin.close();
      else Application.quit();
    } catch { /* ignore in headless/test */ }
  };

  const requestMainCloseOrQuit = () => {
    const dirty = [...reg.dirtyPanels()];
    if (dirty.length > 0) {
      pendingQuitDirty.set(dirty);
      return;
    }
    performCleanQuit();
  };

  effect(() => {
    const cleanups: Array<() => void> = [];
    untracked(() => {
      cleanups.push(
        reg.onFocusRefresh((ev) => {
          if (ev.panels.includes("literature")) deps.onRefreshLiterature();
          if (ev.panels.includes("knowledge")) deps.onRefreshKnowledge();
        }),
      );

      if (isAvailable) {
        try {
          const mainWin = Window.get("main");
          if (mainWin) {
            reg.registerWindowRef("main", mainWin);
            const initialState = mainWin.state();
            if (initialState?.bounds) reg.updateWindowBounds("main", initialState.bounds);
            cleanups.push(mainWin.on("boundsChange", (e) => reg.updateWindowBounds("main", e.bounds)));
            cleanups.push(mainWin.on("focusChange", (e) => reg.markWindowFocused("main", e.focused)));
            cleanups.push(mainWin.on("closePress", () => requestMainCloseOrQuit()));
            cleanups.push(() => reg.registerWindowRef("main", null));
          }
        } catch { /* ignore when desktop window unavailable */ }
      }
    });

    return () => {
      for (const fn of cleanups) {
        try { fn(); } catch { /* ignore */ }
      }
    };
  });

  const revealPaper = (paperId?: string): FocusRevealResult =>
    reg.focusOrRevealPanel("literature", {
      meta: paperId ? { paperId } : undefined,
      openInMain: () => deps.openPaperInMain(paperId),
    });

  const revealNote = (relPath: string): FocusRevealResult =>
    reg.focusOrRevealPanel("knowledge", {
      meta: { notePath: relPath, title: relPath },
      openInMain: () => deps.openNoteInMain(relPath),
    });

  const revealSession = (sessionId: string): FocusRevealResult =>
    reg.focusOrRevealPanel(`session:${sessionId}`, {
      meta: { sessionId },
      openInMain: () => deps.openSessionInMain(sessionId),
    });

  const revealTerminal = (): FocusRevealResult =>
    reg.focusOrRevealPanel("terminal", {
      openInMain: () => deps.openTerminalInMain(),
    });

  const revealInspectorLink = (target: InspectorLinkTarget) => {
    if (target.kind === "paper" && reg.ownerOf("literature") && reg.ownerOf("literature") !== "main") {
      revealPaper();
      return;
    }
    if (target.kind === "note" && reg.ownerOf("knowledge") && reg.ownerOf("knowledge") !== "main") {
      revealNote(target.path);
      return;
    }
    deps.onSelectInspectorLinkFallback(target);
  };

  const pendingQuitDirtyLabels = () =>
    pendingQuitDirty().map((key) => {
      const meta = reg.metaFor(key);
      return meta?.title || meta?.notePath || defaultPanelTitle(key);
    });

  const handleQuitSaveAndClose = async () => {
    const keys = pendingQuitDirty();
    if (keys.length === 0) return;
    const ok = await saveDirtyPanels(keys);
    if (!ok) return;
    for (const key of keys) reg.setPanelDirty(key, false);
    performCleanQuit();
  };

  const handleQuitDiscardAndClose = () => {
    for (const key of pendingQuitDirty()) reg.setPanelDirty(key, false);
    performCleanQuit();
  };

  const handleQuitCancel = () => {
    pendingQuitDirty.set([]);
  };

  return {
    pendingQuitDirtyPanels: () => pendingQuitDirty(),
    pendingQuitDirtyLabels,
    revealPaper,
    revealNote,
    revealSession,
    revealTerminal,
    revealInspectorLink,
    handleQuitSaveAndClose,
    handleQuitDiscardAndClose,
    handleQuitCancel,
  };
}
