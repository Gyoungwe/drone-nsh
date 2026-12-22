import type { DockAreaLayout } from "nsh/base";
import { expect, open, test } from "nsh/test";
import { STATUS_ACTION_IDS, STATUS_CHIP_HEIGHT, STATUS_ICON_BUTTON, statusIconButtonStyle } from "./StatusBar";
import {
  canCloseStage,
  dismissStage,
  hideStageFromLayout,
  isStageDismissed,
  preserveHiddenStage,
  restoreStage,
  withStageVisibility,
} from "./stage-dismiss";
import { collectLayoutPanelKeys } from "./window-layout-ops";
import { buildDockContextMenuGroups, type DockContextMenuActions } from "./WorkbenchDockParts";
import { palette, RADIUS } from "../../theme";

const APP = "../../../__app_harness__.tsx";

const TERMINAL_BESIDE_HOME: DockAreaLayout = {
  center: {
    type: "split",
    axis: "horizontal",
    sizes: [0.5, 0.5],
    children: [
      { type: "tabs", panels: ["terminal"], activeIndex: 0 },
      { type: "tabs", panels: ["stage"], activeIndex: 0 },
    ],
  },
};

const HOME_ONLY_WITH_BOTTOM_TERMINAL: DockAreaLayout = {
  center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
  bottom: { layout: { type: "tabs", panels: ["terminal"], activeIndex: 0 }, size: 220, open: true, collapsible: true },
};

test("首页 closes once the center holds another tab; its pane folds and the terminal fills the center", () => {
  restoreStage();
  expect(canCloseStage(TERMINAL_BESIDE_HOME)).toBe(true);
  const hidden = hideStageFromLayout(TERMINAL_BESIDE_HOME);
  expect(collectLayoutPanelKeys(hidden)).toEqual(["terminal"]);
  expect(hidden.center.type).toBe("split");
  if (hidden.center.type === "split") expect(hidden.center.children.length).toBe(1);

  expect(dismissStage(TERMINAL_BESIDE_HOME)).toBe(true);
  expect(isStageDismissed()).toBe(true);
  expect(collectLayoutPanelKeys(withStageVisibility(TERMINAL_BESIDE_HOME))).toEqual(["terminal"]);
  // Were the terminal gone, 首页 shows again rather than an empty center.
  expect(collectLayoutPanelKeys(withStageVisibility(HOME_ONLY_WITH_BOTTOM_TERMINAL))).toContain("stage");
  restoreStage();
  expect(isStageDismissed()).toBe(false);
  expect(collectLayoutPanelKeys(withStageVisibility(TERMINAL_BESIDE_HOME))).toContain("stage");
});

test("首页 as the center's last tab cannot close (a bottom terminal does not count)", () => {
  restoreStage();
  expect(canCloseStage(HOME_ONLY_WITH_BOTTOM_TERMINAL)).toBe(false);
  expect(hideStageFromLayout(HOME_ONLY_WITH_BOTTOM_TERMINAL)).toBe(HOME_ONLY_WITH_BOTTOM_TERMINAL);
  expect(dismissStage(HOME_ONLY_WITH_BOTTOM_TERMINAL)).toBe(false);
  expect(isStageDismissed()).toBe(false);
});

test("resizing or editing center panes while 首页 is dismissed preserves hidden stage and split sizes", () => {
  restoreStage();
  const editedWithoutStage: DockAreaLayout = {
    center: {
      type: "split",
      axis: "horizontal",
      sizes: [360, 640],
      children: [
        { type: "tabs", panels: ["session:s1"], activeIndex: 0 },
        { type: "tabs", panels: ["session:s2"], activeIndex: 0 },
      ],
    },
  };
  const preserved = preserveHiddenStage(editedWithoutStage);
  expect(collectLayoutPanelKeys(preserved)).toEqual(["stage", "session:s1", "session:s2"]);
  expect(dismissStage(preserved)).toBe(true);
  // While dismissed, hideStageFromLayout unwraps back to the edited split with its sizes intact.
  const renderedWhileDismissed = withStageVisibility(preserved);
  expect(renderedWhileDismissed.center).toEqual(editedWithoutStage.center);
  // Restoring brings 首页 back even if a layout lacked it.
  restoreStage();
  expect(collectLayoutPanelKeys(withStageVisibility(preserved))).toContain("stage");
  expect(collectLayoutPanelKeys(withStageVisibility(editedWithoutStage))).toContain("stage");
});

