import { expect, test } from "nsh/test";
import type { DockAreaLayout, DockNode } from "nsh/base";
import type { WorkspaceEntry } from "../../client/types";
import { createProjectScopedCwd, createWorkspaceFocus } from "../../app/session-workspace-focus";
import { signal } from "nsh";
import { inspectorToggleVisible } from "./sidebar-toggle-button";
import { createMainDockActions, mergeSessionIntoMainPane, sessionIdForActivatedPanel } from "./main-dock-actions";
import { computeCenterPaneRects } from "./pane-rects";
import { dividerBeforeTab, functionTabIcon, orderFunctionTabsFirst } from "./pane-tab-groups";
import {
  activeSessionMergeTarget,
  activeSessionSplitEdge,
  consumeSessionMergeDrop,
  endSessionSplitDrag,
  setHoveredSessionMergeTarget,
  setHoveredSessionSplitEdge,
  startSessionSplitDrag,
} from "./session-split-drag";
import { nodeShape } from "./session-split-layout";
import { mergePanelKeyIntoPane } from "./window-layout-ops";
import { createWorkbenchWindowRegistry } from "./workbench-window-registry";
import { paneMergeZone } from "./WorkbenchDockParts";

const tabs = (panels: string[], activeIndex = 0): DockNode => ({ type: "tabs", panels, activeIndex });
const row = (children: DockNode[]): DockNode => ({ type: "split", axis: "horizontal", children });
const groups = (l: DockAreaLayout) => (l.center.type === "split" ? l.center.children : [l.center]);

test("inspector toggle: hidden on home and on a fresh session, shown during a conversation or custom inspector", () => {
  const live = { running: false, messageCount: 4 };
  expect(inspectorToggleVisible({ route: "home", activeSession: live })).toBe(false);
  expect(inspectorToggleVisible({ route: "conversation", activeSession: null })).toBe(false);
  expect(inspectorToggleVisible({ route: "conversation", activeSession: { running: false, messageCount: 0 } })).toBe(false);
  expect(inspectorToggleVisible({ route: "conversation", activeSession: live })).toBe(true);
  expect(inspectorToggleVisible({ route: "conversation", activeSession: { running: true, messageCount: 0 } })).toBe(true);
  expect(inspectorToggleVisible({ route: "settings", activeSession: null, hasCustomInspector: true })).toBe(true);
  expect(inspectorToggleVisible({ route: "squadron", activeSession: live })).toBe(false);
});

test("function-page tabs go left with an icon, conversation tabs right, one divider between", () => {
  const layout: DockAreaLayout = { center: row([tabs(["session:a", "stage", "terminal"], 0)]) };
  const ordered = orderFunctionTabsFirst(layout, "settings");
  expect(groups(ordered)[0]).toEqual(tabs(["stage", "terminal", "session:a"], 2));
  const panels = ["stage", "terminal", "session:a", "session:b"];
  expect(panels.map((_, i) => dividerBeforeTab(panels, i, "settings"))).toEqual([false, false, true, false]);
  expect(functionTabIcon("stage", "settings", "message-square")).toBe("settings");
  expect(functionTabIcon("session:a", "settings", "message-square")).toBeUndefined();
  // While the route is a conversation the stage is a conversation tab (no divider before it)
  expect(dividerBeforeTab(["terminal", "stage"], 1, "conversation")).toBe(true);
  expect(orderFunctionTabsFirst({ center: row([tabs(["stage", "session:a"])]) }, "conversation").center).toEqual(row([tabs(["stage", "session:a"])]));
});

test("merge into any pane: tab inserted and displayed, no duplicate, emptied pane folds", () => {
  const layout: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["session:b"])]) };
  const merged = mergePanelKeyIntoPane(layout, "stage", "session:c")!;
  expect(groups(merged)[0]).toEqual(tabs(["stage", "session:c"], 1));
  // Already there: only displayed again
  const again = mergePanelKeyIntoPane(merged, "stage", "session:c")!;
  expect(nodeShape(again.center)).toEqual(nodeShape(merged.center));
  // Dragging the right pane's only session onto the left pane folds the right pane
  const folded = mergePanelKeyIntoPane(layout, "stage", "session:b")!;
  expect(nodeShape(folded.center)).toEqual(["stage", "session:b"]);
  expect(mergePanelKeyIntoPane(layout, "missing", "session:c")).toBeNull();
});

