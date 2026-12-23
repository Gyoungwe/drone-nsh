import { expect, open, test } from "nsh/test";
import type { DockAreaLayout } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { RADIUS } from "../../theme";
import { findCornerTabGroups } from "./dock-tab-bar-chrome";
import { openSessionTabInMain } from "./main-dock-actions";
import { buildMergedDockTabMenuGroups } from "./session-tab-menu";
import { DOCK_GAP, DOCK_TAB_BAR_HEIGHT, dockGroupCardStyle, dockHandleStyle, dockTabBarStyle, workbenchCenterSlotStyle } from "./workbench-dock-styles";
import { collectLayoutPanelKeys } from "./window-layout-ops";
import { createWorkbenchWindowRegistry } from "./workbench-window-registry";

const APP = "../../../__app_harness__.tsx";

const SAMPLE_SESSION: SessionSummary = {
  id: "sess-1",
  title: "Single-cell QC",
  cwd: "/research/proj-a",
  botId: "bee",
  updatedAt: 1000,
  messageCount: 4,
  running: false,
};

test("Item #568 styles: independent 14pt cards, 8pt transparent gap, 36pt centered tab bar, transparent center slot", () => {
  expect(DOCK_GAP).toBe(8);
  expect(DOCK_TAB_BAR_HEIGHT).toBe(36);
  const card = dockGroupCardStyle() as Record<string, unknown>;
  expect(card.borderRadius).toBe(RADIUS.panel);
  expect(card.borderWidth).toBe(1);
  const handle = dockHandleStyle() as Record<string, unknown>;
  expect(handle.backgroundColor).toBe("transparent");
  expect(handle.width).toBe(8);
  expect(handle.height).toBe(8);
  const center = workbenchCenterSlotStyle() as Record<string, unknown>;
  expect(center.backgroundColor).toBe("transparent");
  expect(center.borderWidth).toBeUndefined();
  const bar = dockTabBarStyle(false) as Record<string, unknown>;
  expect(bar.height).toBe(36);
  expect(bar.flexDirection).toBe("row");
});

test("findCornerTabGroups identifies top-left, top-right, and top-row panes accurately across splits", () => {
  const layout: DockAreaLayout = {
    center: {
      type: "split",
      axis: "horizontal",
      children: [
        { type: "split", axis: "vertical", children: [{ type: "tabs", panels: ["stage"] }, { type: "tabs", panels: ["literature"] }] },
        { type: "tabs", panels: ["squadron"] },
      ],
    },
    bottom: { layout: { type: "tabs", panels: ["terminal"] }, size: 220, open: true, collapsible: true },
  };
  const corners = findCornerTabGroups(layout);
  expect([...corners.topLeftPanels]).toEqual(["stage"]);
  expect([...corners.topRightPanels]).toEqual(["squadron"]);
  expect([...corners.topRowPanels].sort()).toEqual(["squadron", "stage"]);
  expect(corners.topRowPanels.has("literature")).toBe(false);
  expect(corners.topRowPanels.has("terminal")).toBe(false);
});

test("merged Dock tab menu deduplicates 'Open in New Window' and preserves full session management", () => {
  const actions = {
    openPanels: new Set<"stage" | "inspector" | "literature" | "knowledge" | "terminal">(["stage"]),
    locked: false,
    isZh: true,
    onSplitPanel: () => {},
    onTogglePanel: () => {},
    onTearOutPanel: () => {},
    onClosePanel: () => {},
    onToggleLocked: () => {},
    onResetLayout: () => {},
    stageClosable: true,
  };
  const sessionGroups = buildMergedDockTabMenuGroups("session:sess-1", actions, {
    session: SAMPLE_SESSION,
    groupPanels: ["stage", "session:sess-1", "session:sess-2"],
  });
  const sessionItems = sessionGroups.flat();
  expect(sessionItems.filter((i) => i.label === "独立窗口打开").length).toBe(1);
  expect(sessionItems.some((i) => i.label === "打开会话")).toBe(false);
  for (const label of ["向右分屏", "向下分屏", "文献对照", "知识库", "终端", "检查器", "关闭其他标签", "关闭当前面板", "锁定拖拽布局", "重置默认布局", "重命名会话", "移动到项目…", "归档会话", "删除会话"]) {
    expect(sessionItems.some((i) => i.label === label)).toBe(true);
  }
  const fnItems = buildMergedDockTabMenuGroups("projects", actions, { session: null, groupPanels: ["projects"] }).flat();
  expect(fnItems.some((i) => i.label === "重命名会话")).toBe(false);
  expect(fnItems.some((i) => i.label === "删除会话")).toBe(false);
  expect(fnItems.filter((i) => i.label === "独立窗口打开").length).toBe(1);
});

