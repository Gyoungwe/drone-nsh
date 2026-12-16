import { expect, test } from "nsh/test";
import type { DroneClient } from "../client";
import { collectLayoutPanelKeys } from "../screens/shell/window-layout-ops";
import {
  createWorkbenchWindowRegistry,
  type WindowHandle,
} from "../screens/shell/workbench-window-registry";
import {
  closeAllTearOffWindows,
  closeTearOffWindow,
  openTearOffWindow,
  TearOffWindowsHost,
  tearOffWindows,
} from "./TearOffWindowsHost";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import {
  clearPanelSaveHandlersForTests,
  registerPanelSaveHandler,
  saveDirtyPanels,
  UnsavedCloseDialog,
} from "./UnsavedCloseDialog";
import { useDroneWindowRouting } from "./use-drone-window-routing";

function createFakeWindowHandle(): {
  handle: WindowHandle;
  focusCount: () => number;
  closeCount: () => number;
} {
  let focused = 0;
  let closed = 0;
  return {
    handle: {
      focus: () => { focused += 1; },
      close: () => { closed += 1; },
    },
    focusCount: () => focused,
    closeCount: () => closed,
  };
}

function createMinimalClient(): DroneClient {
  return {
    literature: {
      list: async () => [],
      inspect: async () => null,
      listAnnotations: async () => [],
      previewPage: async () => null,
      saveAnnotation: async () => null,
    },
    knowledge: {
      read: async () => ({ content: "# Initial note" }),
      applyPatch: async () => ({}),
    },
  } as unknown as DroneClient;
}

test("secondary window DockArea merges a second dragged panel into a split and auto-destroys when dragged back to main", () => {
  const reg = createWorkbenchWindowRegistry();
  reg.updateWindowBounds("main", { x: 0, y: 0, width: 1200, height: 800 });

  // Open literature in secondary window
  const secId = reg.openPanelInSecondaryWindow("literature", {
    title: "Nature 2026 PDF",
    paperId: "paper-1",
  });
  expect(secId).not.toBeNull();
  reg.updateWindowBounds(secId!, { x: 1240, y: 80, width: 900, height: 700 });

  // Put knowledge in main, then drag it into the right quadrant of secId
  reg.focusOrRevealPanel("knowledge");
  expect(reg.ownerOf("knowledge")).toBe("main");

  const merged = reg.dropPanelOutside("main", "knowledge", { x: 2050, y: 400 });
  expect(merged.kind).toBe("docked");
  expect(merged.targetWindowId).toBe(secId!);
  expect(merged.quadrant).toBe("right");

  const secWin = reg.secondaryWindow(secId!);
  expect(secWin).not.toBeNull();
  const secPanels = collectLayoutPanelKeys(secWin!.layout);
  expect(secPanels).toContain("literature");
  expect(secPanels).toContain("knowledge");
  expect(reg.ownerOf("literature")).toBe(secId!);
  expect(reg.ownerOf("knowledge")).toBe(secId!);

  // Drag knowledge back to main bottom quadrant
  const backKnowledge = reg.dropPanelOutside(secId!, "knowledge", { x: 600, y: 720 });
  expect(backKnowledge.kind).toBe("docked");
  expect(backKnowledge.targetWindowId).toBe("main");
  expect(backKnowledge.quadrant).toBe("bottom");
  expect(reg.ownerOf("knowledge")).toBe("main");
  expect(reg.secondaryWindows().length).toBe(1);

  // Drag remaining literature back to main left quadrant -> secondary window auto-destroys
  const backLit = reg.dropPanelOutside(secId!, "literature", { x: 100, y: 400 });
  expect(backLit.kind).toBe("docked");
  expect(backLit.targetWindowId).toBe("main");
  expect(backLit.quadrant).toBe("left");
  expect(reg.ownerOf("literature")).toBe("main");
  expect(reg.secondaryWindows().length).toBe(0);
});

test("Dock Back action returns panels to main, emits dock-back refresh, and destroys empty secondary window", () => {
  const reg = createWorkbenchWindowRegistry();
  const refreshes: Array<{ windowId: string; reason: string; panels: readonly string[] }> = [];
  const unsub = reg.onFocusRefresh((ev) => refreshes.push(ev));

  const secId = reg.openPanelInSecondaryWindow("terminal", { title: "Research Terminal" });
  expect(secId).not.toBeNull();
  expect(reg.ownerOf("terminal")).toBe(secId!);

  const ok = reg.dockPanelBackToMain(secId!, "terminal");
  expect(ok).toBe(true);
  expect(reg.ownerOf("terminal")).toBe("main");
  expect(reg.secondaryWindows().length).toBe(0);
  expect(refreshes.some((r) => r.windowId === "main" && r.reason === "dock-back" && r.panels.includes("terminal"))).toBe(true);

  unsub();
});

