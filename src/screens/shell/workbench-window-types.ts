import type { DockAreaLayout } from "nsh/base";
import type { DockPanelId } from "./adaptive-dock-layout";
import type {
  DisplayWorkArea,
  DropQuadrant,
  NshBoundsLike,
  ScreenPoint,
  SecondaryWindowId,
  WindowBounds,
  WindowId,
  WindowSize,
} from "./window-drop-geometry";

/** Public contract of the multi-window workbench registry (Item #519); see `workbench-window-registry.ts`. */
export type { DropQuadrant, ScreenPoint, SecondaryWindowId, WindowBounds, WindowId, WindowSize };
export type DockablePanelKey = DockPanelId | `session:${string}`;

export interface DetachedPanelMeta {
  readonly title?: string;
  readonly paperId?: string;
  readonly notePath?: string;
  readonly sessionId?: string;
}

export interface SecondaryWindowRecord {
  readonly id: SecondaryWindowId;
  readonly title: string;
  readonly layout: DockAreaLayout;
  readonly defaultPosition: ScreenPoint | "center";
  readonly defaultSize: WindowSize;
  readonly metaByPanel: Readonly<Record<string, DetachedPanelMeta>>;
}

/** Subset of nsh/desktop `WindowRef` the registry needs (a real `WindowRef` is assignable). */
export interface WindowHandle {
  focus(): void;
  close?(): void;
  setBounds?(bounds: { origin?: Partial<ScreenPoint>; size?: Partial<WindowSize>; animated?: boolean }): void;
}

export interface DropOutcome {
  readonly kind: "rejected" | "new-window" | "docked";
  readonly targetWindowId?: WindowId;
  readonly quadrant?: DropQuadrant;
}

export type FocusRevealResult = "focused-secondary" | "focused-main" | "opened-main";

export interface FocusRefreshEvent {
  readonly windowId: WindowId;
  readonly reason: "focus" | "dock-back";
  readonly panels: readonly string[];
}

export interface WorkbenchWindowRegistry {
  mainLayout(): DockAreaLayout;
  secondaryWindows(): readonly SecondaryWindowRecord[];
  secondaryWindow(id: WindowId): SecondaryWindowRecord | null;
  panelOwnerMap(): ReadonlyMap<string, WindowId>;
  ownerOf(key: string): WindowId | null;
  metaFor(key: string): DetachedPanelMeta | null;
  windowBoundsMap(): ReadonlyMap<WindowId, WindowBounds>;
  zOrder(): readonly WindowId[];
  lastFocusedAt(id: WindowId): number;
  windowRef(id: WindowId): WindowHandle | null;
  dirtyPanels(): ReadonlySet<string>;
  isPanelDirty(key: string): boolean;
  dirtyPanelsInWindow(id: WindowId): string[];
  isPanelRelocating(key: string): boolean;
  finishRelocation(key: string): void;
  isDockDragging(): boolean;
  setMainLayout(layout: DockAreaLayout): void;
  setSecondaryLayout(id: WindowId, layout: DockAreaLayout): void;
  updateWindowBounds(id: WindowId, bounds: WindowBounds | NshBoundsLike): void;
  registerWindowRef(id: WindowId, ref: WindowHandle | null): void;
  markWindowFocused(id: WindowId, focused: boolean): void;
  onFocusRefresh(listener: (event: FocusRefreshEvent) => void): () => void;
  dropPanelOutside(source: WindowId, key: string, screenPoint: ScreenPoint | null | undefined): DropOutcome;
  dockPanelBackToMain(source: WindowId, key: string, quadrant?: DropQuadrant): boolean;
  openPanelInSecondaryWindow(key: string, meta?: DetachedPanelMeta, screenPoint?: ScreenPoint | null): SecondaryWindowId | null;
  movePanelToWindow(key: string, target: WindowId, quadrant?: DropQuadrant, meta?: DetachedPanelMeta): boolean;
  closeSecondaryWindow(id: WindowId, opts?: { force?: boolean }): { readonly closed: boolean; readonly dirtyPanels: readonly string[] };
  closePanel(key: string): void;
  focusOrRevealPanel(key: string, opts?: { meta?: DetachedPanelMeta; openInMain?: (key: string) => void }): FocusRevealResult;
  setPanelDirty(key: string, dirty: boolean): void;
  setDockDragging(dragging: boolean): void;
}

export interface WorkbenchWindowRegistryOptions {
  readonly initialMainLayout?: DockAreaLayout;
  readonly displays?: () => readonly DisplayWorkArea[];
  readonly defaultSecondarySize?: WindowSize;
  readonly now?: () => number;
  readonly relocationGraceMs?: number;
  readonly titleFor?: (key: string) => string;
}