test("openSessionTabInMain stacks multiple sessions beside stage with zero duplicates", () => {
  const reg = createWorkbenchWindowRegistry();
  expect(openSessionTabInMain(reg, "a", "A")).toBe("opened-main");
  expect(openSessionTabInMain(reg, "b", "B")).toBe("opened-main");
  expect(openSessionTabInMain(reg, "a", "A")).toBe("focused-main");
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "session:a", "session:b"]);
});

test("desktop workbench hides top session strip, centers Dock tabs, stacks sessions, and keeps 8pt split gaps", async () => {
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  expect(app.shows("id:workbench-topbar")).toBe(false);
  expect(app.shows("id:topbar-session-tabs")).toBe(false);
  expect(app.shows("id:topbar-new-session")).toBe(false);
  await app.waitFor("id:dock-tab-stage");

  // Single tab horizontal centering inside the center column (allow one layout tick for onLayout metrics)
  await app.wait(60);
  const center = app.layout("id:workbench-center-panel")!;
  const stageTab = app.layout("id:dock-tab-stage")!;
  expect(Math.abs((stageTab.x + stageTab.width / 2) - (center.x + center.width / 2))).toBeLessThanOrEqual(2);

  // Open a split panel (squadron) via context menu and check visible gap + centering inside each card
  await app.rightClick("id:dock-tab-stage");
  await app.waitFor("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.press("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.waitFor("id:dock-tab-squadron");
  await app.wait(80);
  const left = app.layout("id:dock-tab-stage")!;
  const right = app.layout("id:dock-tab-squadron")!;
  const leftPanel = app.layout("id:workbench-left-panel")!;
  const leftCard = app.layout("id:screen-home")!;
  const rightCard = app.layout("id:dock-live-squadron")!;
  const leftErr = Math.abs((left.x + left.width / 2) - (leftCard.x + leftCard.width / 2));
  const rightErr = Math.abs((right.x + right.width / 2) - (rightCard.x + rightCard.width / 2));
  // Outer border-to-border gap: leftCard outer right = leftCard.x + leftCard.width + 1; rightCard outer left = rightCard.x - 1
  const borderToBorderSplitGap = (rightCard.x - 1) - (leftCard.x + leftCard.width + 1);
  const borderToBorderLeftGap = (leftCard.x - 1) - (leftPanel.x + leftPanel.width);
  expect(borderToBorderSplitGap).toBe(8);
  expect(borderToBorderLeftGap).toBe(8);
  expect(leftErr).toBeLessThanOrEqual(1);
  expect(rightErr).toBeLessThanOrEqual(1);

  // Clicking sidebar sessions stacks them as session:<id> tabs beside stage with a divider
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:dock-tab-session:sess-lung-gut-01");
  expect(app.shows("id:dock-tab-session:sess-lung-gut-01-divider")).toBe(true);
  expect(app.shows("id:topbar-toggle-inspector")).toBe(true);

  // Right-click menu on session tab has exactly one 独立窗口打开
  await app.rightClick("id:dock-tab-session:sess-lung-gut-01");
  await app.waitFor("id:dock-tab-menu-session:sess-lung-gut-01-item-rename-sess-lung-gut-01");
  expect(app.count("text:独立窗口打开")).toBe(1);
});