test("unsaved changes 3-choice guard intercepts close, supports Save & Close and Discard & Close without silent data loss", async () => {
  clearPanelSaveHandlersForTests();
  const reg = createWorkbenchWindowRegistry();
  const secId = reg.openPanelInSecondaryWindow("knowledge", {
    title: "methods/deseq2.md",
    notePath: "methods/deseq2.md",
  });
  expect(secId).not.toBeNull();

  // Mark knowledge note dirty
  reg.setPanelDirty("knowledge", true);
  let saveCalled = 0;
  const unsubSave = registerPanelSaveHandler("knowledge", async () => {
    saveCalled += 1;
    return true;
  });

  // Attempting normal close is intercepted with dirtyPanels list
  const blocked = reg.closeSecondaryWindow(secId!);
  expect(blocked.closed).toBe(false);
  expect(blocked.dirtyPanels).toEqual(["knowledge"]);
  expect(reg.secondaryWindows().length).toBe(1);

  // Choice 1: Save & Close invokes save handler, clears dirty, and closes window cleanly
  const saved = await saveDirtyPanels(blocked.dirtyPanels);
  expect(saved).toBe(true);
  expect(saveCalled).toBe(1);
  reg.setPanelDirty("knowledge", false);
  const closedAfterSave = reg.closeSecondaryWindow(secId!, { force: true });
  expect(closedAfterSave.closed).toBe(true);
  expect(reg.secondaryWindows().length).toBe(0);
  expect(reg.dirtyPanels().size).toBe(0);

  // Choice 2: Discard & Close closes without invoking save handler
  const secId2 = reg.openPanelInSecondaryWindow("knowledge", {
    title: "notes/draft.md",
    notePath: "notes/draft.md",
  });
  reg.setPanelDirty("knowledge", true);
  const blocked2 = reg.closeSecondaryWindow(secId2!);
  expect(blocked2.closed).toBe(false);
  reg.setPanelDirty("knowledge", false);
  const discarded = reg.closeSecondaryWindow(secId2!, { force: true });
  expect(discarded.closed).toBe(true);
  expect(saveCalled).toBe(1);
  expect(reg.secondaryWindows().length).toBe(0);

  unsubSave();
  clearPanelSaveHandlersForTests();
});

test("useDroneWindowRouting focuses existing secondary window without duplicating panel in main and syncs on focus refresh", () => {
  const reg = createWorkbenchWindowRegistry();
  const mainWin = createFakeWindowHandle();
  const secWin = createFakeWindowHandle();
  reg.registerWindowRef("main", mainWin.handle);

  let openedPaperInMain = 0;
  let openedNoteInMain = 0;
  let openedSessionInMain = 0;
  let litRefreshes = 0;
  let knowledgeRefreshes = 0;

  const routing = useDroneWindowRouting({
    registry: reg,
    openSessionInMain: () => { openedSessionInMain += 1; },
    openNoteInMain: () => { openedNoteInMain += 1; },
    openPaperInMain: () => { openedPaperInMain += 1; },
    openTerminalInMain: () => {},
    onSelectInspectorLinkFallback: () => {},
    onRefreshLiterature: () => { litRefreshes += 1; },
    onRefreshKnowledge: () => { knowledgeRefreshes += 1; },
  });

  // When not open in secondary window -> opens in main
  expect(routing.revealPaper("paper-1")).toBe("opened-main");
  expect(openedPaperInMain).toBe(1);

  // Detach literature + knowledge + session:s-42 into a secondary window
  const secId = reg.openPanelInSecondaryWindow("literature", { title: "Paper 1", paperId: "paper-1" });
  expect(secId).not.toBeNull();
  reg.registerWindowRef(secId!, secWin.handle);
  reg.movePanelToWindow("knowledge", secId!, "right");
  reg.movePanelToWindow("session:s-42", secId!, "bottom");

  const focusBefore = secWin.focusCount();

  // Triggering revealPaper / revealNote / revealSession from notifications/Cmd+K/deep-link raises secWin and NEVER duplicates in main
  expect(routing.revealPaper("paper-1")).toBe("focused-secondary");
  expect(openedPaperInMain).toBe(1);
  expect(secWin.focusCount()).toBe(focusBefore + 1);

  expect(routing.revealNote("notes/protocol.md")).toBe("focused-secondary");
  expect(openedNoteInMain).toBe(0);
  expect(secWin.focusCount()).toBe(focusBefore + 2);

  expect(routing.revealSession("s-42")).toBe("focused-secondary");
  expect(openedSessionInMain).toBe(0);
  expect(secWin.focusCount()).toBe(focusBefore + 3);

  // Refocusing secondary window updates Z-order and triggers lightweight state refresh
  reg.markWindowFocused(secId!, true);
  expect(reg.zOrder()[0]).toBe(secId!);
  expect(litRefreshes).toBeGreaterThanOrEqual(1);
  expect(knowledgeRefreshes).toBeGreaterThanOrEqual(1);
});

