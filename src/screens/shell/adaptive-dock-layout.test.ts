import type { DockAreaLayout } from "nsh/base";
import { expect, test } from "nsh/test";
import {
  computeAdaptiveLayout,
  normalizePanelWeights,
  PANEL_MIN_WIDTHS,
} from "./adaptive-dock-layout";
import { addPanelToFreeLayout, buildDefaultFreeLayout, collectNodePanels } from "./DockLayoutManager";

test("normalizePanelWeights always produces strictly positive weights summing to 1", () => {
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;
  const w1 = normalizePanelWeights([3, 1]);
  expect(close(w1[0]!, 0.75)).toBe(true);
  expect(close(w1[1]!, 0.25)).toBe(true);
  expect(close(w1.reduce((a, b) => a + b, 0), 1)).toBe(true);

  const w2 = normalizePanelWeights([0, -5, Number.NaN]);
  expect(w2.length).toBe(3);
  expect(w2.every((v) => v > 0)).toBe(true);
  expect(close(w2.reduce((a, b) => a + b, 0), 1)).toBe(true);

  const w3 = normalizePanelWeights([400, 0, 200]);
  expect(w3.every((v) => v > 0)).toBe(true);
  expect(close(w3.reduce((a, b) => a + b, 0), 1)).toBe(true);

  expect(normalizePanelWeights([99])).toEqual([1]);
  expect(normalizePanelWeights([])).toEqual([]);
});

test("computeAdaptiveLayout keeps all panels side-by-side on wide windows and respects every minWidth", () => {
  const splitLayout = addPanelToFreeLayout(buildDefaultFreeLayout(), "literature");
  const result = computeAdaptiveLayout({
    windowWidth: 1680,
    layout: splitLayout,
    sidebarOpen: true,
    sidebarWidth: 248,
    inspectorOpen: true,
    inspectorWidth: 296,
  });

  expect(result.effectiveSidebarOpen).toBe(true);
  expect(result.effectiveInspectorOpen).toBe(true);
  expect(result.adjustments).toEqual([]);
  expect(result.panelWidths.literature!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.literature);
  expect(result.panelWidths.stage!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.stage);
  expect(result.splitPanels.has("literature")).toBe(true);
  expect(result.splitPanels.has("stage")).toBe(true);
});