test("top-bar session dropped on a pane's merge zone joins that pane and takes focus", () => {
  const reg = createWorkbenchWindowRegistry({ initialMainLayout: { center: row([tabs(["stage"]), tabs(["session:b"])]) } });
  expect(mergeSessionIntoMainPane(reg, "c", "C", "session:b")).toBe(true);
  expect(groups(reg.mainLayout())[1]).toEqual(tabs(["session:b", "session:c"], 1));
  const focused: string[] = [];
  const actions = createMainDockActions({
    registry: reg, isLocked: () => false, sessions: () => [], activeSessionId: () => "a",
    closeDockPanel: () => {}, onFocusSession: (id) => focused.push(id),
  });
  actions.mergeSession({ sessionId: "d", title: "D" }, "stage");
  expect(groups(reg.mainLayout())[0]).toEqual(tabs(["stage", "session:d"], 1));
  actions.panelActivated("session:c");
  actions.panelActivated("stage");
  actions.panelActivated("terminal");
  expect(focused).toEqual(["d", "c", "a"]);
});

test("switching tabs in a shared pane across projects moves focus and the inspector's workspace files", async () => {
  expect(sessionIdForActivatedPanel("session:x", "a")).toBe("x");
  expect(sessionIdForActivatedPanel("literature", "a")).toBeNull();
  const files = signal<WorkspaceEntry[]>([]);
  const cwd = createProjectScopedCwd("/proj/a", files);
  const listing: Record<string, WorkspaceEntry[]> = {
    "/proj/a": [{ path: "/proj/a/a.R", name: "a.R", kind: "file" }],
    "/proj/b": [{ path: "/proj/b/b.py", name: "b.py", kind: "file" }],
  };
  const focus = createWorkspaceFocus({ activeCwd: cwd, workspaceFiles: files, listFiles: async (dir) => listing[dir] ?? [] });
  const cwdOf: Record<string, string> = { a: "/proj/a", b: "/proj/b" };
  const focusedId = signal<string | null>("a");
  const pending: Promise<void>[] = [];
  const actions = createMainDockActions({
    registry: createWorkbenchWindowRegistry(), isLocked: () => false, sessions: () => [], activeSessionId: () => "a",
    closeDockPanel: () => {},
    onFocusSession: (id) => { focusedId.set(id); pending.push(focus.switchCwd(cwdOf[id]!)); },
  });
  actions.panelActivated("session:b");
  expect(focusedId()).toBe("b");
  expect(files()).toEqual([]);
  await Promise.all(pending);
  expect(cwd()).toBe("/proj/b");
  expect(files().map((f) => f.name)).toEqual(["b.py"]);
  actions.panelActivated("stage");
  await Promise.all(pending);
  expect(focusedId()).toBe("a");
  expect(files().map((f) => f.name)).toEqual(["a.R"]);
});

test("pane rects and merge zones follow the center layout; merge and split hover are exclusive", () => {
  const rects = computeCenterPaneRects({ center: row([tabs(["stage"]), tabs(["session:b"])]) }, 1008, 600, 8);
  expect(rects.map((r) => [r.anchor, r.x, r.width])).toEqual([["stage", 0, 500], ["session:b", 508, 500]]);
  const zone = paneMergeZone(rects[1]!, 1008, 600);
  expect(zone.x).toBe(508);
  expect(zone.x + zone.width).toBe(1008 - 104);

  startSessionSplitDrag({ sessionId: "c", title: "C" });
  setHoveredSessionSplitEdge("right");
  setHoveredSessionMergeTarget("stage");
  expect(activeSessionSplitEdge()).toBeNull();
  setHoveredSessionSplitEdge("left");
  expect(activeSessionMergeTarget()).toBeNull();
  setHoveredSessionMergeTarget("stage");
  const got: string[] = [];
  consumeSessionMergeDrop("stage", (p, anchor) => got.push(`${p.sessionId}->${anchor}`));
  expect(got).toEqual(["c->stage"]);
  expect(activeSessionMergeTarget()).toBeNull();
  endSessionSplitDrag();
});