test("TearOffWindowsHost and UnsavedCloseDialog construct cleanly in headless mode", () => {
  const reg = createWorkbenchWindowRegistry();
  const client = createMinimalClient();
  reg.openPanelInSecondaryWindow("literature", { title: "Detached Paper", paperId: "p-1" });

  const hostTree = TearOffWindowsHost({ client, registry: reg, activeCwd: "/tmp" });
  expect(hostTree).toBeTruthy();

  const dialogTree = UnsavedCloseDialog({
    open: true,
    scope: "window",
    dirtyPanelLabels: ["notes/protocol.md"],
    onSaveAndClose: () => {},
    onDiscardAndClose: () => {},
    onCancel: () => {},
  });
  expect(dialogTree).toBeTruthy();
});

test("saveDirtyPanels fails closed when a dirty panel lacks a handler or save fails", async () => {
  clearPanelSaveHandlersForTests();
  expect(await saveDirtyPanels(["knowledge"])).toBe(false);

  const unsubFail = registerPanelSaveHandler("knowledge", async () => false);
  expect(await saveDirtyPanels(["knowledge"])).toBe(false);
  unsubFail();

  const unsubThrow = registerPanelSaveHandler("knowledge", async () => { throw new Error("disk full"); });
  expect(await saveDirtyPanels(["knowledge"])).toBe(false);
  unsubThrow();
  clearPanelSaveHandlersForTests();
});

test("useDroneWindowRouting intercepts quitRequest and closePress for dirty panels, aborts on save failure, and cancels cleanly", async () => {
  clearPanelSaveHandlersForTests();
  const reg = createWorkbenchWindowRegistry();
  const secId = reg.openPanelInSecondaryWindow("knowledge", { title: "draft.md", notePath: "draft.md" })!;
  reg.setPanelDirty("knowledge", true);

  let quitCalls = 0;
  let cancelQuitCalls = 0;
  let mainCloseCalls = 0;
  let mainFocusCalls = 0;
  let closeOnPressSetting: boolean | undefined;
  const hooks: { quitRequest?: () => void; closePress?: () => void } = {};

  const routing = useDroneWindowRouting({
    registry: reg,
    application: {
      quit: () => { quitCalls += 1; },
      cancelQuitRequest: () => { cancelQuitCalls += 1; },
      on: ((ev: string, fn: () => void) => {
        if (ev === "quitRequest") hooks.quitRequest = fn;
        return () => { if (ev === "quitRequest") hooks.quitRequest = undefined; };
      }) as typeof import("nsh/desktop").Application.on,
    },
    mainWindow: {
      focus: () => { mainFocusCalls += 1; },
      show: () => {},
      close: () => { mainCloseCalls += 1; },
      set: (attrs) => { closeOnPressSetting = attrs.closeOnPress; },
      state: () => null,
      on: ((ev: string, fn: () => void) => {
        if (ev === "closePress") hooks.closePress = fn;
        return () => { if (ev === "closePress") hooks.closePress = undefined; };
      }) as import("nsh/desktop").WindowRef["on"],
    },
    openSessionInMain: () => {},
    openNoteInMain: () => {},
    openPaperInMain: () => {},
    openTerminalInMain: () => {},
    onSelectInspectorLinkFallback: () => {},
    onRefreshLiterature: () => {},
    onRefreshKnowledge: () => {},
  });

  expect(closeOnPressSetting).toBe(false);

  // 1. Cmd+Q / Quit menu triggers quitRequest -> blocked by dirty secondary note
  hooks.quitRequest?.();
  expect(routing.pendingQuitDirtyPanels()).toEqual(["knowledge"]);
  expect(quitCalls).toBe(0);
  expect(mainFocusCalls).toBeGreaterThanOrEqual(1);

  // Cancel calls Application.cancelQuitRequest() and leaves window open
  routing.handleQuitCancel();
  expect(routing.pendingQuitDirtyPanels()).toEqual([]);
  expect(cancelQuitCalls).toBe(1);
  expect(reg.secondaryWindow(secId)).not.toBeNull();

  // 2. Save failure aborts quit and keeps dialog open
  hooks.quitRequest?.();
  const unsubFail = registerPanelSaveHandler("knowledge", async () => false);
  await routing.handleQuitSaveAndClose();
  expect(quitCalls).toBe(0);
  expect(routing.pendingQuitDirtyPanels()).toEqual(["knowledge"]);
  unsubFail();

  // 3. Save success clears dirty, closes secondary windows, and calls Application.quit()
  let savedCount = 0;
  const unsubOk = registerPanelSaveHandler("knowledge", async () => { savedCount += 1; return true; });
  await routing.handleQuitSaveAndClose();
  expect(savedCount).toBe(1);
  expect(quitCalls).toBe(1);
  expect(reg.secondaryWindows().length).toBe(0);
  expect(routing.pendingQuitDirtyPanels()).toEqual([]);
  unsubOk();

  // 4. Main window closePress with dirty panel -> Discard & Close closes main window
  reg.openPanelInSecondaryWindow("knowledge", { title: "discard.md", notePath: "discard.md" });
  reg.setPanelDirty("knowledge", true);
  hooks.closePress?.();
  expect(routing.pendingQuitDirtyPanels()).toEqual(["knowledge"]);
  routing.handleQuitDiscardAndClose();
  expect(mainCloseCalls).toBe(1);
  expect(reg.secondaryWindows().length).toBe(0);
  clearPanelSaveHandlersForTests();
});