test("the 首页 tab menu offers 关闭 only while it is closable", () => {
  const actions = (stageClosable: boolean): DockContextMenuActions => ({
    openPanels: new Set(),
    locked: false,
    isZh: true,
    stageClosable,
    onSplitPanel: () => {},
    onTogglePanel: () => {},
    onClosePanel: () => {},
    onToggleLocked: () => {},
    onResetLayout: () => {},
  });
  const ids = (closable: boolean) => buildDockContextMenuGroups("stage", actions(closable)).flat().map((i) => i.id);
  expect(ids(true)).toContain("close-panel");
  expect(ids(false)).not.toContain("close-panel");
});

test("status bar small buttons are 24×22 icon buttons: 6pt radius, frameless and quiet at rest, soft when selected", () => {
  const rest = statusIconButtonStyle(false) as Record<string, unknown>;
  const on = statusIconButtonStyle(true) as Record<string, unknown>;
  expect(rest.width).toBe(STATUS_ICON_BUTTON.width);
  expect(rest.height).toBe(STATUS_CHIP_HEIGHT);
  expect(rest.borderRadius).toBe(RADIUS.tag);
  expect(rest.borderWidth).toBeUndefined();
  expect(rest.backgroundColor).toBe("transparent");
  expect(on.backgroundColor).toBe(palette().surfaceHover);
  expect(STATUS_ACTION_IDS).toEqual(["compute", "fastbrain", "language"]);
});

test("status bar: 终端 moved right, then 主机 · 任务辅助 · 中 / EN; each button does its job", async () => {
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.waitFor("id:statusbar-terminal-toggle");
  const right = app.layout("id:statusbar-right")!;
  const term = app.layout("id:statusbar-terminal-toggle")!;
  const compute = app.layout("id:statusbar-compute")!;
  const assist = app.layout("id:statusbar-fastbrain")!;
  const lang = app.layout("id:statusbar-lang")!;
  expect(term.x).toBeGreaterThanOrEqual(right.x);
  expect(term.x).toBeLessThan(compute.x);
  expect(compute.x).toBeLessThan(assist.x);
  expect(assist.x).toBeLessThan(lang.x);
  for (const l of [term, compute, assist, lang]) {
    expect(l.height).toBe(STATUS_CHIP_HEIGHT);
    expect(l.width).toBe(STATUS_ICON_BUTTON.width);
  }
  // Icons only: the long wording lives in tooltips / accessibility labels, the tone in a 5pt dot.
  expect(app.shows("id:statusbar-compute-dot")).toBe(true);
  expect(app.shows("id:statusbar-fastbrain-dot")).toBe(true);
  expect(app.texts().some((t) => t.startsWith("HPC "))).toBe(false);

  await app.press("id:statusbar-terminal-toggle");
  await app.waitFor("id:terminal-tab-strip");
  await app.press("id:statusbar-terminal-toggle");
  await app.waitUntil(() => !app.shows("id:terminal-tab-strip"));

  await app.press("id:statusbar-fastbrain");
  await app.waitFor("id:screen-settings");
  await app.press("id:statusbar-compute");
  await app.waitFor("id:screen-squadron");
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts().includes("Settings"));
});

test("pure terminal mode: split a terminal under 首页, close 首页 from its tab menu, sidebar 首页 brings it back", async () => {
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.waitFor("id:dock-tab-stage");
  await app.rightClick("id:dock-tab-stage");
  await app.press("向下分屏");
  await app.waitFor("id:terminal-tab-strip");
  await app.waitFor("id:dock-tab-stage");
  await app.rightClick("id:dock-tab-stage");
  await app.press("关闭当前面板");
  await app.waitUntil(() => !app.shows("id:screen-home"));
  expect(app.shows("id:terminal-tab-strip")).toBe(true);
  expect(app.shows("id:dock-tab-stage")).toBe(false);

  await app.press("id:sidebar-nav-home");
  await app.waitFor("id:screen-home");
  expect(app.shows("id:terminal-tab-strip")).toBe(true);
});
