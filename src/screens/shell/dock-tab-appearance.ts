import { signal } from "nsh";
import { accentSoft, FONT_SCALE, palette, RADIUS, scaledFontSize, SPACE } from "../../theme";
import { isTerminalPanelKey } from "../terminal/terminal-panes";

export type PaneTabVariant = "capsule" | "dock-single" | "dock-multi";
export type DockTabVariant = Exclude<PaneTabVariant, "capsule">;

export const DOCK_TAB_SINGLE_HEIGHT = 28;
export const DOCK_TAB_MULTI_HEIGHT = 26;
export const DOCK_TAB_RADIUS = RADIUS.control;
export const DOCK_TAB_SINGLE_FONT_PT = FONT_SCALE.sm;
export const DOCK_TAB_MULTI_FONT_PT = FONT_SCALE.xs;
export const DOCK_TAB_SINGLE_MAX_LABEL_WIDTH = 260;
export const DOCK_TAB_MULTI_MAX_LABEL_WIDTH = 180;
export const DOCK_TAB_CLOSE_SLOT_WIDTH = 22;

const DEFAULT_PROJECT_TITLE_SEPARATOR = " · ";
const DEFAULT_SESSION_SUFFIXES: ReadonlySet<string> = new Set(["新研究", "New Study"]);
const NON_PROJECT_PREFIXES: ReadonlySet<string> = new Set(["分叉", "Fork"]);

export interface SplitDockTitle {
  readonly full: string;
  readonly mutedPrefix: string | null;
  readonly body: string;
}

/**
 * Split system-generated project-prefixed default session titles (`"${project} · 新研究"` /
 * `"${project} · New Study"`, emitted by `createSessionInProject`) so Scheme A can softly dim
 * only the auto-generated project prefix. User-renamed titles and fork prefixes stay untouched.
 */
export function splitDefaultProjectPrefix(title: string): SplitDockTitle {
  const sepIndex = title.lastIndexOf(DEFAULT_PROJECT_TITLE_SEPARATOR);
  if (sepIndex <= 0) {
    return { full: title, mutedPrefix: null, body: title };
  }
  const prefixText = title.slice(0, sepIndex);
  const suffix = title.slice(sepIndex + DEFAULT_PROJECT_TITLE_SEPARATOR.length);
  if (
    !prefixText.trim() ||
    NON_PROJECT_PREFIXES.has(prefixText.trim()) ||
    !DEFAULT_SESSION_SUFFIXES.has(suffix)
  ) {
    return { full: title, mutedPrefix: null, body: title };
  }
  return {
    full: title,
    mutedPrefix: title.slice(0, sepIndex + DEFAULT_PROJECT_TITLE_SEPARATOR.length),
    body: suffix,
  };
}

/** Count visible (non-terminal) Dock tabs inside a tab group. */
export function effectiveDockTabCount(groupPanels: readonly string[]): number {
  let count = 0;
  for (const panel of groupPanels) {
    if (!isTerminalPanelKey(panel)) count += 1;
  }
  return count;
}

/** Choose Scheme A single-title vs multi-tab variant strictly by effective group tab count. */
export function resolveDockTabVariant(groupPanels: readonly string[]): DockTabVariant {
  return effectiveDockTabCount(groupPanels) > 1 ? "dock-multi" : "dock-single";
}

const focusedDockPanelKey = signal<string | null>(null);

/** Current last-focused Dock panel key (`null` before any split pane interaction). */
export function getFocusedDockPanelKey(): string | null {
  return focusedDockPanelKey();
}

/** Mark the Dock panel key whose tab group currently holds focus. */
export function setFocusedDockPanelKey(panelKey: string | null): void {
  if (focusedDockPanelKey() !== panelKey) {
    focusedDockPanelKey.set(panelKey);
  }
}

/** Clear focus tracker only if `panelKey` is still the active entry (e.g. panel closed/unmounted). */
export function clearFocusedDockPanelKey(panelKey: string): void {
  if (focusedDockPanelKey() === panelKey) {
    focusedDockPanelKey.set(null);
  }
}

/** Reset Dock focus state for deterministic unit tests. */
export function resetDockPanelFocusForTests(): void {
  focusedDockPanelKey.set(null);
}

/**
 * Determine whether a tab group is currently focused.
 * Falls back to `true` before any explicit split interaction so lone panes never look dimmed.
 */
export function isDockGroupFocused(
  groupPanels: readonly string[],
  explicit?: boolean,
): boolean {
  if (explicit !== undefined) return explicit;
  const focused = focusedDockPanelKey();
  if (!focused) return true;
  return groupPanels.includes(focused);
}

