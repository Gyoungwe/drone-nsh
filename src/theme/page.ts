import { windowSize } from "nsh";
import { palette, TYPOGRAPHY } from "./index";

export const PAGE = { maxWidth: 1440, gap: 14, title: TYPOGRAPHY.fontSize.lg } as const;

export function pageStyle() {
  return {
    flex: 1,
    width: "100%",
    maxWidth: PAGE.maxWidth,
    alignSelf: "center",
    minWidth: 0,
    minHeight: 0,
    padding: windowSize().width < 800 ? 12 : 20,
    gap: PAGE.gap,
    backgroundColor: palette().canvas,
  } as const;
}
