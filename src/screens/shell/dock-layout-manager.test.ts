import { Storage } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { expect, test } from "nsh/test";
import {
  addPanelToFreeLayout,
  buildDefaultFreeLayout,
  collectNodePanels,
  deserializeDockState,
  DOCK_LAYOUT_STORAGE_KEY,
  dockPanelBackIntoLayout,
  focusPanelInLayout,
  FREE_WORKBENCH_PANELS,
  isSinglePanelMinimalLayout,
  layoutContainsPanel,
  loadPersistedDockState,
  pruneAndNormalizeDockLayout,
  removePanelFromLayout,
  restoreDefaultDockState,
  savePersistedDockState,
  serializeDockState,
  splitPanelInLayout,
  tearOutPanelFromLayout,
  toggleBottomTerminalLayout,
  togglePanelInFreeLayout,
} from "./DockLayoutManager";
import { buildDockContextMenuGroups } from "./WorkbenchDockParts";

test("buildDefaultFreeLayout creates a clean single-stage layout with zero ghost edge docks", () => {
  const layout = buildDefaultFreeLayout();
  expect(isSinglePanelMinimalLayout(layout)).toBe(true);
  expect(collectNodePanels(layout.center)).toEqual(["stage"]);
  expect(layout.left).toBeUndefined();
  expect(layout.right).toBeUndefined();
  expect(layout.bottom).toBeUndefined();
  expect(FREE_WORKBENCH_PANELS.map((p) => p.id)).toEqual([
    "literature",
    "knowledge",
    "terminal",
    "inspector",
  ]);
  // Ensure awkward internal names like "主舞台" never appear in user-facing labels
  for (const p of FREE_WORKBENCH_PANELS) {
    expect(p.labelZh).not.toContain("主舞台");
    expect(p.labelEn).not.toContain("Stage");
  }
});

test("splitPanelInLayout supports IDE-style split right and split down, and ContextMenu exposes split/layout actions without zoom chrome", () => {
  const base = buildDefaultFreeLayout();
  const splitRight = splitPanelInLayout(base, "stage", "literature", "horizontal");
  expect(collectNodePanels(splitRight.center)).toEqual(["stage", "literature"]);
  if (splitRight.center.type === "split") {
    expect(splitRight.center.axis).toBe("horizontal");
    expect(splitRight.center.sizes).toBeUndefined();
  }

  const splitDown = splitPanelInLayout(base, "stage", "terminal", "vertical");
  expect(collectNodePanels(splitDown.center)).toEqual(["stage", "terminal"]);
  if (splitDown.center.type === "split") {
    expect(splitDown.center.axis).toBe("vertical");
  }

  const groups = buildDockContextMenuGroups("literature", {
    openPanels: new Set(["stage", "literature"]),
    locked: false,
    isZh: true,
    onSplitPanel: () => {},
    onTogglePanel: () => {},
    onTearOutPanel: () => {},
    onClosePanel: () => {},
    onToggleLocked: () => {},
    onResetLayout: () => {},
  });
  const allLabels = groups.flat().map((item) => item.label);
  expect(allLabels).toContain("向右分屏");
  expect(allLabels).toContain("向下分屏");
  expect(allLabels).toContain("独立窗口打开");
  expect(allLabels).toContain("锁定拖拽布局");
  expect(allLabels).toContain("重置默认布局");
  expect(allLabels).toContain("关闭当前面板");
  expect(allLabels.some((l) => l.includes("主舞台") || l.includes("聚焦") || l.includes("放大"))).toBe(false);
});

test("free panel add, remove, toggle, tear-out, and re-dock never leave empty groups or stale sizes", () => {
  let layout = buildDefaultFreeLayout();

  // Add literature freely (no hardcoded fixed pixel sizes)
  layout = addPanelToFreeLayout(layout, "literature");
  expect(isSinglePanelMinimalLayout(layout)).toBe(false);
  expect(collectNodePanels(layout.center)).toEqual(["literature", "stage"]);
  expect(layout.center.type).toBe("split");
  if (layout.center.type === "split") {
    expect(layout.center.sizes).toBeUndefined();
  }

  // Toggle terminal bottom dock on/off
  layout = toggleBottomTerminalLayout(layout);
  expect(layout.bottom?.open).toBe(true);
  expect(layoutContainsPanel(layout, "terminal")).toBe(true);

  // Stage can never be removed or torn out
  const stageProtected = tearOutPanelFromLayout(layout, "stage");
  expect(layoutContainsPanel(stageProtected, "stage")).toBe(true);

  // Tear out literature -> center collapses back to single flexible stage with zero empty slots
  const torn = tearOutPanelFromLayout(layout, "literature");
  expect(layoutContainsPanel(torn, "literature")).toBe(false);
  expect(isSinglePanelMinimalLayout(torn)).toBe(true);
  if (torn.center.type === "split") {
    expect(torn.center.children.length).toBe(1);
    expect(torn.center.sizes).toBeUndefined();
  }

  // Re-dock literature in tab mode when viewport is narrow
  const tabbed = dockPanelBackIntoLayout(torn, "literature", { preferTab: true });
  expect(layoutContainsPanel(tabbed, "literature")).toBe(true);
  if (tabbed.center.type === "split" && tabbed.center.children[0]?.type === "tabs") {
    expect(tabbed.center.children[0].panels).toEqual(["stage", "literature"]);
    expect(tabbed.center.children[0].activeIndex).toBe(1);
  }

  // Focus stage inside the tab group
  const focused = focusPanelInLayout(tabbed, "stage");
  if (focused.center.type === "split" && focused.center.children[0]?.type === "tabs") {
    expect(focused.center.children[0].activeIndex).toBe(0);
  }

  // Toggle knowledge on then off
  const addedKb = togglePanelInFreeLayout(focused, "knowledge");
  expect(addedKb.added).toBe(true);
  expect(layoutContainsPanel(addedKb.layout, "knowledge")).toBe(true);
  const removedKb = togglePanelInFreeLayout(addedKb.layout, "knowledge");
  expect(removedKb.added).toBe(false);
  expect(layoutContainsPanel(removedKb.layout, "knowledge")).toBe(false);
});

