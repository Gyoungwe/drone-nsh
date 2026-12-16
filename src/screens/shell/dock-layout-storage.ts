import { Storage } from "nsh";
import type { DockAreaLayout, DockNode } from "nsh/base";
import {
  collectDockNodePanels,
  pruneAndNormalizeDockLayout,
  VALID_DOCK_PANEL_IDS,
} from "./dock-layout-prune";

export const DOCK_LAYOUT_STORAGE_KEY = "drone.layout.dockState.v1";

export interface PersistedDockState {
  readonly version: 1;
  readonly locked: boolean;
  readonly layout: DockAreaLayout;
}

export function serializeDockState(state: PersistedDockState): string {
  return JSON.stringify({
    version: 1,
    locked: state.locked,
    layout: pruneAndNormalizeDockLayout(state.layout),
  });
}

function isValidDockNode(node: unknown, depth = 0): node is DockNode {
  if (depth > 16 || !node || typeof node !== "object") return false;
  const n = node as Record<string, unknown>;
  if (n.type === "tabs") {
    if (!Array.isArray(n.panels) || n.panels.length === 0) return false;
    if (!n.panels.every((p) => typeof p === "string" && VALID_DOCK_PANEL_IDS.has(p))) return false;
    if (n.activeIndex !== undefined && (!Number.isInteger(n.activeIndex) || (n.activeIndex as number) < 0)) {
      return false;
    }
    return true;
  }
  if (n.type === "split") {
    if (n.axis !== "horizontal" && n.axis !== "vertical") return false;
    if (!Array.isArray(n.children) || n.children.length === 0) return false;
    if (n.sizes !== undefined) {
      if (
        !Array.isArray(n.sizes) ||
        !n.sizes.every((s) => s === null || (typeof s === "number" && Number.isFinite(s) && s >= 0))
      ) {
        return false;
      }
    }
    return n.children.every((child) => isValidDockNode(child, depth + 1));
  }
  return false;
}

function isValidDockRegion(region: unknown): boolean {
  if (region === undefined || region === null) return true;
  if (typeof region !== "object") return false;
  const r = region as Record<string, unknown>;
  if (!isValidDockNode(r.layout)) return false;
  if (typeof r.open !== "boolean") return false;
  if (typeof r.size !== "number" || !Number.isFinite(r.size) || r.size < 0) return false;
  if (r.collapsible !== undefined && typeof r.collapsible !== "boolean") return false;
  return true;
}

export function deserializeDockState(raw: string | null | undefined): PersistedDockState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedDockState> | null;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      parsed.version !== 1 ||
      typeof parsed.locked !== "boolean" ||
      !parsed.layout ||
      typeof parsed.layout !== "object" ||
      !isValidDockNode(parsed.layout.center) ||
      parsed.layout.center.type !== "split" ||
      !isValidDockRegion(parsed.layout.left) ||
      !isValidDockRegion(parsed.layout.right) ||
      !isValidDockRegion(parsed.layout.bottom)
    ) {
      return null;
    }
    if (!collectDockNodePanels(parsed.layout.center).includes("stage")) {
      return null;
    }
    return {
      version: 1,
      locked: parsed.locked,
      layout: pruneAndNormalizeDockLayout(parsed.layout),
    };
  } catch {
    return null;
  }
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export async function loadPersistedDockState(): Promise<PersistedDockState | null> {
  try {
    return deserializeDockState(await Storage.getItem(DOCK_LAYOUT_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function savePersistedDockState(state: PersistedDockState, options?: { immediate?: boolean }): void {
  const writeNow = () => {
    try {
      void Storage.setItem(DOCK_LAYOUT_STORAGE_KEY, serializeDockState(state)).catch(() => {});
    } catch {
      // Ignore storage errors in headless test environments
    }
  };
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (options?.immediate) {
    writeNow();
    return;
  }
  saveTimer = setTimeout(() => {
    saveTimer = null;
    writeNow();
  }, 250);
}
