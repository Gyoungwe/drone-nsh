import { windowSize } from "nsh";
import { palette, TYPOGRAPHY } from "./index";

export const isCompactWidth = (width: number) => width < 800;

export const PAGE = { secondary: 280, sidebar: 248, inspector: 296, scrollBottom: 20, maxWidth: 1440, gap: 14, title: TYPOGRAPHY.fontSize.lg } as const;

export function pageStyle() {
  return {
    flex: 1,
    width: "100%",
    maxWidth: PAGE.maxWidth,
    alignSelf: "center",
    minWidth: 0,
    minHeight: 0,
    padding: isCompactWidth(windowSize().width) ? 12 : 20,
    gap: PAGE.gap,
    backgroundColor: palette().canvas,
  } as const;
}
