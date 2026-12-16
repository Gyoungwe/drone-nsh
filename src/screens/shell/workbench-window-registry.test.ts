import { expect, test } from "nsh/test";
import type { DockAreaLayout } from "nsh/base";
import { createWorkbenchWindowRegistry, type WindowHandle } from "./workbench-window-registry";
import { collectLayoutPanelKeys, makeSinglePanelLayout } from "./window-layout-ops";
import type { DisplayWorkArea } from "./window-drop-geometry";

const DISPLAY: DisplayWorkArea = {
  primary: true,
  bounds: { x: 0, y: 0, width: 2560, height: 1440 },
  visibleBounds: { x: 0, y: 25, width: 2560, height: 1415 },
};

function mainWith(...extra: string[]): DockAreaLayout {
  return {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }, ...extra.map((p) => ({ type: "tabs" as const, panels: [p], activeIndex: 0 }))] },
  };
}

function setup(initial = mainWith("literature", "knowledge")) {
  let t = 1000;
  const reg = createWorkbenchWindowRegistry({ initialMainLayout: initial, displays: () => [DISPLAY], now: () => ++t, relocationGraceMs: 60_000 });
  reg.updateWindowBounds("main", { origin: { x: 0, y: 25 }, size: { width: 1200, height: 800 } });
  return reg;
}

function fakeRef(log: string[], name: string): WindowHandle {
  return { focus: () => log.push(`focus:${name}`), setBounds: (b) => log.push(`move:${name}:${b.origin?.x},${b.origin?.y}`) };
}

function assertUniqueOwnership(reg: ReturnType<typeof setup>) {
  const all = [reg.mainLayout(), ...reg.secondaryWindows().map((w) => w.layout)].flatMap(collectLayoutPanelKeys);
  expect(new Set(all).size).toBe(all.length);
}

test("dropPanelOutside from main onto bare desktop spawns a clamped secondary window and removes the panel from main", () => {
  const reg = setup();
  const res = reg.dropPanelOutside("main", "literature", { x: 2000, y: 600 });
  expect(res.kind).toBe("new-window");
  const win = reg.secondaryWindow(res.targetWindowId!)!;
  expect(collectLayoutPanelKeys(win.layout)).toEqual(["literature"]);
  expect(win.defaultPosition).toEqual({ x: 2000 - 480, y: 600 - 24 });
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "knowledge"]);
  expect(reg.ownerOf("literature")).toBe(res.targetWindowId!);
  expect(reg.isPanelRelocating("literature")).toBe(true);
  expect(reg.zOrder()[0]).toBe(res.targetWindowId!);
  assertUniqueOwnership(reg);
});

test("stage can never be dragged out of main; foreign-owned panels are rejected", () => {
  const reg = setup();
  expect(reg.dropPanelOutside("main", "stage", { x: 2000, y: 600 })).toEqual({ kind: "rejected" });
  expect(reg.openPanelInSecondaryWindow("stage")).toBeNull();
  expect(reg.movePanelToWindow("stage", "sec-9")).toBe(false);
  const id = reg.openPanelInSecondaryWindow("literature")!;
  expect(reg.dropPanelOutside("main", "literature", { x: 10, y: 10 })).toEqual({ kind: "rejected" });
  expect(reg.ownerOf("literature")).toBe(id);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toContain("stage");
});

test("second panel dropped into an existing secondary window merges into its DockArea (split by quadrant)", () => {
  const reg = setup();
  const sec = reg.dropPanelOutside("main", "literature", { x: 2000, y: 600 }).targetWindowId!;
  reg.updateWindowBounds(sec, { x: 1500, y: 300, width: 1000, height: 800 });
  const res = reg.dropPanelOutside("main", "knowledge", { x: 2450, y: 600 }); // rx = 0.95 → right
  expect(res).toEqual({ kind: "docked", targetWindowId: sec, quadrant: "right" });
  expect(reg.secondaryWindows().length).toBe(1);
  const layout = reg.secondaryWindow(sec)!.layout;
  expect(layout.center.type === "split" && layout.center.children.length).toBe(2);
  expect(collectLayoutPanelKeys(layout)).toEqual(["literature", "knowledge"]);
  expect(reg.secondaryWindow(sec)!.title).toContain("+1");
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage"]);
  assertUniqueOwnership(reg);
});