test("cross-window focus routing switches main-docked session, preserves secondary note meta on empty path, and passes paper id on inspector link", () => {
  const reg = createWorkbenchWindowRegistry();
  const mainWin = createFakeWindowHandle();
  const secWin = createFakeWindowHandle();
  reg.registerWindowRef("main", mainWin.handle);

  const openedSessions: string[] = [];
  const focusedDockNotes: string[] = [];

  const routing = useDroneWindowRouting({
    registry: reg,
    mainWindow: null,
    openSessionInMain: (id) => openedSessions.push(id),
    openNoteInMain: () => {},
    onFocusNoteInMainDock: (p) => focusedDockNotes.push(p),
    openPaperInMain: () => {},
    openTerminalInMain: () => {},
    onSelectInspectorLinkFallback: () => {},
    onRefreshLiterature: () => {},
    onRefreshKnowledge: () => {},
  });

  // Session docked in main comparison pane MUST still open in main stage when selected
  reg.movePanelToWindow("session:s-main", "main", "right");
  expect(reg.ownerOf("session:s-main")).toBe("main");
  expect(routing.revealSession("s-main")).toBe("opened-main");
  expect(openedSessions).toEqual(["s-main"]);

  // Note docked in main receives focus path update without clobbering route
  reg.movePanelToWindow("knowledge", "main", "left");
  expect(routing.revealNote("notes/target.md")).toBe("focused-main");
  expect(focusedDockNotes).toEqual(["notes/target.md"]);

  // Empty note path must NOT overwrite secondary note metadata
  const secId = reg.openPanelInSecondaryWindow("knowledge", { title: "keep.md", notePath: "keep.md" })!;
  reg.registerWindowRef(secId, secWin.handle);
  expect(routing.revealNote("")).toBe("focused-secondary");
  expect(reg.metaFor("knowledge")?.notePath).toBe("keep.md");
  expect(reg.metaFor("knowledge")?.title).toBe("keep.md");

  // Inspector @paper link passes target.id to detached literature secondary window
  const litSec = reg.openPanelInSecondaryWindow("literature", { title: "Old Paper", paperId: "paper-1" })!;
  reg.registerWindowRef(litSec, secWin.handle);
  routing.revealInspectorLink({ kind: "paper", id: "paper-99", title: "New Paper" });
  expect(reg.metaFor("literature")?.paperId).toBe("paper-99");
});

test("legacy tearOffWindows stays synchronized with workbenchWindowRegistry and closeTearOffWindow preserves sibling panels", () => {
  closeAllTearOffWindows();
  const lit = openTearOffWindow({ kind: "literature", title: "Paper A", paperId: "p-a" });
  const note = openTearOffWindow({ kind: "knowledge", title: "Note B", notePath: "b.md" });
  const litOwner = workbenchWindowRegistry.ownerOf("literature")!;
  // Merge knowledge into literature's secondary window (dual-pane secondary window)
  workbenchWindowRegistry.movePanelToWindow("knowledge", litOwner, "right");
  expect(workbenchWindowRegistry.secondaryWindows().length).toBe(1);

  // Closing literature only closes literature, keeping knowledge alive in the secondary window
  closeTearOffWindow(lit.id);
  expect(workbenchWindowRegistry.ownerOf("literature")).toBeNull();
  expect(workbenchWindowRegistry.ownerOf("knowledge")).toBe(litOwner);
  expect(tearOffWindows().map((w) => w.id)).toEqual([note.id]);

  // Docking knowledge back to main automatically clears tearOffWindows() (no stale drift)
  workbenchWindowRegistry.dockPanelBackToMain(litOwner, "knowledge");
  expect(tearOffWindows().length).toBe(0);
  closeAllTearOffWindows();
});
