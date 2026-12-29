import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { UiSidebarRoute } from "../../client/protocol.generated";
import { COMPACT_NAV_ROUTES, NAV_ROUTES, type NavRouteItem, type ShellRoute } from "./nav-routes";

/**
 * TCB hard-locked routes: `home` and `settings` can NEVER be hidden or removed,
 * even if a tampered backend payload includes them in `hiddenRoutes`.
 */
export const LOCKED_SIDEBAR_ROUTES: ReadonlySet<ShellRoute> = new Set<ShellRoute>([
  "home",
  "settings",
]);

/** Routes the user is permitted to hide in L1 customization. */
export const HIDEABLE_SIDEBAR_ROUTES: ReadonlySet<ShellRoute> = new Set<ShellRoute>([
  "slides",
  "squadron",
  "resources",
  "projects",
]);

export function isSidebarRouteLocked(route: ShellRoute): boolean {
  return LOCKED_SIDEBAR_ROUTES.has(route);
}

export function isSidebarRouteHideable(route: ShellRoute): boolean {
  return HIDEABLE_SIDEBAR_ROUTES.has(route) && !LOCKED_SIDEBAR_ROUTES.has(route);
}

export interface SidebarNavOverrideConfig {
  readonly hiddenRoutes?: readonly string[];
  readonly routeOrder?: readonly string[];
}

/**
 * Pure filter + reorder for sidebar nav items with frontend TCB double-defense:
 * - Safe Mode always returns the canonical base routes unmodified.
 * - `home` and `settings` are unconditionally preserved even if listed in `hiddenRoutes`.
 * - Non-hideable core routes (`knowledge`, `literature`) are also preserved.
 */
export function applySidebarNavOverrides<T extends ShellRoute>(
  baseRoutes: readonly NavRouteItem<T>[],
  overrides: SidebarNavOverrideConfig | null | undefined,
  safeMode: boolean,
): readonly NavRouteItem<T>[] {
  if (safeMode || !overrides || typeof overrides !== "object") return baseRoutes;

  const rawHidden = Array.isArray(overrides.hiddenRoutes) ? overrides.hiddenRoutes : [];
  const hidden = new Set<string>(
    rawHidden.filter(
      (id) => typeof id === "string" && !LOCKED_SIDEBAR_ROUTES.has(id as ShellRoute) && HIDEABLE_SIDEBAR_ROUTES.has(id as ShellRoute),
    ),
  );

  const visible = baseRoutes.filter(
    (item) => LOCKED_SIDEBAR_ROUTES.has(item.id) || !hidden.has(item.id),
  );

  const order = Array.isArray(overrides.routeOrder) ? overrides.routeOrder : [];
  if (order.length === 0) return visible;

  const byId = new Map<string, NavRouteItem<T>>();
  for (const item of visible) byId.set(item.id, item);

  const ordered: NavRouteItem<T>[] = [];
  for (const id of order) {
    if (typeof id !== "string" || id === "settings") continue;
    const found = byId.get(id);
    if (found) {
      ordered.push(found);
      byId.delete(id);
    }
  }

  let settingsItem: NavRouteItem<T> | undefined;
  for (const item of visible) {
    if (!byId.has(item.id)) continue;
    if (item.id === "settings") {
      settingsItem = item;
    } else {
      ordered.push(item);
    }
  }
  if (settingsItem) ordered.push(settingsItem);

  return ordered;
}

/** Reactive helper consumed by `SidebarPane` and `SidebarIconRail`. */
export function resolveSidebarNavRoutes(inSheet?: boolean): readonly NavRouteItem<Exclude<ShellRoute, "conversation">>[] {
  const base = inSheet ? COMPACT_NAV_ROUTES : NAV_ROUTES;
  const eff = uiOverridesStore.effective();
  return applySidebarNavOverrides(base, eff.sidebar, uiOverridesStore.safeMode());
}

/** Reorder helper for Settings UI up/down buttons. */
export function moveSidebarRouteInOrder(
  currentOrder: readonly UiSidebarRoute[],
  routeId: UiSidebarRoute,
  direction: -1 | 1,
): readonly UiSidebarRoute[] {
  const list = [...currentOrder];
  const idx = list.indexOf(routeId);
  if (idx < 0) return list;
  const target = idx + direction;
  if (target < 0 || target >= list.length) return list;
  const [moved] = list.splice(idx, 1);
  list.splice(target, 0, moved!);
  return list;
}
