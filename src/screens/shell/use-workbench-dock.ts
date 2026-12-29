import { cleanup, computed, effect, signal, windowSize } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import { language } from "../../i18n";
import { droneToast } from "../../primitives/ToastHost";
import {
  collectActiveDockPanels,
  computeAdaptiveLayout,
  computeDockRequiredWidth,
  DEFAULT_OUTER_HORIZONTAL_PADDING,
} from "./adaptive-dock-layout";
import {
  addPanelToFreeLayout,
  buildDefaultFreeLayout,
  buildDockPresetPlan,
  collectNodePanels,
  dockPanelBackIntoLayout,
  focusPanelInLayout,
  layoutContainsPanel,
  loadPersistedDockState,
  PANEL_MIN_WIDTHS,
  pruneAndNormalizeDockLayout,
  removePanelFromLayout,
  restoreDefaultDockState,
  savePersistedDockState,
  splitPanelInLayout,
  tearOutPanelFromLayout,
  toggleBottomTerminalLayout,
  type DockPanelId,
} from "./DockLayoutManager";
import { DOCK_GAP, ICON_RAIL_WIDTH } from "./workbench-dock-styles";

export interface UseWorkbenchDockOptions {
  readonly isCompact: () => boolean;
  readonly isMedium?: () => boolean;
  readonly desktopSidebarOpen: () => boolean;
  readonly desktopInspectorOpen: () => boolean;
  readonly leftWidth: () => number;
  readonly rightWidth: () => number;
  readonly terminalOpenProp: () => boolean | undefined;
  readonly onTerminalOpenChange?: (open: boolean) => void;
  readonly onToggleInspector: () => void;
  readonly onCloseInspector: () => void;
  readonly onDockPanelsChange?: (panels: readonly DockPanelId[]) => void;
  readonly onDockPanelWidthsChange?: (widths: Readonly<Partial<Record<DockPanelId, number>>>) => void;
  readonly onSidebarWidthChange?: (width: number) => void;
  readonly onInspectorWidthChange?: (width: number) => void;
  readonly onTearOutPanel?: (panel: DockPanelId, screenPoint: { x: number; y: number } | null) => void;
}

/**
 * Encapsulates free-form DockArea state, persistence, adaptive anti-squeeze convergence,
 * tear-out/re-dock, and panel toggle actions for `WorkbenchShell`.
 */