test("dragging back from a secondary window docks into main quadrant and auto-destroys the emptied window", () => {
  const reg = setup(mainWith());
  const log: string[] = [];
  const events: string[] = [];
  reg.onFocusRefresh((e) => events.push(`${e.windowId}:${e.reason}:${e.panels.join(",")}`));
  const sec = reg.openPanelInSecondaryWindow("terminal", { title: "zsh" }, { x: 2000, y: 600 })!;
  reg.registerWindowRef(sec, fakeRef(log, "sec"));
  reg.registerWindowRef("main", fakeRef(log, "main"));
  reg.updateWindowBounds(sec, { x: 1500, y: 300, width: 900, height: 700 });
  reg.markWindowFocused(sec, true);
  const res = reg.dropPanelOutside(sec, "terminal", { x: 600, y: 760 }); // ry = 0.92 → bottom
  expect(res).toEqual({ kind: "docked", targetWindowId: "main", quadrant: "bottom" });
  expect(reg.secondaryWindows().length).toBe(0);
  expect(reg.windowBoundsMap().has(sec)).toBe(false);
  expect(reg.windowRef(sec)).toBeNull();
  expect(reg.mainLayout().bottom?.open).toBe(true);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "terminal"]);
  expect(log).toContain("focus:main");
  expect(events).toEqual([`${sec}:focus:terminal`, "main:dock-back:terminal"]);
});

test("sole panel of a secondary window dropped on bare desktop just moves that window", () => {
  const reg = setup();
  const log: string[] = [];
  const sec = reg.openPanelInSecondaryWindow("literature", undefined, null)!;
  expect(reg.secondaryWindow(sec)!.defaultPosition).toBe("center");
  reg.registerWindowRef(sec, fakeRef(log, "sec"));
  const res = reg.dropPanelOutside(sec, "literature", { x: 2200, y: 900 });
  expect(res).toEqual({ kind: "new-window", targetWindowId: sec });
  expect(reg.secondaryWindows().length).toBe(1);
  expect(log[0]).toMatch(/^move:sec:/);
});

test("dockPanelBackToMain button uses natural default quadrants and refuses mismatched sources", () => {
  const reg = setup(mainWith());
  const sec = reg.openPanelInSecondaryWindow("inspector")!;
  expect(reg.dockPanelBackToMain("main", "inspector")).toBe(false);
  expect(reg.dockPanelBackToMain("sec-404", "inspector")).toBe(false);
  expect(reg.dockPanelBackToMain(sec, "inspector")).toBe(true);
  const center = reg.mainLayout().center;
  expect(center.type === "split" && center.children.at(-1)).toEqual({ type: "tabs", panels: ["inspector"], activeIndex: 0 });
  expect(reg.secondaryWindows().length).toBe(0);
});

test("openPanelInSecondaryWindow never duplicates: an already-detached panel is focused instead", () => {
  const reg = setup();
  const log: string[] = [];
  const a = reg.openPanelInSecondaryWindow("literature", { paperId: "p1" })!;
  reg.registerWindowRef(a, fakeRef(log, "a"));
  const b = reg.openPanelInSecondaryWindow("literature", { paperId: "p2" });
  expect(b).toBe(a);
  expect(reg.secondaryWindows().length).toBe(1);
  expect(reg.metaFor("literature")?.paperId).toBe("p2");
  expect(reg.secondaryWindow(a)!.metaByPanel.literature?.paperId).toBe("p2");
  expect(log).toEqual(["focus:a"]);
});

test("focusOrRevealPanel routes to the owning window (#70154) and opens in main only when unowned", () => {
  const reg = setup(mainWith("knowledge"));
  const log: string[] = [];
  reg.registerWindowRef("main", fakeRef(log, "main"));
  const sec = reg.openPanelInSecondaryWindow("literature")!;
  reg.registerWindowRef(sec, fakeRef(log, "sec"));
  expect(reg.focusOrRevealPanel("literature")).toBe("focused-secondary");
  expect(reg.zOrder()[0]).toBe(sec);
  expect(reg.focusOrRevealPanel("knowledge")).toBe("focused-main");
  expect(reg.zOrder()[0]).toBe("main");
  const opened: string[] = [];
  expect(reg.focusOrRevealPanel("terminal", { openInMain: (k) => opened.push(k) })).toBe("opened-main");
  expect(opened).toEqual(["terminal"]);
  expect(reg.focusOrRevealPanel("session:abc")).toBe("opened-main");
  expect(reg.ownerOf("session:abc")).toBe("main");
  expect(log).toEqual(["focus:sec", "focus:main", "focus:main", "focus:main"]);
  assertUniqueOwnership(reg);
});