export interface DockTabVisualInput {
  readonly variant: DockTabVariant;
  readonly selected: boolean;
  readonly hovered: boolean;
  readonly groupFocused: boolean;
  readonly accent: boolean;
  readonly closable: boolean;
  readonly hasIcon: boolean;
}

export interface DockTabVisualSpec {
  readonly height: number;
  readonly paddingLeft: number;
  readonly paddingRight: number;
  readonly borderRadius: number;
  readonly borderWidth: number;
  readonly borderColor: string;
  readonly backgroundColor: string;
  readonly inkColor: string;
  readonly mutedPrefixColor: string;
  readonly fontSize: number;
  readonly fontWeight: "400" | "500" | "600";
  readonly prefixFontWeight: "400";
  readonly iconSize: number;
  readonly iconColor: string;
  readonly closeInkColor: string;
  readonly symmetricLeadingSpacer: boolean;
  readonly maxLabelWidth: number;
}

/**
 * Resolve Scheme A visual tokens for Dock tabs using semantic theme tokens only.
 * Shared terminal `capsule` tabs never pass through this helper.
 */
export function resolveDockTabVisual(input: DockTabVisualInput): DockTabVisualSpec {
  const p = palette();
  const { variant, selected, hovered, groupFocused, accent, closable, hasIcon } = input;

  if (variant === "dock-single") {
    const symmetricLeadingSpacer = closable && !hasIcon;
    const backgroundColor = hovered ? p.paperTint : "transparent";
    const inkColor = hovered || groupFocused ? p.ink : p.inkMuted;
    const mutedPrefixColor = groupFocused ? p.inkMuted : p.inkSubtle;
    const iconColor = hovered || groupFocused ? p.inkMuted : p.inkSubtle;
    return {
      height: DOCK_TAB_SINGLE_HEIGHT,
      paddingLeft: symmetricLeadingSpacer ? SPACE.smOptical : SPACE.sm,
      paddingRight: symmetricLeadingSpacer ? SPACE.smOptical : closable ? SPACE.xs : SPACE.sm,
      borderRadius: DOCK_TAB_RADIUS,
      borderWidth: 0,
      borderColor: "transparent",
      backgroundColor,
      inkColor,
      mutedPrefixColor,
      fontSize: scaledFontSize(DOCK_TAB_SINGLE_FONT_PT),
      fontWeight: groupFocused ? "600" : "500",
      prefixFontWeight: "400",
      iconSize: 13,
      iconColor,
      closeInkColor: p.inkSubtle,
      symmetricLeadingSpacer,
      maxLabelWidth: DOCK_TAB_SINGLE_MAX_LABEL_WIDTH,
    };
  }

  let backgroundColor = "transparent";
  let inkColor = p.inkMuted;
  let iconColor = p.inkSubtle;
  let fontWeight: "400" | "500" | "600" = "400";

  if (selected) {
    if (groupFocused) {
      backgroundColor = accent ? accentSoft() : p.surfaceSubtle;
      inkColor = accent ? p.primary : p.ink;
      iconColor = accent ? p.primary : p.ink;
      fontWeight = "600";
    } else {
      backgroundColor = hovered ? p.surfaceSubtle : p.paperTint;
      inkColor = hovered ? p.ink : p.inkMuted;
      iconColor = hovered ? p.inkMuted : p.inkSubtle;
      fontWeight = "500";
    }
  } else if (hovered) {
    backgroundColor = p.paperTint;
    inkColor = p.ink;
    iconColor = p.inkMuted;
  } else if (!groupFocused) {
    inkColor = p.inkSubtle;
    iconColor = p.inkSubtle;
  }

  return {
    height: DOCK_TAB_MULTI_HEIGHT,
    paddingLeft: SPACE.mdOptical,
    paddingRight: closable ? SPACE.xs : SPACE.mdOptical,
    borderRadius: DOCK_TAB_RADIUS,
    borderWidth: 0,
    borderColor: "transparent",
    backgroundColor,
    inkColor,
    mutedPrefixColor: p.inkSubtle,
    fontSize: scaledFontSize(DOCK_TAB_MULTI_FONT_PT),
    fontWeight,
    prefixFontWeight: "400",
    iconSize: 12,
    iconColor,
    closeInkColor: p.inkSubtle,
    symmetricLeadingSpacer: false,
    maxLabelWidth: DOCK_TAB_MULTI_MAX_LABEL_WIDTH,
  };
}
