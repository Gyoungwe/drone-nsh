/**
 * Material Design 3 5-tier Window Size Classes and Apple HIG desktop 3-pane
 * Split View geometry.
 *
 * Source of truth: `DESIGN.md` §3.1 & §3.2.
 */

/** Material Design 3 Window Size Class thresholds (in pt/dp). */
export const WINDOW_BREAKPOINTS = {
  compactMax: 599,
  mediumMin: 600,
  mediumMax: 839,
  expandedMin: 840,
  expandedMax: 1199,
  largeMin: 1200,
  largeMax: 1599,
  extraLargeMin: 1600,
} as const;

export type WindowSizeClass = "compact" | "medium" | "expanded" | "large" | "extraLarge";

/**
 * Resolve a window width into one of the 5 M3 Window Size Classes.
 * Non-finite or negative widths safely degrade to `"compact"`.
 */
export function resolveWindowSizeClass(width: number): WindowSizeClass {
  if (!Number.isFinite(width) || width < WINDOW_BREAKPOINTS.mediumMin) {
    return "compact";
  }
  if (width < WINDOW_BREAKPOINTS.expandedMin) {
    return "medium";
  }
  if (width < WINDOW_BREAKPOINTS.largeMin) {
    return "expanded";
  }
  if (width < WINDOW_BREAKPOINTS.extraLargeMin) {
    return "large";
  }
  return "extraLarge";
}

export function isCompactWindow(width: number): boolean {
  return resolveWindowSizeClass(width) === "compact";
}

export function isMediumWindow(width: number): boolean {
  return resolveWindowSizeClass(width) === "medium";
}

export function isExpandedOrLarger(width: number): boolean {
  return Number.isFinite(width) && width >= WINDOW_BREAKPOINTS.expandedMin;
}

export function isLargeOrLarger(width: number): boolean {
  return Number.isFinite(width) && width >= WINDOW_BREAKPOINTS.largeMin;
}

/** Apple HIG 3-pane desktop Split View and StatusBar geometry (in pt). */
export const SPLIT_PANE_GEOMETRY = {
  sidebar: {
    default: 256,
    min: 240,
    max: 340,
    rail: 52,
  },
  stage: {
    min: 360,
    dockMin: 420,
  },
  inspector: {
    default: 296,
    min: 280,
    max: 620,
  },
  statusBar: {
    height: 28,
  },
} as const;

/** Sub-stage layout thresholds used by multi-pane workbench screens (in pt). */
export const STAGE_BREAKPOINTS = {
  compactStageMax: 620,
  twoColumnMin: 720,
  threeColumnMin: 1080,
} as const;