test("closeSecondaryWindow blocks on dirty panels (#67551) until forced; closing clears meta and dirty state", () => {
  const reg = setup();
  const sec = reg.openPanelInSecondaryWindow("knowledge", { notePath: "notes/a.md" })!;
  reg.setPanelDirty("knowledge", true);
  expect(reg.dirtyPanelsInWindow(sec)).toEqual(["knowledge"]);
  expect(reg.closeSecondaryWindow(sec)).toEqual({ closed: false, dirtyPanels: ["knowledge"] });
  expect(reg.secondaryWindows().length).toBe(1);
  reg.setPanelDirty("knowledge", false);
  reg.setPanelDirty("knowledge", true);
  expect(reg.closeSecondaryWindow(sec, { force: true })).toEqual({ closed: true, dirtyPanels: ["knowledge"] });
  expect(reg.secondaryWindows().length).toBe(0);
  expect(reg.ownerOf("knowledge")).toBeNull();
  expect(reg.isPanelDirty("knowledge")).toBe(false);
  expect(reg.metaFor("knowledge")).toBeNull();
  expect(reg.closeSecondaryWindow(sec)).toEqual({ closed: false, dirtyPanels: [] });
});

test("setSecondaryLayout destroys emptied windows; stale DockArea reports cannot re-mount moved panels", () => {
  const reg = setup();
  const sec = reg.openPanelInSecondaryWindow("literature")!;
  const stale = reg.mainLayout(); // main DockArea has not re-rendered yet
  reg.setMainLayout(mainWith("literature", "knowledge"));
  expect(reg.ownerOf("literature")).toBe(sec);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "knowledge"]);
  expect(collectLayoutPanelKeys(stale)).toEqual(["stage", "knowledge"]);
  reg.setSecondaryLayout(sec, { center: { type: "split", axis: "horizontal", children: [] } });
  expect(reg.secondaryWindows().length).toBe(0);
  expect(reg.ownerOf("literature")).toBeNull();
});

test("Z-order, relocation flags and dock-drag state", () => {
  const reg = setup();
  const a = reg.openPanelInSecondaryWindow("literature")!;
  const b = reg.openPanelInSecondaryWindow("knowledge")!;
  expect(reg.zOrder()).toEqual([b, a, "main"]);
  reg.markWindowFocused(a, true);
  reg.markWindowFocused(b, false);
  expect(reg.zOrder()).toEqual([a, b, "main"]);
  expect(reg.lastFocusedAt(a)).toBeGreaterThan(reg.lastFocusedAt(b));
  expect(reg.isPanelRelocating("knowledge")).toBe(true);
  reg.finishRelocation("knowledge");
  expect(reg.isPanelRelocating("knowledge")).toBe(false);
  reg.setDockDragging(true);
  expect(reg.isDockDragging()).toBe(true);
  reg.setDockDragging(false); // Esc cancel: nothing else changes
  expect(reg.isDockDragging()).toBe(false);
  expect(reg.secondaryWindows().length).toBe(2);
  reg.updateWindowBounds("sec-999", { x: 0, y: 0, width: 10, height: 10 });
  expect(reg.windowBoundsMap().has("sec-999")).toBe(false);
});

test("closePanel explicitly removes a panel wherever it lives and session keys round-trip", () => {
  const reg = setup(mainWith());
  const sec = reg.openPanelInSecondaryWindow("session:s1", { sessionId: "s1", title: "Run 42" })!;
  expect(reg.secondaryWindow(sec)!.title).toBe("Run 42");
  expect(reg.movePanelToWindow("session:s1", "main", "right")).toBe(true);
  expect(reg.ownerOf("session:s1")).toBe("main");
  expect(reg.metaFor("session:s1")?.sessionId).toBe("s1");
  reg.closePanel("session:s1");
  expect(reg.ownerOf("session:s1")).toBeNull();
  expect(reg.metaFor("session:s1")).toBeNull();
  reg.closePanel("stage");
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage"]);
  expect(makeSinglePanelLayout("x").center.type).toBe("split");
});
