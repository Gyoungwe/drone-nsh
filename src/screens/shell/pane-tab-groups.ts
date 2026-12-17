import type { DockAreaLayout, DockNode } from "nsh/base";
import type { UiIconName } from "../../primitives";

/**
 * Pane tab bar grouping (Item #544 round 4, 7b): function-page tabs (settings, home, literature,
 * knowledge, terminal, swarm…) sit in a left group with a small icon, conversation tabs (`session:*`,
 * and `stage` while it shows a conversation) in a right group, a 1px divider between the two.
 */

const ROUTE_ICONS: Readonly<Record<string, UiIconName>> = {
  home: "home",
  projects: "folder",
  knowledge: "layers",
  literature: "book-open",
  squadron: "bot",
  resources: "package",
  settings: "settings",
};

/** A conversation tab: a docked live session, or the stage while the route is a conversation. */
export function isSessionTabKey(key: string, route: string): boolean {
  return key.startsWith("session:") || (key === "stage" && route === "conversation");
}

/** Icon of a function-page tab: the stage shows its route's page; other panels keep their own. */
export function functionTabIcon(key: string, route: string, panelIcon: UiIconName): UiIconName | undefined {
  if (isSessionTabKey(key, route)) return undefined;
  return key === "stage" ? ROUTE_ICONS[route] ?? panelIcon : panelIcon;
}

/** Whether the tab at `index` starts the conversation group right after a function-page tab. */
export function dividerBeforeTab(panels: readonly string[], index: number, route: string): boolean {
  if (index <= 0 || index >= panels.length) return false;
  return isSessionTabKey(panels[index]!, route) && !isSessionTabKey(panels[index - 1]!, route);
}

function orderNode(node: DockNode, route: string): DockNode {
  if (node.type === "split") {
    const children = node.children.map((c) => orderNode(c, route));
    return children.every((c, i) => c === node.children[i]) ? node : { ...node, children };
  }
  const fn = node.panels.filter((p) => !isSessionTabKey(p, route));
  const sess = node.panels.filter((p) => isSessionTabKey(p, route));
  const panels = [...fn, ...sess];
  if (panels.every((p, i) => p === node.panels[i])) return node;
  const active = node.panels[Math.min(Math.max(0, node.activeIndex ?? 0), node.panels.length - 1)];
  return { ...node, panels, activeIndex: Math.max(0, active ? panels.indexOf(active) : 0) };
}

/** Put function-page tabs before conversation tabs in every tab group, keeping each displayed tab. */
export function orderFunctionTabsFirst(layout: DockAreaLayout, route: string): DockAreaLayout {
  const center = orderNode(layout.center, route);
  let changed = center !== layout.center;
  const next: DockAreaLayout = { ...layout, center };
  for (const edge of ["left", "right", "bottom"] as const) {
    const region = layout[edge];
    if (!region) continue;
    const ordered = orderNode(region.layout, route);
    if (ordered !== region.layout) {
      changed = true;
      next[edge] = { ...region, layout: ordered };
    }
  }
  return changed ? next : layout;
}

/** The panels of the tab group holding `key` (in tab order), or `[]`. */
export function groupPanelsOf(layout: DockAreaLayout, key: string): readonly string[] {
  const walk = (node: DockNode | null | undefined): readonly string[] | null => {
    if (!node) return null;
    if (node.type === "tabs") return node.panels.includes(key) ? node.panels : null;
    for (const c of node.children) {
      const found = walk(c);
      if (found) return found;
    }
    return null;
  };
  return walk(layout.center) ?? walk(layout.left?.layout) ?? walk(layout.right?.layout) ?? walk(layout.bottom?.layout) ?? [];
}
