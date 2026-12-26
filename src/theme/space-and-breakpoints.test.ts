import { expect, test } from "nsh/test";
import {
  CARBON_DENSITY,
  CONTROL_HEIGHT,
  isCompactWindow,
  isExpandedOrLarger,
  isLargeOrLarger,
  isMediumWindow,
  resolveWindowSizeClass,
  SPACE,
  SPLIT_PANE_GEOMETRY,
  WINDOW_BREAKPOINTS,
} from "./index";

test("resolveWindowSizeClass covers all M3 5-tier boundary values and NaN", () => {
  const cases: ReadonlyArray<readonly [number, string]> = [
    [Number.NaN, "compact"],
    [-10, "compact"],
    [0, "compact"],
    [390, "compact"],
    [599, "compact"],
    [600, "medium"],
    [768, "medium"],
    [839, "medium"],
    [840, "expanded"],
    [1080, "expanded"],
    [1199, "expanded"],
    [1200, "large"],
    [1440, "large"],
    [1599, "large"],
    [1600, "extraLarge"],
  ];

  for (const [width, expected] of cases) {
    expect(resolveWindowSizeClass(width)).toBe(expected);
  }
});

test("window size predicate helpers match M3 thresholds", () => {
  expect(isCompactWindow(0)).toBe(true);
  expect(isCompactWindow(599)).toBe(true);
  expect(isCompactWindow(Number.NaN)).toBe(true);
  expect(isCompactWindow(600)).toBe(false);

  expect(isMediumWindow(599)).toBe(false);
  expect(isMediumWindow(600)).toBe(true);
  expect(isMediumWindow(768)).toBe(true);
  expect(isMediumWindow(839)).toBe(true);
  expect(isMediumWindow(840)).toBe(false);

  expect(isExpandedOrLarger(Number.NaN)).toBe(false);
  expect(isExpandedOrLarger(839)).toBe(false);
  expect(isExpandedOrLarger(840)).toBe(true);
  expect(isExpandedOrLarger(1080)).toBe(true);
  expect(isExpandedOrLarger(1600)).toBe(true);

  expect(isLargeOrLarger(Number.NaN)).toBe(false);
  expect(isLargeOrLarger(1199)).toBe(false);
  expect(isLargeOrLarger(1200)).toBe(true);
  expect(isLargeOrLarger(1440)).toBe(true);
  expect(isLargeOrLarger(1600)).toBe(true);
});

test("WINDOW_BREAKPOINTS and SPLIT_PANE_GEOMETRY maintain contiguous and clamped invariants", () => {
  expect(WINDOW_BREAKPOINTS.compactMax + 1).toBe(WINDOW_BREAKPOINTS.mediumMin);
  expect(WINDOW_BREAKPOINTS.mediumMax + 1).toBe(WINDOW_BREAKPOINTS.expandedMin);
  expect(WINDOW_BREAKPOINTS.expandedMax + 1).toBe(WINDOW_BREAKPOINTS.largeMin);
  expect(WINDOW_BREAKPOINTS.largeMax + 1).toBe(WINDOW_BREAKPOINTS.extraLargeMin);

  expect(SPLIT_PANE_GEOMETRY.sidebar.min).toBe(240);
  expect(SPLIT_PANE_GEOMETRY.sidebar.default).toBe(256);
  expect(SPLIT_PANE_GEOMETRY.sidebar.max).toBe(340);
  expect(SPLIT_PANE_GEOMETRY.sidebar.rail).toBe(52);
  expect(SPLIT_PANE_GEOMETRY.stage.min).toBe(360);
  expect(SPLIT_PANE_GEOMETRY.stage.dockMin).toBe(420);
  expect(SPLIT_PANE_GEOMETRY.inspector.min).toBe(280);
  expect(SPLIT_PANE_GEOMETRY.inspector.default).toBe(296);
  expect(SPLIT_PANE_GEOMETRY.inspector.max).toBe(620);
  expect(SPLIT_PANE_GEOMETRY.statusBar.height).toBe(28);
});

test("SPACE, CONTROL_HEIGHT, and CARBON_DENSITY obey 4px grid invariants", () => {
  const opticalAllowed = new Set<number>([2, 6, 10]);
  const spaceValues = Object.values(SPACE);
  for (const val of spaceValues) {
    const valid = val % 4 === 0 || opticalAllowed.has(val);
    expect(valid).toBe(true);
  }
  expect(SPACE).toEqual({
    none: 0,
    xxs: 2,
    xs: 4,
    smOptical: 6,
    sm: 8,
    mdOptical: 10,
    md: 12,
    lg: 16,
    xl: 20,
    xxl: 24,
    xxxl: 32,
    section: 40,
  });

  const heightValues = Object.values(CONTROL_HEIGHT);
  for (let i = 0; i < heightValues.length; i++) {
    expect(heightValues[i] % 4).toBe(0);
    if (i > 0) {
      expect(heightValues[i]).toBeGreaterThan(heightValues[i - 1]);
    }
  }
  expect(CONTROL_HEIGHT.touch).toBe(44);

  for (const spec of Object.values(CARBON_DENSITY)) {
    expect(spec.row % 4).toBe(0);
    expect(spec.header % 4).toBe(0);
    expect(spec.toolbar % 4).toBe(0);
  }
  expect(CARBON_DENSITY.compact).toEqual({ row: 28, header: 28, toolbar: 32 });
  expect(CARBON_DENSITY.short).toEqual({ row: 36, header: 32, toolbar: 36 });
  expect(CARBON_DENSITY.medium).toEqual({ row: 48, header: 36, toolbar: 40 });
  expect(CARBON_DENSITY.tall).toEqual({ row: 64, header: 36, toolbar: 40 });
});
