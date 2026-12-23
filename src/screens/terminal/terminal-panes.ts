import { batch, signal, untracked, type JSX } from "nsh";
import type { DockAreaLayout, DockNode } from "nsh/base";
import type { SplitEdgeZone } from "../shell/session-split-drag";
import { insertPanelKey, layoutHasPanelKey, mergePanelKeyIntoPane } from "../shell/window-layout-ops";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import { terminalControllerRegistry, type TerminalControllerRegistry } from "./terminal-controller-registry";
import { createTerminalTabController, type TerminalTabController, type TransferableTerminalTab } from "./terminal-tab-controller";

/**
 * Terminal panes (Item #544 round 6): the docked `terminal` panel plus any number of split-off
 * `terminal:<n>` registry panels. Each pane owns its own controller (independent PTYs / SSH), renders
 * the same single-row tab strip in its DockArea tab bar, and folds away when its last tab closes.
 */
export function isTerminalPanelKey(key: string): boolean {
  return key === "terminal" || key.startsWith("terminal:");
}

const strips = signal<ReadonlyMap<string, () => JSX.Element>>(new Map());

/** A mounted terminal pane publishes its tab strip so the DockArea tab bar shows it as the pane's only row. */
export function registerTerminalStrip(panelKey: string, render: () => JSX.Element): () => void {
  // Called from effects: read untracked so registering never subscribes the caller to the registry.
  strips.set(new Map(untracked(strips)).set(panelKey, render));
  return () => {
    const current = untracked(strips);
    if (current.get(panelKey) !== render) return;
    const next = new Map(current);
    next.delete(panelKey);
    strips.set(next);
  };
}

export function terminalStripFor(panelKey: string): (() => JSX.Element) | undefined {
  return strips().get(panelKey);
}

let paneSeq = 0;
export function nextTerminalPaneKey(): string {
  paneSeq += 1;
  return `terminal:${Date.now().toString(36)}${paneSeq}`;
}

/** Split the pane holding `anchor` in two, `key` taking its right or lower half (works in any dock). */
export function splitPanelKeyBeside(layout: DockAreaLayout, anchor: string, key: string, side: "right" | "bottom"): DockAreaLayout | null {
  let done = false;
  const walk = (node: DockNode): DockNode => {
    if (done) return node;
    if (node.type === "tabs") {
      if (!node.panels.includes(anchor)) return node;
      done = true;
      return { type: "split", axis: side === "right" ? "horizontal" : "vertical", children: [node, { type: "tabs", panels: [key], activeIndex: 0 }] };
    }
    const children = node.children.map(walk);
    return done ? { ...node, children } : node;
  };
  const next: DockAreaLayout = { ...layout, center: walk(layout.center) };
  for (const edge of ["left", "right", "bottom"] as const) {
    const region = layout[edge];
    if (region && !done) next[edge] = { ...region, layout: walk(region.layout), open: true };
  }
  return done ? next : null;
}

export interface TerminalPaneDeps {
  readonly registry?: WorkbenchWindowRegistry;
  readonly controllers?: TerminalControllerRegistry;
}

/** Seed a fresh pane controller before its view mounts (it then shows these tabs instead of a new shell). */
function seedPane(key: string, seed: (ctrl: TerminalTabController) => void, controllers: TerminalControllerRegistry): void {
  const { controller } = controllers.acquire(key, () => createTerminalTabController());
  seed(controller);
}

/** Right-click "split right / down": a new independent terminal pane beside `sourceKey`. */
export function splitTerminalPane(
  sourceKey: string,
  side: "right" | "bottom",
  seed: (ctrl: TerminalTabController) => void,
  deps: TerminalPaneDeps = {},
): string | null {
  const registry = deps.registry ?? workbenchWindowRegistry;
  const key = nextTerminalPaneKey();
  const layout = registry.mainLayout();
  const next = layoutHasPanelKey(layout, sourceKey) ? splitPanelKeyBeside(layout, sourceKey, key, side) : null;
  seedPane(key, seed, deps.controllers ?? terminalControllerRegistry);
  registry.setMainLayout(next ?? insertPanelKey(layout, key, side));
  return key;
}

/** Drag payload id of a terminal tab (rides the session split drag so the same previews show). */
export const TERMINAL_DRAG_TOKEN = "@terminal-tab:";

export function terminalDragId(paneKey: string, tabId: string): string {
  return `${TERMINAL_DRAG_TOKEN}${paneKey}|${tabId}`;
}

export function parseTerminalDragId(id: string): { readonly paneKey: string; readonly tabId: string } | null {
  if (!id.startsWith(TERMINAL_DRAG_TOKEN)) return null;
  const [paneKey, tabId] = id.slice(TERMINAL_DRAG_TOKEN.length).split("|");
  return paneKey && tabId ? { paneKey, tabId } : null;
}

/** Lift a dragged tab out of its pane (the PTY keeps running) or `null` when it is gone. */
function liftTab(dragId: string, controllers: TerminalControllerRegistry): TransferableTerminalTab | null {
  const parsed = parseTerminalDragId(dragId);
  if (!parsed) return null;
  const ctrl = controllers.get(parsed.paneKey) ?? controllers.get(controllers.resolveActiveKey(parsed.paneKey));
  return ctrl?.extractTab(parsed.tabId) ?? null;
}

/** A terminal tab dropped on a window edge: it moves (live) into a new pane on that side. */
export function dropTerminalTabAtEdge(dragId: string, edge: SplitEdgeZone, deps: TerminalPaneDeps = {}): boolean {
  const registry = deps.registry ?? workbenchWindowRegistry;
  const controllers = deps.controllers ?? terminalControllerRegistry;
  const moved = liftTab(dragId, controllers);
  if (!moved) return false;
  const key = nextTerminalPaneKey();
  batch(() => {
    seedPane(key, (ctrl) => ctrl.adoptTab(moved), controllers);
    registry.setMainLayout(insertPanelKey(registry.mainLayout(), key, edge));
  });
  return true;
}

/** A terminal tab dropped on a pane: it joins that pane (its own tab strip if a terminal, else a new tab there). */
export function mergeTerminalTabIntoPane(dragId: string, anchor: string, deps: TerminalPaneDeps = {}): boolean {
  const registry = deps.registry ?? workbenchWindowRegistry;
  const controllers = deps.controllers ?? terminalControllerRegistry;
  const parsed = parseTerminalDragId(dragId);
  if (!parsed || parsed.paneKey === anchor || parsed.paneKey === controllers.resolveActiveKey(anchor)) return false;
  const target = isTerminalPanelKey(anchor)
    ? controllers.get(controllers.resolveActiveKey(anchor)) ?? controllers.get(anchor)
    : null;
  const moved = liftTab(dragId, controllers);
  if (!moved) return false;
  if (target) {
    target.adoptTab(moved);
    return true;
  }
  const key = nextTerminalPaneKey();
  batch(() => {
    seedPane(key, (ctrl) => ctrl.adoptTab(moved), controllers);
    const layout = registry.mainLayout();
    registry.setMainLayout(mergePanelKeyIntoPane(layout, anchor, key) ?? insertPanelKey(layout, key, "bottom"));
  });
  return true;
}