export function useWorkbenchDock(opts: UseWorkbenchDockOptions) {
  const internalTerminalOpen = signal(false);
  const dockLocked = signal(false);
  const preferredActivePanel = signal<DockPanelId | null>(null);
  const userDockLayout = signal<DockAreaLayout>(buildDefaultFreeLayout());
  let userMutatedDock = false;
  const isZh = () => language() === "zh";

  const isTerminalOpen = () => (opts.terminalOpenProp() !== undefined ? Boolean(opts.terminalOpenProp()) : internalTerminalOpen());
  const syncTerminalOpen = (next: boolean) => {
    if (opts.terminalOpenProp() === undefined) internalTerminalOpen.set(next);
    opts.onTerminalOpenChange?.(next);
  };

  const persistCurrentDock = (layout: DockAreaLayout, locked = dockLocked()) =>
    savePersistedDockState({ version: 1, locked, layout: pruneAndNormalizeDockLayout(layout) });

  effect(() => {
    let disposed = false;
    const timer = setTimeout(() => {
      void loadPersistedDockState().then((saved) => {
        if (disposed || userMutatedDock || !saved || uiOverridesStore.safeMode()) return;
        const savedTermOpen = layoutContainsPanel(saved.layout, "terminal");
        if (opts.terminalOpenProp() === undefined) internalTerminalOpen.set(savedTermOpen);
        else if (savedTermOpen !== opts.terminalOpenProp()) opts.onTerminalOpenChange?.(savedTermOpen);
        dockLocked.set(saved.locked);
        userDockLayout.set(pruneAndNormalizeDockLayout(saved.layout));
      });
    }, 50);
    return () => { disposed = true; clearTimeout(timer); };
  });

  const inspectorDockedInArea = computed(() => layoutContainsPanel(userDockLayout(), "inspector"));

  const adaptive = computed(() =>
    computeAdaptiveLayout({
      windowWidth: windowSize().width || 1280,
      layout: userDockLayout(),
      sidebarOpen: opts.desktopSidebarOpen(),
      sidebarWidth: opts.leftWidth(),
      inspectorOpen: opts.desktopInspectorOpen() && !inspectorDockedInArea(),
      inspectorWidth: opts.rightWidth(),
      preferredActivePanel: preferredActivePanel(),
      iconRailWidth: ICON_RAIL_WIDTH,
      dockGap: DOCK_GAP,
    }),
  );

  const effectiveSidebarOpen = () => adaptive().effectiveSidebarOpen;
  const effectiveInspectorOpen = () => adaptive().effectiveInspectorOpen;
  const effectiveDockLayout = () => adaptive().layout;
  /** Width (pt) the DockArea gets once the sidebar/rail and inspector took theirs. */
  const dockAvailableWidth = () => adaptive().dockAvailableWidth;

  effect(() => opts.onSidebarWidthChange?.(opts.isCompact() ? 0 : opts.isMedium?.() ? ICON_RAIL_WIDTH : (effectiveSidebarOpen() ? opts.leftWidth() : ICON_RAIL_WIDTH)));
  effect(() => opts.onInspectorWidthChange?.(!opts.isCompact() && !opts.isMedium?.() && effectiveInspectorOpen() ? opts.rightWidth() : 0));

  let lastWidthsKey = "";
  effect(() => {
    const widths = adaptive().panelWidths;
    const key = Object.entries(widths).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}:${v}`).join(",");
    if (key !== lastWidthsKey) {
      lastWidthsKey = key;
      opts.onDockPanelWidthsChange?.(widths);
    }
  });

  effect(() => {
    const open = isTerminalOpen();
    const cur = userDockLayout();
    if (layoutContainsPanel(cur, "terminal") !== open) {
      // Menu / ⌘K / status bar / a closed last tab flip the prop; the layout follows and is kept.
      const next = toggleBottomTerminalLayout(cur, open);
      userDockLayout.set(next);
      if (userMutatedDock) persistCurrentDock(next);
    }
  });

  const visibleDockPanels = computed<ReadonlySet<DockPanelId>>(() => {
    if (opts.isCompact() || opts.isMedium?.()) return new Set<DockPanelId>(["stage"]);
    const l = effectiveDockLayout();
    return new Set<DockPanelId>([
      ...collectActiveDockPanels(l.center),
      ...(l.left?.open ? collectActiveDockPanels(l.left.layout) : []),
      ...(l.right?.open ? collectActiveDockPanels(l.right.layout) : []),
      ...(l.bottom?.open ? collectActiveDockPanels(l.bottom.layout) : []),
    ]);
  });

  const openMenuPanels = computed<ReadonlySet<DockPanelId>>(() => {
    const cur = userDockLayout();
    const set = new Set<DockPanelId>(["stage"]);
    for (const p of collectNodePanels(cur.center)) set.add(p as DockPanelId);
    if (cur.left?.open) for (const p of collectNodePanels(cur.left.layout)) set.add(p as DockPanelId);
    if (cur.right?.open) for (const p of collectNodePanels(cur.right.layout)) set.add(p as DockPanelId);
    if (isTerminalOpen()) set.add("terminal");
    if (opts.desktopInspectorOpen() || inspectorDockedInArea()) set.add("inspector");
    return set;
  });

  let lastNotifiedPanelsKey = "";
  effect(() => {
    const arr = Array.from(visibleDockPanels()).sort();
    const key = arr.join(",");
    if (key !== lastNotifiedPanelsKey) {
      lastNotifiedPanelsKey = key;
      opts.onDockPanelsChange?.(arr);
    }
  });

  const toggleTerminal = () => {
    userMutatedDock = true;
    const next = !isTerminalOpen();
    syncTerminalOpen(next);
    const updated = toggleBottomTerminalLayout(userDockLayout(), next);
    userDockLayout.set(updated);
    persistCurrentDock(updated);
  };

  const closeDockPanel = (panelId: DockPanelId) => {
    if (panelId === "stage") return;
    userMutatedDock = true;
    if (panelId === "terminal") syncTerminalOpen(false);
    const next = removePanelFromLayout(userDockLayout(), panelId);
    userDockLayout.set(next);
    if (preferredActivePanel() === panelId) preferredActivePanel.set("stage");
    persistCurrentDock(next);
  };

  const toggleDockPanel = (panelId: DockPanelId) => {
    userMutatedDock = true;
    if (panelId === "stage") {
      preferredActivePanel.set("stage");
      userDockLayout.set(focusPanelInLayout(userDockLayout(), "stage"));
      return;
    }
    if (panelId === "terminal") return toggleTerminal();
    if (panelId === "inspector") {
      if (inspectorDockedInArea()) closeDockPanel("inspector");
      else opts.onToggleInspector();
      return;
    }
    const cur = userDockLayout();
    if (layoutContainsPanel(cur, panelId)) return closeDockPanel(panelId);

    const maxDockWidth = Math.max(0, (windowSize().width || 1280) - DEFAULT_OUTER_HORIZONTAL_PADDING - ICON_RAIL_WIDTH - DOCK_GAP);
    const preferTab = computeDockRequiredWidth(cur, DOCK_GAP) + PANEL_MIN_WIDTHS[panelId] + DOCK_GAP > maxDockWidth;
    const next = addPanelToFreeLayout(cur, panelId, { preferTab });
    preferredActivePanel.set(panelId);
    userDockLayout.set(next);
    persistCurrentDock(next);
    if (preferTab) {
      droneToast.push({
        title: isZh() ? "已以标签页打开面板" : "Opened panel as a tab",
        description: isZh() ? "当前窗口较窄，自动以同组标签页呈现以防止挤压内容。" : "Window is narrow; opened as a tab to avoid squeezing content.",
        tone: "info",
      });
    }
  };

  const splitDockPanel = (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => {
    userMutatedDock = true;
    const cur = userDockLayout();
    const candidates: readonly DockPanelId[] =
      axis === "vertical"
        ? ["terminal", "literature", "knowledge", "inspector"]
        : ["literature", "knowledge", "inspector", "terminal"];
    const nextPanel = candidates.find((p) => !layoutContainsPanel(cur, p)) ?? candidates[0]!;
    if (nextPanel === "terminal") syncTerminalOpen(true);
    const maxDockWidth = Math.max(0, (windowSize().width || 1280) - DEFAULT_OUTER_HORIZONTAL_PADDING - ICON_RAIL_WIDTH - DOCK_GAP);
    const preferTab =
      axis === "horizontal" &&
      computeDockRequiredWidth(cur, DOCK_GAP) + PANEL_MIN_WIDTHS[nextPanel] + DOCK_GAP > maxDockWidth;
    const next = splitPanelInLayout(cur, anchorPanel, nextPanel, axis, { preferTab });
    preferredActivePanel.set(nextPanel);
    userDockLayout.set(next);
    persistCurrentDock(next);
  };

  const handleTearOutPanel = (pid: DockPanelId) => {
    if (pid === "stage") return;
    userMutatedDock = true;
    if (pid === "terminal") syncTerminalOpen(false);
    const next = tearOutPanelFromLayout(userDockLayout(), pid);
    userDockLayout.set(next);
    if (preferredActivePanel() === pid) preferredActivePanel.set("stage");
    persistCurrentDock(next);
    opts.onTearOutPanel?.(pid, null);
    droneToast.push({
      title: isZh() ? "面板已独立打开" : "Panel opened in new window",
      description: isZh() ? "可随时点击按钮将其回流到当前窗口。" : "Click to re-dock back into this window.",
      tone: "info",
      action: {
        label: isZh() ? "回流主窗" : "Re-dock",
        onPress: () => {
          if (pid === "terminal") syncTerminalOpen(true);
          const restored = dockPanelBackIntoLayout(userDockLayout(), pid);
          preferredActivePanel.set(pid);
          userDockLayout.set(restored);
          persistCurrentDock(restored);
        },
      },
    });
  };

  const handleDockLayoutChange = (nextRaw: DockAreaLayout) => {
    userMutatedDock = true;
    const cleaned = pruneAndNormalizeDockLayout(nextRaw);
    const nextTermOpen = layoutContainsPanel(cleaned, "terminal");
    if (nextTermOpen !== isTerminalOpen()) syncTerminalOpen(nextTermOpen);

    const adjs = adaptive().adjustments;
    if (adjs.includes("folded-split-to-tabs") || adjs.includes("folded-edge-dock")) {
      const cur = userDockLayout();
      const prevSet = new Set<string>([
        ...collectNodePanels(cur.center),
        ...(cur.left?.open ? collectNodePanels(cur.left.layout) : []),
        ...(cur.right?.open ? collectNodePanels(cur.right.layout) : []),
        ...(cur.bottom?.open ? collectNodePanels(cur.bottom.layout) : []),
      ]);
      const nextSet = new Set<string>([
        ...collectNodePanels(cleaned.center),
        ...(cleaned.left?.open ? collectNodePanels(cleaned.left.layout) : []),
        ...(cleaned.right?.open ? collectNodePanels(cleaned.right.layout) : []),
        ...(cleaned.bottom?.open ? collectNodePanels(cleaned.bottom.layout) : []),
      ]);
      if (prevSet.size === nextSet.size && [...prevSet].every((p) => nextSet.has(p))) {
        const active = collectActiveDockPanels(cleaned.center)[0] ?? null;
        if (active) preferredActivePanel.set(active);
        return;
      }
      let updated = cur;
      for (const p of prevSet) {
        if (!nextSet.has(p) && p !== "stage") updated = removePanelFromLayout(updated, p as DockPanelId);
      }
      for (const p of nextSet) {
        if (!prevSet.has(p) && p !== "stage") {
          updated = addPanelToFreeLayout(updated, p as DockPanelId, { preferTab: p !== "terminal" });
          preferredActivePanel.set(p as DockPanelId);
        }
      }
      userDockLayout.set(updated);
      persistCurrentDock(updated);
      return;
    }

    userDockLayout.set(cleaned);
    persistCurrentDock(cleaned);
  };

  const toggleDockLocked = () => {
    userMutatedDock = true;
    const next = !dockLocked();
    dockLocked.set(next);
    persistCurrentDock(userDockLayout(), next);
    droneToast.push({
      title: next ? (isZh() ? "已锁定拖拽布局" : "Drag layout locked") : (isZh() ? "已解锁拖拽布局" : "Drag layout unlocked"),
      tone: "info",
      kind: "confirm",
    });
  };

  const restoreDockDefault = () => {
    userMutatedDock = true;
    const fresh = restoreDefaultDockState();
    dockLocked.set(fresh.locked);
    userDockLayout.set(fresh.layout);
    preferredActivePanel.set("stage");
    opts.onCloseInspector();
    syncTerminalOpen(false);
    persistCurrentDock(fresh.layout, fresh.locked);
    droneToast.push({ title: isZh() ? "已重置默认布局" : "Layout reset to default", tone: "success" });
  };

  let lastAppliedPresetSeq = 0;
  let wasInSafeMode = false;
  effect(() => {
    let cancelled = false;
    cleanup(() => { cancelled = true; });
    const inSafe = uiOverridesStore.safeMode();
    if (inSafe && !wasInSafeMode) {
      wasInSafeMode = true;
      queueMicrotask(() => {
        if (cancelled) return;
        userDockLayout.set(buildDefaultFreeLayout());
        preferredActivePanel.set("stage");
        syncTerminalOpen(false);
      });
      return;
    }
    wasInSafeMode = inSafe;
    const req = uiOverridesStore.dockPresetRequest();
    if (!req || req.seq === lastAppliedPresetSeq || inSafe) return;
    lastAppliedPresetSeq = req.seq;
    const customPresets = uiOverridesStore.effective().dock.customPresets;
    queueMicrotask(() => {
      if (cancelled || uiOverridesStore.safeMode()) return;
      userMutatedDock = true;
      const plan = buildDockPresetPlan(req.presetId, customPresets);
      userDockLayout.set(plan.layout);
      preferredActivePanel.set("stage");
      syncTerminalOpen(plan.terminalOpen);
      if (!plan.inspectorOpen && opts.desktopInspectorOpen()) opts.onCloseInspector();
      else if (plan.inspectorOpen && !opts.desktopInspectorOpen()) opts.onToggleInspector();
      persistCurrentDock(plan.layout, dockLocked());
    });
  });

  const hideDockTabBar = () => false;

  return {
    dockLocked,
    isTerminalOpen,
    effectiveSidebarOpen,
    effectiveInspectorOpen,
    effectiveDockLayout,
    dockAvailableWidth,
    visibleDockPanels,
    openMenuPanels,
    hideDockTabBar,
    toggleTerminal,
    closeDockPanel,
    toggleDockPanel,
    splitDockPanel,
    handleTearOutPanel,
    handleDockLayoutChange,
    toggleDockLocked,
    restoreDockDefault,
  };
}
