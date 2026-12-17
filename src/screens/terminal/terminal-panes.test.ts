import { expect, test } from "nsh/test";
import type { DockAreaLayout } from "nsh/base";
import type { TerminalSession } from "../../client/terminal-pty";
import { collectLayoutPanelKeys } from "../shell/window-layout-ops";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import { createTerminalControllerRegistry } from "./terminal-controller-registry";
import {
  dropTerminalTabAtEdge,
  isTerminalPanelKey,
  mergeTerminalTabIntoPane,
  parseTerminalDragId,
  splitPanelKeyBeside,
  splitTerminalPane,
  terminalDragId,
} from "./terminal-panes";
import { createTerminalTabController } from "./terminal-tab-controller";
import { buildTerminalTabMenuGroups } from "./TerminalTabStrip";

interface FakePty {
  readonly id: string;
  closed: boolean;
  emit?: (chunk: string) => void;
  readonly session: TerminalSession;
}

function fakeSpawner() {
  const ptys: FakePty[] = [];
  const spawnLocal = (): TerminalSession => {
    const pty: FakePty = {
      id: `pty-${ptys.length + 1}`,
      closed: false,
      session: {
        listen(onData) { pty.emit = onData; },
        write() {},
        resize() {},
        recentOutput: () => "",
        close() { pty.closed = true; },
      },
    };
    ptys.push(pty);
    return pty.session;
  };
  return { ptys, spawnLocal };
}

const BASE: DockAreaLayout = {
  center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
  bottom: { layout: { type: "tabs", panels: ["terminal"], activeIndex: 0 }, size: 240, open: true },
};

test("terminal tab controller: closeOtherTabs ends the others, extract/adopt moves a live PTY without closing it", () => {
  const { ptys, spawnLocal } = fakeSpawner();
  const a = createTerminalTabController({ spawnLocal });
  const t1 = a.openLocalTab("/p");
  const t2 = a.openLocalTab("/p");
  const t3 = a.openLocalTab("/p");
  expect(new Set([t1.id, t2.id, t3.id]).size).toBe(3);

  a.closeOtherTabs(t2.id);
  expect(a.tabs().map((t) => t.id)).toEqual([t2.id]);
  expect(ptys.map((p) => p.closed)).toEqual([true, false, true]);

  const b = createTerminalTabController({ spawnLocal });
  const moved = a.extractTab(t2.id);
  expect(moved).not.toBeNull();
  expect(a.tabs().length).toBe(0);
  expect(ptys[1]!.closed).toBe(false); // the shell keeps running while it changes panes
  b.adoptTab(moved!);
  expect(b.tabs().map((t) => t.id)).toEqual([t2.id]);
  expect(b.activeTabId()).toBe(t2.id);
  expect(a.extractTab("missing")).toBeNull();

  b.closeTab(t2.id);
  expect(ptys[1]!.closed).toBe(true);
  expect(b.tabs().length).toBe(0);
});

test("terminal drag ids round-trip and only terminal keys count as terminal panes", () => {
  const id = terminalDragId("terminal:abc1", "term-local-7");
  expect(parseTerminalDragId(id)).toEqual({ paneKey: "terminal:abc1", tabId: "term-local-7" });
  expect(parseTerminalDragId("sess-1")).toBeNull();
  expect(parseTerminalDragId("@terminal-tab:only")).toBeNull();
  expect(isTerminalPanelKey("terminal")).toBe(true);
  expect(isTerminalPanelKey("terminal:x")).toBe(true);
  expect(isTerminalPanelKey("terminals")).toBe(false);
  expect(isTerminalPanelKey("session:terminal")).toBe(false);
});

