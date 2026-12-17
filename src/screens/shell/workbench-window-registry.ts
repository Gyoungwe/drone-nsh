import { batch, signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { displays as desktopDisplays, isAvailable as desktopAvailable } from "nsh/desktop";
import { language } from "../../i18n";
import { buildDefaultFreeLayout, DOCK_PANEL_LABELS } from "./DockLayoutManager";
import { firstClassPanelLabel } from "./panel-registry";
import {
  DEFAULT_SECONDARY_WINDOW_SIZE,
  placeNewWindow,
  resolveOutsideDropTarget,
  toDisplayWorkAreas,
  toWindowBounds,
  type DropQuadrant,
  type ScreenPoint,
  type SecondaryWindowId,
  type WindowBounds,
  type WindowId,
} from "./window-drop-geometry";
import { collectLayoutPanelKeys, focusPanelKey, insertPanelKey, removePanelKey } from "./window-layout-ops";
import type {
  DetachedPanelMeta, DropOutcome, FocusRefreshEvent, FocusRevealResult,
  SecondaryWindowRecord, WindowHandle, WorkbenchWindowRegistry, WorkbenchWindowRegistryOptions,
} from "./workbench-window-types";

/** Single authoritative multi-window workbench state machine (Item #519, Orca #63447). */
export type {
  DetachedPanelMeta, DockablePanelKey, DropOutcome, DropQuadrant, FocusRefreshEvent,
  FocusRevealResult, ScreenPoint, SecondaryWindowId, SecondaryWindowRecord, WindowBounds,
  WindowHandle, WindowId, WindowSize, WorkbenchWindowRegistry, WorkbenchWindowRegistryOptions,
} from "./workbench-window-types";

export const STAGE_PANEL_KEY = "stage";
const DEFAULT_RELOCATION_GRACE_MS = 1500;

export function defaultPanelTitle(key: string): string {
  const zh = language() === "zh";
  const label = (DOCK_PANEL_LABELS as Record<string, { zh: string; en: string } | undefined>)[key];
  if (label) return zh ? label.zh : label.en;
  if (key.startsWith("session:")) return zh ? "会话" : "Session";
  return firstClassPanelLabel(key, zh) ?? key;
}

/** Natural re-dock quadrant when none is given (mirrors `addPanelToFreeLayout` sides). */
export function defaultDockBackQuadrant(key: string): DropQuadrant {
  if (key === "terminal") return "bottom";
  if (key === "inspector") return "right";
  return "left";
}

export function createWorkbenchWindowRegistry(options: WorkbenchWindowRegistryOptions = {}): WorkbenchWindowRegistry {
  const clock = options.now ?? (() => Date.now());
  const graceMs = options.relocationGraceMs ?? DEFAULT_RELOCATION_GRACE_MS;
  const secondarySize = options.defaultSecondarySize ?? DEFAULT_SECONDARY_WINDOW_SIZE;
  const titleOf = (key: string) => metaStore().get(key)?.title ?? options.titleFor?.(key) ?? defaultPanelTitle(key);

  const mainLayout = signal<DockAreaLayout>(options.initialMainLayout ?? buildDefaultFreeLayout());
  const windows = signal<readonly SecondaryWindowRecord[]>([]);
  const boundsMap = signal<ReadonlyMap<WindowId, WindowBounds>>(new Map());
  const focusTimes = signal<ReadonlyMap<WindowId, number>>(new Map([["main", 0]]));
  const metaStore = signal<ReadonlyMap<string, DetachedPanelMeta>>(new Map());
  const dirty = signal<ReadonlySet<string>>(new Set());
  const relocating = signal<ReadonlySet<string>>(new Set());
  const dragging = signal(false);
  const refs = new Map<WindowId, WindowHandle>();
  const relocationTimers = new Map<string, number>();
  const refreshListeners = new Set<(event: FocusRefreshEvent) => void>();
  let windowSeq = 0;
  let lastStamp = 0;

  const stamp = () => (lastStamp = Math.max(clock(), lastStamp + 1));
  const findWindow = (id: WindowId) => windows().find((w) => w.id === id) ?? null;
  const layoutOf = (id: WindowId): DockAreaLayout | null => (id === "main" ? mainLayout() : findWindow(id)?.layout ?? null);

  const panelOwnerMap = (): ReadonlyMap<string, WindowId> => {
    const owners = new Map<string, WindowId>();
    for (const key of collectLayoutPanelKeys(mainLayout())) if (!owners.has(key)) owners.set(key, "main");
    for (const win of windows()) for (const key of collectLayoutPanelKeys(win.layout)) if (!owners.has(key)) owners.set(key, win.id);
    return owners;
  };
  const ownerOf = (key: string) => panelOwnerMap().get(key) ?? null;

  const updateSet = (sig: typeof dirty, key: string, present: boolean) => {
    if (sig().has(key) === present) return;
    const next = new Set(sig());
    if (present) next.add(key);
    else next.delete(key);
    sig.set(next);
  };

  const buildRecord = (base: Omit<SecondaryWindowRecord, "title" | "metaByPanel">): SecondaryWindowRecord => {
    const keys = collectLayoutPanelKeys(base.layout);
    const metaByPanel: Record<string, DetachedPanelMeta> = {};
    for (const key of keys) {
      const meta = metaStore().get(key);
      if (meta) metaByPanel[key] = meta;
    }
    const head = keys[0] ? titleOf(keys[0]) : "";
    return { ...base, title: keys.length > 1 ? `${head} +${keys.length - 1}` : head, metaByPanel };
  };

  const dropWindowState = (id: WindowId) => {
    refs.delete(id);
    if (boundsMap().has(id)) {
      const next = new Map(boundsMap());
      next.delete(id);
      boundsMap.set(next);
    }
    if (focusTimes().has(id)) {
      const next = new Map(focusTimes());
      next.delete(id);
      focusTimes.set(next);
    }
  };

  /** Forget meta / dirty flags of panels that no longer live in any window. */
  const forgetOrphans = (keys: readonly string[]) => {
    const owners = panelOwnerMap();
    const orphaned = keys.filter((k) => !owners.has(k));
    if (orphaned.length === 0) return;
    const meta = new Map(metaStore());
    const flags = new Set(dirty());
    for (const key of orphaned) {
      meta.delete(key);
      flags.delete(key);
    }
    metaStore.set(meta);
    dirty.set(flags);
  };

  /** Write a window's layout; a secondary window with no panels left is destroyed. */
  const writeLayout = (id: WindowId, layout: DockAreaLayout | null) => {
    if (id === "main") {
      mainLayout.set(layout ?? buildDefaultFreeLayout());
      return;
    }
    const current = findWindow(id);
    if (!current) return;
    if (!layout || collectLayoutPanelKeys(layout).length === 0) {
      windows.set(windows().filter((w) => w.id !== id));
      dropWindowState(id);
      return;
    }
    windows.set(windows().map((w) => (w.id === id ? buildRecord({ ...w, layout }) : w)));
  };

  const markRelocating = (key: string) => {
    updateSet(relocating, key, true);
    const prev = relocationTimers.get(key);
    if (prev !== undefined) clearTimeout(prev);
    relocationTimers.set(key, setTimeout(() => finishRelocation(key), graceMs));
  };
  const finishRelocation = (key: string) => {
    const timer = relocationTimers.get(key);
    if (timer !== undefined) clearTimeout(timer);
    relocationTimers.delete(key);
    updateSet(relocating, key, false);
  };

  const emitRefresh = (event: FocusRefreshEvent) => {
    for (const listener of [...refreshListeners]) {
      try {
        listener(event);
      } catch {
        /* isolate listener failures */
      }
    }
  };

  const touchFocus = (id: WindowId) => {
    const next = new Map(focusTimes());
    next.set(id, stamp());
    focusTimes.set(next);
  };

  const storeMeta = (key: string, meta: DetachedPanelMeta | undefined) => {
    if (!meta) return;
    const next = new Map(metaStore());
    next.set(key, { ...next.get(key), ...meta });
    metaStore.set(next);
  };

  /** Remove `key` from its current owner (stage never leaves main). Returns the previous owner. */
  const detachFromOwner = (key: string): WindowId | null => {
    const owner = ownerOf(key);
    if (!owner) return null;
    const layout = layoutOf(owner);
    if (layout) writeLayout(owner, removePanelKey(layout, key));
    return owner;
  };

  const movePanelToWindow = (key: string, target: WindowId, quadrant?: DropQuadrant, meta?: DetachedPanelMeta): boolean => {
    if (key === STAGE_PANEL_KEY && target !== "main") return false;
    if (target !== "main" && !findWindow(target)) return false;
    const q = quadrant ?? (target === "main" ? defaultDockBackQuadrant(key) : "center");
    batch(() => {
      storeMeta(key, meta);
      const source = ownerOf(key);
      if (source !== target) {
        if (source) markRelocating(key);
        detachFromOwner(key);
      }
      const targetLayout = layoutOf(target);
      if (target === "main" || targetLayout) writeLayout(target, insertPanelKey(targetLayout, key, q));
      touchFocus(target);
      if (source && source !== "main" && target === "main") emitRefresh({ windowId: "main", reason: "dock-back", panels: [key] });
    });
    refs.get(target)?.focus();
    return true;
  };

  const openPanelInSecondaryWindow = (key: string, meta?: DetachedPanelMeta, screenPoint?: ScreenPoint | null) => {
    if (key === STAGE_PANEL_KEY) return null;
    const owner = ownerOf(key);
    if (owner && owner !== "main") {
      storeMeta(key, meta);
      focusOrRevealPanel(key);
      return owner as SecondaryWindowId;
    }
    const placement = placeNewWindow(screenPoint, secondarySize, options.displays?.() ?? []);
    const id: SecondaryWindowId = `sec-${++windowSeq}`;
    batch(() => {
      storeMeta(key, meta);
      if (owner) {
        markRelocating(key);
        detachFromOwner(key);
      }
      const record = buildRecord({ id, layout: insertPanelKey(null, key, "center"), defaultPosition: placement.position, defaultSize: placement.size });
      windows.set([...windows(), record]);
      touchFocus(id);
    });
    return id;
  };

  const dropPanelOutside = (source: WindowId, key: string, screenPoint: ScreenPoint | null | undefined): DropOutcome => {
    if (key === STAGE_PANEL_KEY) return { kind: "rejected" };
    const owner = ownerOf(key);
    if (owner && owner !== source) return { kind: "rejected" };
    const target = resolveOutsideDropTarget(screenPoint, source, boundsMap(), zOrder(), {
      size: secondarySize,
      displays: options.displays?.() ?? [],
    });
    if (target.kind === "dock-into-window") {
      const ok = movePanelToWindow(key, target.targetWindowId, target.quadrant);
      return ok ? { kind: "docked", targetWindowId: target.targetWindowId, quadrant: target.quadrant } : { kind: "rejected" };
    }
    const sourceLayout = source === "main" ? null : layoutOf(source);
    if (sourceLayout && collectLayoutPanelKeys(sourceLayout).length === 1) {
      // Sole panel of a secondary window dragged onto bare desktop: move the window itself.
      if (target.position !== "center") refs.get(source)?.setBounds?.({ origin: target.position });
      return { kind: "new-window", targetWindowId: source };
    }
    const placed = openPanelInSecondaryWindow(key, undefined, screenPoint);
    return placed ? { kind: "new-window", targetWindowId: placed } : { kind: "rejected" };
  };

  const closeSecondaryWindow = (id: WindowId, opts?: { force?: boolean }) => {
    const win = findWindow(id);
    if (!win) return { closed: false, dirtyPanels: [] as string[] };
    const pending = dirtyPanelsInWindow(id);
    if (pending.length > 0 && !opts?.force) return { closed: false, dirtyPanels: pending };
    const keys = collectLayoutPanelKeys(win.layout);
    batch(() => {
      for (const key of keys) finishRelocation(key);
      writeLayout(id, null);
      forgetOrphans(keys);
    });
    return { closed: true, dirtyPanels: pending };
  };

  const dirtyPanelsInWindow = (id: WindowId) => {
    const keys = collectLayoutPanelKeys(layoutOf(id));
    return keys.filter((k) => dirty().has(k));
  };

  const focusOrRevealPanel = (key: string, opts?: { meta?: DetachedPanelMeta; openInMain?: (key: string) => void }): FocusRevealResult => {
    const owner = ownerOf(key);
    batch(() => storeMeta(key, opts?.meta));
    if (owner) {
      batch(() => {
        writeLayout(owner, focusPanelKey(layoutOf(owner)!, key));
        touchFocus(owner);
      });
      refs.get(owner)?.focus();
      return owner === "main" ? "focused-main" : "focused-secondary";
    }
    if (opts?.openInMain) opts.openInMain(key);
    else writeLayout("main", insertPanelKey(mainLayout(), key, defaultDockBackQuadrant(key)));
    refs.get("main")?.focus();
    return "opened-main";
  };

  /** Strip keys a stale DockArea report still lists but another window now owns (anti double-mount). */
  const sanitizeIncoming = (id: WindowId, layout: DockAreaLayout): DockAreaLayout | null => {
    const owners = panelOwnerMap();
    let next: DockAreaLayout | null = layout;
    for (const key of collectLayoutPanelKeys(layout)) {
      const owner = owners.get(key);
      if (next && owner && owner !== id) next = removePanelKey(next, key);
    }
    return next;
  };

  const syncLayout = (id: WindowId, layout: DockAreaLayout) => {
    const before = collectLayoutPanelKeys(layoutOf(id));
    batch(() => {
      writeLayout(id, sanitizeIncoming(id, layout));
      forgetOrphans(before.filter((k) => !relocating().has(k)));
    });
  };

  function zOrder(): readonly WindowId[] {
    const ids: WindowId[] = ["main", ...windows().map((w) => w.id)];
    const times = focusTimes();
    return ids
      .map((id, index) => ({ id, index, t: times.get(id) ?? 0 }))
      .sort((a, b) => b.t - a.t || b.index - a.index)
      .map((entry) => entry.id);
  }

  return {
    mainLayout: () => mainLayout(),
    secondaryWindows: () => windows(),
    secondaryWindow: (id) => findWindow(id),
    panelOwnerMap,
    ownerOf,
    metaFor: (key) => metaStore().get(key) ?? null,
    windowBoundsMap: () => boundsMap(),
    zOrder,
    lastFocusedAt: (id) => focusTimes().get(id) ?? 0,
    windowRef: (id) => refs.get(id) ?? null,
    dirtyPanels: () => dirty(),
    isPanelDirty: (key) => dirty().has(key),
    dirtyPanelsInWindow,
    isPanelRelocating: (key) => relocating().has(key),
    finishRelocation,
    isDockDragging: () => dragging(),
    setMainLayout: (layout) => syncLayout("main", layout),
    setSecondaryLayout: (id, layout) => {
      if (id !== "main" && findWindow(id)) syncLayout(id, layout);
    },
    updateWindowBounds: (id, bounds) => {
      if (id !== "main" && !findWindow(id)) return;
      const flat = toWindowBounds(bounds);
      if (![flat.x, flat.y, flat.width, flat.height].every(Number.isFinite)) return;
      const next = new Map(boundsMap());
      next.set(id, flat);
      boundsMap.set(next);
    },
    registerWindowRef: (id, ref) => {
      if (ref) refs.set(id, ref);
      else refs.delete(id);
    },
    markWindowFocused: (id, focused) => {
      if (!focused || (id !== "main" && !findWindow(id))) return;
      touchFocus(id);
      emitRefresh({ windowId: id, reason: "focus", panels: collectLayoutPanelKeys(layoutOf(id)) });
    },
    onFocusRefresh: (listener) => {
      refreshListeners.add(listener);
      return () => refreshListeners.delete(listener);
    },
    dropPanelOutside,
    dockPanelBackToMain: (source, key, quadrant) => ownerOf(key) === source && source !== "main" && movePanelToWindow(key, "main", quadrant),
    openPanelInSecondaryWindow,
    movePanelToWindow,
    closeSecondaryWindow,
    closePanel: (key) => {
      if (key === STAGE_PANEL_KEY) return;
      batch(() => {
        finishRelocation(key);
        detachFromOwner(key);
        forgetOrphans([key]);
      });
    },
    focusOrRevealPanel,
    setPanelDirty: (key, value) => updateSet(dirty, key, value),
    setDockDragging: (value) => dragging.set(value),
  };
}

function readDesktopDisplays() {
  if (!desktopAvailable) return [];
  try {
    return toDisplayWorkAreas(desktopDisplays());
  } catch {
    return [];
  }
}

/** App-wide singleton consumed by the main shell, secondary window host and terminal panel. */
export const workbenchWindowRegistry: WorkbenchWindowRegistry = createWorkbenchWindowRegistry({
  displays: readDesktopDisplays,
});
