import { popupTransition } from "../motion/popup";
import { popupPaper } from "../theme/overlay";
import type { TextStyle, ViewStyle } from "nsh";
import { palette, RADIUS, SPACE } from "../theme";

/**
 * One look for every drawn menu (right-click menus, the terminal SSH picker): a solid
 * paper popover card with a 1px hairline, `RADIUS.overlay` corners and rounded hover capsules
 * that share the icon rail's / tab capsules' soft fill. Width hugs the content between
 * `MENU_WIDTH.min` and `MENU_WIDTH.max`; a trailing column (a shortcut hint) is drawn only
 * by items that have one, so short menus carry no empty right-hand band.
 */
export const MENU_WIDTH = { min: 156, max: 260 } as const;

/** Horizontal padding of an item: equal on both sides so the label sits centred in its capsule. */
export const MENU_ITEM_PADDING_X = SPACE.mdOptical;

export function menuPopupStyle(): ViewStyle {
  const p = palette();
  return {
    ...popupPaper(), ...popupTransition(),
    borderColor: p.border,
    borderWidth: 1,
    borderRadius: RADIUS.overlay,
    padding: SPACE.xs,
    minWidth: MENU_WIDTH.min,
    maxWidth: MENU_WIDTH.max,
    alignItems: "stretch",
  };
}

export function menuItemStyle(disabled?: boolean): ViewStyle {
  return {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: SPACE.md,
    minHeight: 28,
    paddingHorizontal: MENU_ITEM_PADDING_X,
    paddingVertical: SPACE.xs,
    borderRadius: RADIUS.tag,
    opacity: disabled ? 0.45 : 1,
  };
}

/** Hover / keyboard-focus capsule: the same soft fill as the icon rail and the tab capsules. */
export function menuItemHoverStyle(): ViewStyle {
  return { backgroundColor: palette().surfaceHover };
}

export function menuSeparatorStyle(): ViewStyle {
  return {
    height: 1,
    backgroundColor: palette().border,
    marginVertical: SPACE.xs,
    marginHorizontal: SPACE.smOptical,
  };
}

export function menuLabelStyle(danger?: boolean, fontSize = 12): TextStyle {
  return {
    flexShrink: 1,
    fontSize,
    fontWeight: "500",
    color: danger ? palette().destructive : palette().ink,
    numberOfLines: 1,
    textOverflow: "ellipsis",
  } as TextStyle;
}

export function menuHintStyle(): TextStyle {
  return { flexShrink: 0, fontSize: 11, color: palette().inkSubtle };
}