test("splitPanelKeyBeside splits the bottom terminal pane right or down and leaves unknown anchors alone", () => {
  const right = splitPanelKeyBeside(BASE, "terminal", "terminal:new", "right")!;
  expect(right.bottom!.layout).toEqual({
    type: "split",
    axis: "horizontal",
    children: [
      { type: "tabs", panels: ["terminal"], activeIndex: 0 },
      { type: "tabs", panels: ["terminal:new"], activeIndex: 0 },
    ],
  });
  const down = splitPanelKeyBeside(BASE, "terminal", "terminal:new", "bottom")!;
  expect(down.bottom!.layout.type === "split" && down.bottom!.layout.axis).toBe("vertical");
  expect(splitPanelKeyBeside(BASE, "nope", "terminal:new", "right")).toBeNull();
});

test("right-click split, drag-to-edge and drag-merge move terminal tabs between panes", () => {
  const { ptys, spawnLocal } = fakeSpawner();
  const registry = createWorkbenchWindowRegistry({ initialMainLayout: BASE });
  const controllers = createTerminalControllerRegistry();
  const deps = { registry, controllers };
  const main = controllers.acquire("terminal", () => createTerminalTabController({ spawnLocal })).controller;
  const first = main.openLocalTab("/p");
  const second = main.openLocalTab("/p");

  // Right-click → 向右拆分终端: a new pane beside the docked terminal, seeded before it mounts.
  const splitKey = splitTerminalPane("terminal", "right", (ctrl) => ctrl.adoptTab(main.extractTab(second.id)!), deps)!;
  expect(isTerminalPanelKey(splitKey)).toBe(true);
  expect(collectLayoutPanelKeys(registry.mainLayout())).toContain(splitKey);
  expect(controllers.get(splitKey)!.tabs().map((t) => t.id)).toEqual([second.id]);
  expect(main.tabs().map((t) => t.id)).toEqual([first.id]);

  // Drag the split pane's tab back onto the docked terminal: it merges into that strip.
  expect(mergeTerminalTabIntoPane(terminalDragId(splitKey, second.id), "terminal", deps)).toBe(true);
  expect(main.tabs().map((t) => t.id)).toEqual([first.id, second.id]);
  expect(controllers.get(splitKey)!.tabs().length).toBe(0);
  expect(mergeTerminalTabIntoPane(terminalDragId("terminal", first.id), "terminal", deps)).toBe(false);

  // Drag a tab to the right window edge: a fresh terminal pane opens there with the live shell.
  const before = collectLayoutPanelKeys(registry.mainLayout());
  expect(dropTerminalTabAtEdge(terminalDragId("terminal", first.id), "right", deps)).toBe(true);
  const added = collectLayoutPanelKeys(registry.mainLayout()).filter((k) => !before.includes(k));
  expect(added.length).toBe(1);
  expect(controllers.get(added[0]!)!.tabs().map((t) => t.id)).toEqual([first.id]);
  expect(ptys.every((p) => !p.closed)).toBe(true);
  expect(dropTerminalTabAtEdge(terminalDragId("terminal", "gone"), "left", deps)).toBe(false);
});

test("terminal tab menu offers split right / down, close, and close others only with siblings", () => {
  const calls: string[] = [];
  const groups = buildTerminalTabMenuGroups({
    tabId: "t1",
    tabCount: 2,
    isZh: true,
    onSplit: (id, side) => calls.push(`split:${id}:${side}`),
    onClose: (id) => calls.push(`close:${id}`),
    onCloseOthers: (id) => calls.push(`others:${id}`),
  });
  const items = groups.flat();
  expect(items.map((i) => i.label)).toEqual(["向右拆分终端", "向下拆分终端", "关闭终端", "关闭其他终端"]);
  for (const item of items) item.onSelect?.();
  expect(calls).toEqual(["split:t1:right", "split:t1:bottom", "close:t1", "others:t1"]);
  const solo = buildTerminalTabMenuGroups({ tabId: "t2", tabCount: 1, isZh: false, onSplit() {}, onClose() {}, onCloseOthers() {} });
  expect(solo.flat().map((i) => i.id)).toEqual(["term-split-right-t2", "term-split-down-t2", "term-close-t2"]);
});