test("computeAdaptiveLayout converges by priority: collapse inspector -> collapse sidebar to 52px rail -> fold splits to tabs", () => {
  const splitLayout = addPanelToFreeLayout(buildDefaultFreeLayout(), "literature");
  // Required center min width = 520 (literature) + 420 (stage) + 8 (gap) = 948px

  // Step 1: 1280px window with sidebar (248) + inspector (296) -> dock width would be 704 < 948.
  // Collapsing inspector yields 1280 - 16 - 248 - 8 = 1008 >= 948 -> ONLY inspector collapses!
  const step1 = computeAdaptiveLayout({
    windowWidth: 1280,
    layout: splitLayout,
    sidebarOpen: true,
    sidebarWidth: 248,
    inspectorOpen: true,
    inspectorWidth: 296,
  });
  expect(step1.effectiveInspectorOpen).toBe(false);
  expect(step1.effectiveSidebarOpen).toBe(true);
  expect(step1.adjustments).toContain("collapsed-inspector");
  expect(step1.adjustments).not.toContain("collapsed-sidebar-to-rail");
  expect(step1.adjustments).not.toContain("folded-split-to-tabs");
  expect(step1.panelWidths.literature!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.literature);
  expect(step1.panelWidths.stage!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.stage);

  // Step 2: 1080px window with sidebar (248) + inspector (296) -> even without inspector, 1080 - 16 - 248 - 8 = 808 < 948.
  // Collapsing sidebar to 52px icon rail yields 1080 - 16 - 52 - 8 = 1004 >= 948 -> side-by-side split stays intact!
  const step2 = computeAdaptiveLayout({
    windowWidth: 1080,
    layout: splitLayout,
    sidebarOpen: true,
    sidebarWidth: 248,
    inspectorOpen: true,
    inspectorWidth: 296,
  });
  expect(step2.effectiveInspectorOpen).toBe(false);
  expect(step2.effectiveSidebarOpen).toBe(false);
  expect(step2.adjustments).toContain("collapsed-inspector");
  expect(step2.adjustments).toContain("collapsed-sidebar-to-rail");
  expect(step2.adjustments).not.toContain("folded-split-to-tabs");
  expect(step2.panelWidths.literature!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.literature);
  expect(step2.panelWidths.stage!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.stage);

  // Step 3: 920px window -> even with 52px rail, 920 - 16 - 52 - 8 = 844 < 948.
  // Gracefully folds [literature, stage] into a single switchable Tab group so neither is crushed!
  const step3 = computeAdaptiveLayout({
    windowWidth: 920,
    layout: splitLayout,
    sidebarOpen: true,
    sidebarWidth: 248,
    inspectorOpen: true,
    inspectorWidth: 296,
    preferredActivePanel: "literature",
  });
  expect(step3.effectiveInspectorOpen).toBe(false);
  expect(step3.effectiveSidebarOpen).toBe(false);
  expect(step3.adjustments).toContain("folded-split-to-tabs");
  expect(step3.layout.center.type).toBe("split");
  if (step3.layout.center.type === "split") {
    expect(step3.layout.center.children.length).toBe(1);
    const group = step3.layout.center.children[0];
    expect(group?.type).toBe("tabs");
    if (group?.type === "tabs") {
      expect(group.panels).toContain("literature");
      expect(group.panels).toContain("stage");
      expect(group.panels[group.activeIndex ?? 0]).toBe("literature");
    }
  }
  // Both tabbed panels get full 844px width (well above 520px and 420px)
  expect(step3.panelWidths.literature!).toBe(844);
  expect(step3.panelWidths.stage!).toBe(844);
  expect(step3.splitPanels.size).toBe(0);

  // Expanding window back to 1680px with the original userDockLayout restores the split non-destructively
  const expandedBack = computeAdaptiveLayout({
    windowWidth: 1680,
    layout: splitLayout,
    sidebarOpen: true,
    sidebarWidth: 248,
    inspectorOpen: true,
    inspectorWidth: 296,
  });
  expect(expandedBack.effectiveSidebarOpen).toBe(true);
  expect(expandedBack.effectiveInspectorOpen).toBe(true);
  expect(expandedBack.adjustments).toEqual([]);
  expect(collectNodePanels(expandedBack.layout.center)).toEqual(["literature", "stage"]);
});

test("computeAdaptiveLayout rebalances aggressive fixed pixel split sizes so no panel is squeezed below minWidth", () => {
  const aggressiveLayout: DockAreaLayout = {
    center: {
      type: "split",
      axis: "horizontal",
      sizes: [850, null],
      children: [
        { type: "tabs", panels: ["literature"], activeIndex: 0 },
        { type: "tabs", panels: ["stage"], activeIndex: 0 },
      ],
    },
  };

  // Dock available = 1100 - 16 - 52 - 8 = 1024px. If literature took 850px, stage would be crushed to 166px (< 420px)!
  const result = computeAdaptiveLayout({
    windowWidth: 1100,
    layout: aggressiveLayout,
    sidebarOpen: false,
    sidebarWidth: 248,
    inspectorOpen: false,
    inspectorWidth: 296,
  });

  expect(result.adjustments).toContain("rebalanced-sizes");
  expect(result.panelWidths.literature!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.literature);
  expect(result.panelWidths.stage!).toBeGreaterThanOrEqual(PANEL_MIN_WIDTHS.stage);
  expect(result.panelWidths.literature! + result.panelWidths.stage! + 8).toBe(result.dockAvailableWidth);

  // Non-finite windowWidth falls back cleanly without propagating NaN
  const nanResult = computeAdaptiveLayout({
    windowWidth: Number.NaN,
    layout: aggressiveLayout,
    sidebarOpen: false,
    sidebarWidth: 248,
    inspectorOpen: false,
    inspectorWidth: 296,
  });
  expect(Number.isFinite(nanResult.dockAvailableWidth)).toBe(true);
  expect(nanResult.dockAvailableWidth).toBeGreaterThan(0);
});
