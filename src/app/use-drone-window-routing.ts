import { effect, signal, untracked } from "nsh";
import { Application, isAvailable, Window, type WindowRef } from "nsh/desktop";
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
  readonly application?: Pick<typeof Application, "quit" | "cancelQuitRequest" | "on">;
  readonly mainWindow?: Pick<WindowRef, "focus" | "close" | "state" | "on"> & {
    readonly show?: () => void;
    readonly set?: (attrs: { closeOnPress?: boolean }) => void;
  } | null;
  readonly openSessionInMain: (sessionId: string) => void;
  readonly openNoteInMain: (relPath: string) => void;
  readonly onFocusNoteInMainDock?: (relPath: string) => void;
  readonly openPaperInMain: (paperId?: string) => void;
  readonly openTerminalInMain: () => void;
  readonly onSelectInspectorLinkFallback: (target: InspectorLinkTarget) => void;
  readonly onRefreshLiterature: () => void;
  readonly onRefreshKnowledge: () => void;
}

export interface DroneWindowRoutingHandle {
  readonly pendingQuitDirtyPanels: () => readonly string[];
  readonly pendingQuitDirtyLabels: () => readonly string[];
  readonly isOwnedBySecondary: (panelKey: string) => boolean;
  readonly requestMainCloseOrQuit: (trigger?: "close" | "quit") => void;
  readonly revealPaper: (paperId?: string) => FocusRevealResult;
  readonly revealNote: (relPath?: string) => FocusRevealResult;
  readonly revealSession: (sessionId: string) => FocusRevealResult;
  readonly revealTerminal: () => FocusRevealResult;
  readonly revealInspectorLink: (target: InspectorLinkTarget) => void;
  readonly handleQuitSaveAndClose: () => Promise<void>;
  readonly handleQuitDiscardAndClose: () => void;
  readonly handleQuitCancel: () => void;
}

/**
 * Application-level multi-window bridge for `DroneApp`:
 * - Binds the main `<Window id="main">` bounds, focus Z-order, `closePress`, and `Application.on("quitRequest")`
 *   pre-quit global dirty check (Cmd+Q, Quit menu, Tray quit, and main window close).
 * - Routes notifications, `drone://` deep links, `Cmd+K`, and `@文献`/`@笔记` link clicks via
 *   `focusOrRevealPanel` so panels already open in a secondary window raise that window instead of duplicating.
 * - Triggers lightweight state sync on `onFocusRefresh` (Orca `#69397`) and cleans up PTYs on quit.
 */
export function useDroneWindowRouting(deps: DroneWindowRoutingDeps): DroneWindowRoutingHandle {
  const reg = deps.registry ?? workbenchWindowRegistry;
  const appApi = deps.application ?? Application;
  const pendingQuitDirty = signal<readonly string[]>([]);
  let pendingQuitTrigger: "close" | "quit" = "close";

  const resolveMainWin = () => {
    if (deps.mainWindow !== undefined) return deps.mainWindow;
    if (!isAvailable) return null;
    try { return Window.get("main"); } catch { return null; }
  };

  const performCleanQuit = (trigger: "close" | "quit") => {
    pendingQuitDirty.set([]);
    terminalControllerRegistry.disposeAll();
    for (const win of reg.secondaryWindows()) {
      reg.closeSecondaryWindow(win.id, { force: true });
    }
    try {
      if (trigger === "quit") {
        appApi.quit();
        return;
      }
      const mainWin = resolveMainWin();
      if (mainWin) mainWin.close();
      else appApi.quit();
    } catch { /* ignore in headless/test */ }
  };

  const requestMainCloseOrQuit = (trigger: "close" | "quit" = "close") => {
    const dirty = [...reg.dirtyPanels()];
    if (dirty.length > 0) {
      pendingQuitTrigger = trigger;
      pendingQuitDirty.set(dirty);
      try {
        const mainWin = resolveMainWin();
        mainWin?.show?.();
        mainWin?.focus?.();
      } catch { /* ignore */ }
      return;
    }
    performCleanQuit(trigger);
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

      const mainWin = resolveMainWin();
      if (mainWin) {
        try {
          mainWin.set?.({ closeOnPress: false });
          reg.registerWindowRef("main", mainWin);
          const initialState = mainWin.state();
          if (initialState?.bounds) reg.updateWindowBounds("main", initialState.bounds);
          cleanups.push(mainWin.on("boundsChange", (e) => reg.updateWindowBounds("main", e.bounds)));
          cleanups.push(mainWin.on("focusChange", (e) => reg.markWindowFocused("main", e.focused)));
          cleanups.push(mainWin.on("closePress", () => requestMainCloseOrQuit("close")));
          cleanups.push(() => reg.registerWindowRef("main", null));
        } catch { /* ignore when desktop window unavailable */ }
      }

      if (deps.application !== undefined || isAvailable) {
        try {
          cleanups.push(appApi.on("quitRequest", () => requestMainCloseOrQuit("quit")));
        } catch { /* ignore when desktop application unavailable */ }
      }
    });

    return () => {
      for (const fn of cleanups) {
        try { fn(); } catch { /* ignore */ }
      }
    };
  });

  const isOwnedBySecondary = (panelKey: string): boolean => {
    const owner = reg.ownerOf(panelKey);
    return owner !== null && owner !== "main";
  };

  const revealPaper = (paperId?: string): FocusRevealResult =>
    reg.focusOrRevealPanel("literature", {
      meta: paperId ? { paperId } : undefined,
      openInMain: () => deps.openPaperInMain(paperId),
    });

  const revealNote = (relPath?: string): FocusRevealResult => {
    const cleaned = relPath?.trim() || "";
    const result = reg.focusOrRevealPanel("knowledge", {
      meta: cleaned ? { notePath: cleaned, title: cleaned } : undefined,
      openInMain: () => deps.openNoteInMain(cleaned),
    });
    if (result === "focused-main" && cleaned) {
      if (deps.onFocusNoteInMainDock) deps.onFocusNoteInMainDock(cleaned);
      else deps.openNoteInMain(cleaned);
    }
    return result;
  };

  const revealSession = (sessionId: string): FocusRevealResult => {
    const key = `session:${sessionId}`;
    if (isOwnedBySecondary(key)) {
      return reg.focusOrRevealPanel(key, { meta: { sessionId } });
    }
    deps.openSessionInMain(sessionId);
    reg.windowRef("main")?.focus();
    return "opened-main";
  };

  const revealTerminal = (): FocusRevealResult =>
    reg.focusOrRevealPanel("terminal", {
      openInMain: () => deps.openTerminalInMain(),
    });

  const revealInspectorLink = (target: InspectorLinkTarget) => {
    if (target.kind === "paper" && isOwnedBySecondary("literature")) {
      revealPaper(target.id);
      return;
    }
    if (target.kind === "note" && isOwnedBySecondary("knowledge")) {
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
    performCleanQuit(pendingQuitTrigger);
  };

  const handleQuitDiscardAndClose = () => {
    for (const key of pendingQuitDirty()) reg.setPanelDirty(key, false);
    performCleanQuit(pendingQuitTrigger);
  };

  const handleQuitCancel = () => {
    pendingQuitDirty.set([]);
    if (pendingQuitTrigger === "quit") {
      try { appApi.cancelQuitRequest?.(); } catch { /* ignore */ }
    }
  };

  return {
    pendingQuitDirtyPanels: () => pendingQuitDirty(),
    pendingQuitDirtyLabels,
    isOwnedBySecondary,
    requestMainCloseOrQuit,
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