test("pruneAndNormalizeDockLayout eliminates empty groups, nested splits, duplicate panels, stale fixed sizes, and closed ghost right docks", () => {
  const dirty: DockAreaLayout = {
    center: {
      type: "split",
      axis: "horizontal",
      sizes: [560, 300, 420],
      children: [
        { type: "tabs", panels: [], activeIndex: 0 },
        {
          type: "split",
          axis: "horizontal",
          sizes: [260, 260],
          children: [
            { type: "tabs", panels: ["literature", "literature"], activeIndex: 5 },
            { type: "split", axis: "vertical", children: [{ type: "tabs", panels: [] }] },
          ],
        },
        { type: "tabs", panels: ["stage"], activeIndex: 0 },
      ],
    },
    // Ghost closed right inspector dock that previously caused blank columns
    right: {
      layout: { type: "tabs", panels: ["inspector"], activeIndex: 0 },
      size: 296,
      open: false,
      collapsible: true,
    },
  };

  const cleaned = pruneAndNormalizeDockLayout(dirty);
  expect(cleaned.right).toBeUndefined();
  expect(collectNodePanels(cleaned.center)).toEqual(["literature", "stage"]);
  expect(cleaned.center.type).toBe("split");
  if (cleaned.center.type === "split") {
    expect(cleaned.center.children.length).toBe(2);
    // At least one child must be unconstrained flex (`null`) so total width fills 100%
    expect(cleaned.center.sizes?.some((s) => s === null)).toBe(true);
  }

  // Removing literature from a sized split strips stale fixed sizes completely
  const afterRemove = removePanelFromLayout(cleaned, "literature");
  expect(collectNodePanels(afterRemove.center)).toEqual(["stage"]);
  if (afterRemove.center.type === "split") {
    expect(afterRemove.center.children.length).toBe(1);
    expect(afterRemove.center.sizes).toBeUndefined();
  }

  // Stage displaced into an edge dock is always normalized back into center and survives persistence round-trip
  const displacedStage: DockAreaLayout = {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["literature"], activeIndex: 0 }] },
    left: { layout: { type: "tabs", panels: ["stage"], activeIndex: 0 }, size: 280, open: true, collapsible: true },
  };
  const normalizedDisplaced = pruneAndNormalizeDockLayout(displacedStage);
  expect(collectNodePanels(normalizedDisplaced.center)).toContain("stage");
  expect(normalizedDisplaced.left).toBeUndefined();
  expect(deserializeDockState(serializeDockState({ version: 1, locked: false, layout: displacedStage }))).not.toBeNull();
});

test("DockLayoutManager persists free layout & locked state, migrates legacy v1 payloads, and rejects corrupted payloads", async () => {
  const layout = toggleBottomTerminalLayout(addPanelToFreeLayout(buildDefaultFreeLayout(), "literature"), true);
  const state = {
    version: 1 as const,
    locked: true,
    layout,
  };

  const raw = serializeDockState(state);
  const parsed = deserializeDockState(raw);
  expect(parsed).toEqual(state);
  expect(deserializeDockState("invalid-json")).toBeNull();

  // Backward compatibility: legacy v1 payload with `preset` and closed `right` dock is accepted & cleaned
  const legacyRaw = JSON.stringify({
    version: 1,
    preset: "paper-reading",
    locked: false,
    layout: {
      center: {
        type: "split",
        axis: "horizontal",
        children: [
          { type: "tabs", panels: ["literature"], activeIndex: 0 },
          { type: "tabs", panels: ["stage"], activeIndex: 0 },
        ],
        sizes: [560, null],
      },
      right: { layout: { type: "tabs", panels: ["inspector"], activeIndex: 0 }, size: 296, open: false, collapsible: true },
    },
  });
  const migrated = deserializeDockState(legacyRaw);
  expect(migrated).not.toBeNull();
  expect(migrated?.layout.right).toBeUndefined();
  expect(collectNodePanels(migrated?.layout.center)).toEqual(["literature", "stage"]);

  savePersistedDockState(state, { immediate: true });
  await new Promise((r) => setTimeout(r, 15));
  expect(await Storage.getItem(DOCK_LAYOUT_STORAGE_KEY)).toBe(raw);

  const loaded = await loadPersistedDockState();
  expect(loaded?.locked).toBe(true);
  expect(loaded?.layout.bottom?.open).toBe(true);

  const restored = restoreDefaultDockState();
  expect(restored.locked).toBe(false);
  expect(isSinglePanelMinimalLayout(restored.layout)).toBe(true);

  const validCenter = { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] };
  const badPayloads = [
    "null",
    "{}",
    JSON.stringify({ version: 2, locked: false, layout: { center: validCenter } }),
    JSON.stringify({ version: 1, locked: false, layout: { center: { type: "tabs", panels: ["stage"] } } }),
    JSON.stringify({ version: 1, locked: false, layout: { center: validCenter, bottom: { layout: null, open: true, size: 220 } } }),
    JSON.stringify({ version: 1, locked: false, layout: { center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage", "evil"] }] } } }),
    JSON.stringify({ version: 1, locked: false, layout: { center: validCenter, right: { layout: { type: "tabs", panels: ["inspector"] }, open: true, size: -10 } } }),
  ];
  for (const bad of badPayloads) {
    expect(deserializeDockState(bad)).toBeNull();
  }
});
