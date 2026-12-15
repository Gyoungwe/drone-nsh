import { Storage } from "nsh";
import type { DockAreaLayout, DockNode, DockPanelOptions } from "nsh/base";
import { PAGE } from "../../theme/page";

export type DockPanelId = "stage" | "inspector" | "literature" | "knowledge" | "terminal";
export type DockPresetId = "minimal" | "paper-reading" | "bio-coding" | "knowledge-dual";

export interface DockPresetMeta {
  readonly id: DockPresetId;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly descZh: string;
  readonly descEn: string;
}

export const DOCK_PRESETS: readonly DockPresetMeta[] = [
  { id: "minimal", labelZh: "默认极简", labelEn: "Minimal Focus", descZh: "单主舞台 + 可收起右检查器", descEn: "Single stage + collapsible inspector" },
  { id: "paper-reading", labelZh: "论文精读", labelEn: "Paper Reading", descZh: "左 55% 文献对照 · 右 45% 科研对话", descEn: "55% Literature · 45% Conversation" },
  { id: "bio-coding", labelZh: "生信写码", labelEn: "Bioinformatics Coding", descZh: "左工作区/代码 · 右对话 · 底终端槽", descEn: "Workspace · Conversation · Bottom Terminal" },
  { id: "knowledge-dual", labelZh: "知识整理", labelEn: "Knowledge Dual", descZh: "左知识笔记 · 右主舞台双栏对照", descEn: "Side-by-side knowledge & stage" },
];

export const DOCK_PANEL_LABELS: Record<DockPanelId, { zh: string; en: string }> = {
  stage: { zh: "主舞台", en: "Stage" },
  inspector: { zh: "检查器", en: "Inspector" },
  literature: { zh: "文献对照", en: "Literature" },
  knowledge: { zh: "知识笔记", en: "Knowledge" },
  terminal: { zh: "终端", en: "Terminal" },
};

export const DOCK_PANEL_OPTIONS: DockPanelOptions[] = [
  { id: "stage", closable: false, zoomable: true, visible: true },
  { id: "inspector", closable: true, zoomable: true, visible: true },
  { id: "literature", closable: true, zoomable: true, visible: true },
  { id: "knowledge", closable: true, zoomable: true, visible: true },
  { id: "terminal", closable: true, zoomable: true, visible: true },
];

export const DOCK_LAYOUT_STORAGE_KEY = "drone.layout.dockState.v1";
export const DEFAULT_TERMINAL_DOCK_HEIGHT = 220;

export interface PersistedDockState {
  readonly version: 1;
  readonly preset: DockPresetId;
  readonly locked: boolean;
  readonly layout: DockAreaLayout;
}

export function isValidDockPreset(value: unknown): value is DockPresetId {
  return value === "minimal" || value === "paper-reading" || value === "bio-coding" || value === "knowledge-dual";
}

function makeTabs(panel: DockPanelId): DockNode {
  return { type: "tabs", panels: [panel], activeIndex: 0 };
}

/** Build one of the 4 official Drone v0.41 research DockArea presets. */
export function buildDockPresetLayout(
  preset: DockPresetId,
  options?: { inspectorOpen?: boolean; rightWidth?: number; terminalOpen?: boolean },
): DockAreaLayout {
  const rightSize = options?.rightWidth ?? PAGE.inspector;
  const rightOpen = options?.inspectorOpen ?? false;
  const terminalOpen = options?.terminalOpen ?? (preset === "bio-coding");

  const bottom = {
    layout: makeTabs("terminal"),
    size: DEFAULT_TERMINAL_DOCK_HEIGHT,
    open: terminalOpen,
    collapsible: true,
  };
  const right = {
    layout: makeTabs("inspector"),
    size: rightSize,
    open: rightOpen,
    collapsible: true,
  };

  if (preset === "paper-reading") {
    return {
      center: { type: "split", axis: "horizontal", children: [makeTabs("literature"), makeTabs("stage")], sizes: [560, null] },
      right,
      bottom,
    };
  }
  if (preset === "bio-coding") {
    return {
      center: { type: "split", axis: "horizontal", children: [makeTabs("inspector"), makeTabs("stage")], sizes: [360, null] },
      bottom,
    };
  }
  if (preset === "knowledge-dual") {
    return {
      center: { type: "split", axis: "horizontal", children: [makeTabs("knowledge"), makeTabs("stage")], sizes: [460, null] },
      right,
      bottom,
    };
  }
  return {
    center: { type: "split", axis: "horizontal", children: [makeTabs("stage")] },
    right,
    bottom,
  };
}

/** Collect all panel IDs inside a DockNode subtree. */
export function collectNodePanels(node: DockNode | undefined | null): string[] {
  if (!node) return [];
  if (node.type === "tabs") return [...node.panels];
  return node.children.flatMap((child) => collectNodePanels(child));
}

