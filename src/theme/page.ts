import { windowSize } from "nsh";
import { isCompactWindow, isExpandedOrLarger, isMediumWindow, SPLIT_PANE_GEOMETRY } from "./breakpoints";
import { palette, TYPOGRAPHY } from "./index";
import { CONTROL_HEIGHT, SPACE } from "./space";

export const isCompactWidth = (width: number) => isCompactWindow(width);
export const isNarrowShellWidth = (width: number) => !isExpandedOrLarger(width);

export const PAGE = {
  secondary: SPLIT_PANE_GEOMETRY.inspector.min,
  sidebar: SPLIT_PANE_GEOMETRY.sidebar.default,
  sidebarMin: SPLIT_PANE_GEOMETRY.sidebar.min,
  sidebarMax: SPLIT_PANE_GEOMETRY.sidebar.max,
  inspector: SPLIT_PANE_GEOMETRY.inspector.default,
  inspectorMin: SPLIT_PANE_GEOMETRY.inspector.min,
  inspectorMax: SPLIT_PANE_GEOMETRY.inspector.max,
  stageMin: SPLIT_PANE_GEOMETRY.stage.min,
  titleBarHeight: CONTROL_HEIGHT.lg,
  scrollBottom: SPACE.xl,
  maxWidth: 1440,
  gap: SPACE.lg,
  get title() {
    return TYPOGRAPHY.fontSize.lg;
  },
} as const;

export function pageStyle() {
  const w = windowSize().width;
  const padding = isCompactWindow(w) ? SPACE.md : isMediumWindow(w) ? SPACE.lg : SPACE.xl;
  return {
    flex: 1,
    width: "100%",
    minWidth: 0,
    minHeight: 0,
    padding,
    gap: PAGE.gap,
    backgroundColor: palette().stageCard,
  } as const;
}
