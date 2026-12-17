import { expect, test } from "nsh/test";
import type { DockAreaLayout, DockNode } from "nsh/base";
import { fitCenterSizesToWidth, layoutsShareShape, nodeShape, syncStandardSelection } from "./session-split-layout";
import { createWorkbenchWindowRegistry } from "./workbench-window-registry";
import { insertPanelKey, mergeStandardAndSessionLayout, removePanelKey, stripSessionPanelKeys } from "./window-layout-ops";
import { createMainDockOutsideDropHandler, isTopBarMergeBackDrop } from "./WorkbenchDockChrome";

const tabs = (panels: string[], activeIndex = 0): DockNode => ({ type: "tabs", panels, activeIndex });
const row = (children: DockNode[], sizes?: (number | null)[]): DockNode =>
  ({ type: "split", axis: "horizontal", children, ...(sizes ? { sizes } : {}) });

const stageOnly = (): DockAreaLayout => ({ center: row([tabs(["stage"])]) });
const inspectorDock = { layout: tabs(["inspector"]), size: 300, open: true };

test("a right-edge session drop splits the center, never the inspector's right dock", () => {
  const withInspector: DockAreaLayout = { ...stageOnly(), right: inspectorDock };
  const next = insertPanelKey(withInspector, "session:b", "right");
  expect(nodeShape(next.center)).toEqual({ axis: "horizontal", children: [["stage"], ["session:b"]] });
  expect(next.right?.layout).toEqual(inspectorDock.layout);
});

test("already split: another session splits again and stale fixed sizes are relaxed", () => {
  const split: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["session:a"])], [900, null]) };
  const next = insertPanelKey(split, "session:b", "right");
  expect(nodeShape(next.center)).toEqual({ axis: "horizontal", children: [["stage"], ["session:a"], ["session:b"]] });
  expect(next.center.type === "split" ? next.center.sizes : "tabs").toBeUndefined();
  const again = insertPanelKey(next, "session:a", "left");
  expect(nodeShape(again.center)).toEqual({ axis: "horizontal", children: [["session:a"], ["stage"], ["session:b"]] });
});

test("a bottom drop of a session splits the center downwards instead of the bottom dock", () => {
  const split: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["session:a"])]) };
  const next = insertPanelKey(split, "session:b", "bottom");
  expect(next.bottom).toBeUndefined();
  expect(nodeShape(next.center)).toEqual({
    axis: "vertical",
    children: [{ axis: "horizontal", children: [["stage"], ["session:a"]] }, ["session:b"]],
  });
  // Standard panels (terminal) keep using the bottom dock.
  expect(insertPanelKey(split, "terminal", "bottom").bottom?.layout).toEqual(tabs(["terminal"]));
});

test("dragging the split-out right session back merges it and the empty split folds away", () => {
  const split: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["session:a"])], [700, null]) };
  const merged = insertPanelKey(split, "session:a", "center");
  expect(nodeShape(merged.center)).toEqual(["stage", "session:a"]);
  // Re-syncing the standard part keeps the merged tab where it was dropped (no re-split).
  const standard = stripSessionPanelKeys(merged)!;
  const resynced = mergeStandardAndSessionLayout(standard, merged);
  expect(nodeShape(resynced.center)).toEqual(["stage", "session:a"]);
  // Closing it entirely restores the single pane.
  expect(nodeShape(removePanelKey(merged, "session:a")!.center)).toEqual(["stage"]);
});

test("standard re-sync keeps a session beside its tab-mate when the standard shape changed", () => {
  const full: DockAreaLayout = { center: row([tabs(["stage", "session:a"], 1)]) };
  const standard: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["literature"])]) };
  const merged = mergeStandardAndSessionLayout(standard, full);
  expect(nodeShape(merged.center)).toEqual({ axis: "horizontal", children: [["stage", "session:a"], ["literature"]] });
});

test("standard focus changes carry over without stealing a picked session tab", () => {
  const full: DockAreaLayout = { center: row([tabs(["stage", "terminal"], 0), tabs(["session:a", "literature"], 0)]) };
  const standard: DockAreaLayout = { center: row([tabs(["stage", "terminal"], 1), tabs(["literature"], 0)]) };
  expect(layoutsShareShape(stripSessionPanelKeys(full)!, standard)).toBe(true);
  const synced = syncStandardSelection(full, standard);
  const groups = synced.center.type === "split" ? synced.center.children : [];
  expect(groups[0]).toEqual(tabs(["stage", "terminal"], 1));
  expect(groups[1]).toEqual(tabs(["session:a", "literature"], 0));
});

test("fixed sizes that overflow the narrowed center (inspector opened) are dropped", () => {
  const split: DockAreaLayout = { center: row([tabs(["stage"]), tabs(["session:a"])], [900, null]) };
  const fitted = fitCenterSizesToWidth(split, 700);
  expect(fitted.center.type === "split" ? fitted.center.sizes : "tabs").toBeUndefined();
  const roomy = fitCenterSizesToWidth(split, 1600);
  expect(roomy.center.type === "split" ? roomy.center.sizes : null).toEqual([900, null]);
});

test("dropping a split session tab back onto the top session strip folds its pane", () => {
  const reg = createWorkbenchWindowRegistry({ initialMainLayout: { center: row([tabs(["stage"]), tabs(["session:a"])]) } });
  reg.updateWindowBounds("main", { x: 100, y: 25, width: 1200, height: 800 });
  const onTop = { panel: "session:a", screenPoint: { x: 400, y: 50 } };
  expect(isTopBarMergeBackDrop(onTop, reg)).toBe(true);
  expect(isTopBarMergeBackDrop({ panel: "terminal", screenPoint: { x: 400, y: 50 } }, reg)).toBe(false);
  expect(isTopBarMergeBackDrop({ panel: "session:a", screenPoint: { x: 400, y: 400 } }, reg)).toBe(false);
  const handler = createMainDockOutsideDropHandler({ isLocked: () => false, registry: reg });
  expect(handler(onTop).kind).toBe("docked");
  expect(nodeShape(reg.mainLayout().center)).toEqual(["stage"]);
});