/** True when the center area only holds the single primary `stage` panel (hide redundant tab bar). */
export function isSinglePanelMinimalLayout(layout: DockAreaLayout): boolean {
  const centerPanels = collectNodePanels(layout.center);
  return centerPanels.length === 1 && centerPanels[0] === "stage";
}

/** Whether a panel currently exists anywhere in the layout (center or edge docks). */
export function layoutContainsPanel(layout: DockAreaLayout, panelId: DockPanelId): boolean {
  return (
    collectNodePanels(layout.center).includes(panelId) ||
    collectNodePanels(layout.left?.layout).includes(panelId) ||
    collectNodePanels(layout.right?.layout).includes(panelId) ||
    collectNodePanels(layout.bottom?.layout).includes(panelId)
  );
}

/** Toggle or set the bottom Terminal dock open state without disturbing center splits. */
export function toggleBottomTerminalLayout(layout: DockAreaLayout, forceOpen?: boolean): DockAreaLayout {
  const nextOpen = forceOpen !== undefined ? forceOpen : !layout.bottom?.open;
  return {
    ...layout,
    bottom: {
      layout: layout.bottom?.layout ?? makeTabs("terminal"),
      size: layout.bottom?.size ?? DEFAULT_TERMINAL_DOCK_HEIGHT,
      open: nextOpen,
      collapsible: true,
    },
  };
}

/** Update the right inspector dock open state & width while preserving center & bottom layout. */
export function setRightInspectorDockOpen(layout: DockAreaLayout, open: boolean, size?: number): DockAreaLayout {
  if (collectNodePanels(layout.center).includes("inspector") && !layout.right) return layout;
  return {
    ...layout,
    right: {
      layout: layout.right?.layout ?? makeTabs("inspector"),
      size: size ?? layout.right?.size ?? PAGE.inspector,
      open,
      collapsible: true,
    },
  };
}

function removePanelFromNode(node: DockNode, panelId: string): DockNode | null {
  if (node.type === "tabs") {
    const remaining = node.panels.filter((p) => p !== panelId);
    if (remaining.length === 0) return null;
    return { ...node, panels: remaining, activeIndex: Math.min(node.activeIndex ?? 0, remaining.length - 1) };
  }
  const nextChildren = node.children
    .map((child) => removePanelFromNode(child, panelId))
    .filter((child): child is DockNode => child !== null);
  return nextChildren.length === 0 ? null : { ...node, children: nextChildren };
}

/** Remove a torn-out panel (never `stage`) from the main window's DockArea layout. */
export function tearOutPanelFromLayout(layout: DockAreaLayout, panelId: DockPanelId): DockAreaLayout {
  if (panelId === "stage") return layout;
  const nextCenter = removePanelFromNode(layout.center, panelId) ?? {
    type: "split",
    axis: "horizontal",
    children: [makeTabs("stage")],
  };
  const pruneDock = (dock: DockAreaLayout["right"]) => {
    if (!dock) return dock;
    const pruned = removePanelFromNode(dock.layout, panelId);
    return pruned ? { ...dock, layout: pruned } : null;
  };
  return { ...layout, center: nextCenter, right: pruneDock(layout.right), bottom: pruneDock(layout.bottom) };
}

/** Re-dock a previously torn-out panel safely back into the main window's layout. */
export function dockPanelBackIntoLayout(layout: DockAreaLayout, panelId: DockPanelId): DockAreaLayout {
  if (layoutContainsPanel(layout, panelId)) return layout;
  if (panelId === "terminal") return toggleBottomTerminalLayout(layout, true);
  if (panelId === "inspector") return setRightInspectorDockOpen(layout, true);
  const centerNode = layout.center;
  const nextChildren: DockNode[] =
    centerNode.type === "split" && centerNode.axis === "horizontal"
      ? [makeTabs(panelId), ...centerNode.children]
      : [makeTabs(panelId), centerNode];
  return { ...layout, center: { type: "split", axis: "horizontal", children: nextChildren } };
}

/** Reset to the clean default minimal layout (unlocked). */
export function restoreDefaultDockState(inspectorOpen = false): PersistedDockState {
  return {
    version: 1,
    preset: "minimal",
    locked: false,
    layout: buildDockPresetLayout("minimal", { inspectorOpen }),
  };
}

export function serializeDockState(state: PersistedDockState): string {
  return JSON.stringify(state);
}

const VALID_DOCK_PANEL_IDS: ReadonlySet<string> = new Set<DockPanelId>([
  "stage",
  "inspector",
  "literature",
  "knowledge",
  "terminal",
]);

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
      !isValidDockPreset(parsed.preset) ||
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
    return layoutContainsPanel(parsed.layout, "stage") ? (parsed as PersistedDockState) : null;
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
