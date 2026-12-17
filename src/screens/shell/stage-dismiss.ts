import { effect, signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { collectLayoutPanelKeys, collectNodePanelKeys, removeFromNode } from "./window-layout-ops";

/**
 * 首页 / main-route tab closing (Item #544 round 7): every center tab is a first-class panel, so the
 * `stage` tab may close as soon as the center holds any other tab (a terminal pane, a session pane,
 * a registry panel…). It is only hidden — the dock model keeps it — so its empty pane folds away and
 * the rest fills the center ("terminal only"). It comes back on any navigation (sidebar route,
 * session pick), and by itself whenever it would be the center's last tab (never an empty shell).
 */
const dismissed = signal(false);

/** Panel keys of the center area other than `stage`. */
export function centerKeysBesideStage(layout: DockAreaLayout): string[] {
  return collectNodePanelKeys(layout.center).filter((k) => k !== "stage");
}

/** The `stage` tab can close: the center has at least one other tab. */
export function canCloseStage(layout: DockAreaLayout): boolean {
  return collectNodePanelKeys(layout.center).includes("stage") && centerKeysBesideStage(layout).length > 0;
}

/** The layout without `stage` (its group / split collapses); unchanged when `stage` would be the last tab. */
export function hideStageFromLayout(layout: DockAreaLayout): DockAreaLayout {
  if (!canCloseStage(layout)) return layout;
  const center = removeFromNode(layout.center, "stage");
  if (!center) return layout;
  return { ...layout, center: center.type === "split" ? center : { type: "split", axis: "horizontal", children: [center] } };
}

export function isStageDismissed(): boolean {
  return dismissed();
}

/** Close the `stage` tab when allowed; returns whether it closed. */
export function dismissStage(layout: DockAreaLayout): boolean {
  if (!canCloseStage(layout)) return false;
  dismissed.set(true);
  return true;
}

export function restoreStage(): void {
  if (dismissed()) dismissed.set(false);
}

/**
 * Re-attach the hidden `stage` tab when DockArea reports a layout edit while `stage` is dismissed
 * (resizing splits, reordering tabs…). Wrapping `layout.center` as the second child of a horizontal
 * split is the exact inverse of `hideStageFromLayout`, preserving every existing split size.
 */
export function preserveHiddenStage(layout: DockAreaLayout): DockAreaLayout {
  if (collectLayoutPanelKeys(layout).includes("stage")) return layout;
  return {
    ...layout,
    center: {
      type: "split",
      axis: "horizontal",
      children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }, layout.center],
    },
  };
}

/** What the main DockArea renders: `stage` hidden while dismissed (and something else fills the center). */
export function withStageVisibility(layout: DockAreaLayout): DockAreaLayout {
  return dismissed() ? hideStageFromLayout(layout) : preserveHiddenStage(layout);
}

/**
 * Re-arm `stage` whenever nothing else is left in the center (so a later split does not hide it),
 * and on every route change (⌘1…, the sidebar, deep links): navigating always shows the page.
 */
export function bindStageAutoRestore(layout: () => DockAreaLayout, route: () => string): void {
  effect(() => {
    if (dismissed() && centerKeysBesideStage(layout()).length === 0) dismissed.set(false);
  });
  let lastRoute: string | null = null;
  effect(() => {
    const next = route();
    if (lastRoute !== null && next !== lastRoute) restoreStage();
    lastRoute = next;
  });
}
