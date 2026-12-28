import { effect, signal, Text, View, type JSX } from "nsh";
import { type DockAreaLayout, type DockTab } from "nsh/base";
import { motionTransition } from "../../motion";
import { ContextMenu, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { palette, scaledFontSize, terminalTheme } from "../../theme";
import { resolveDockPanelDisplay } from "./DockDragPreview";
import { DOCK_PANEL_LABELS, FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";
import { FIRST_CLASS_PANELS } from "./panel-registry";
import { MergeDropPreview, SplitDropPreview } from "./SplitDropPreview";
import { computeCenterPaneRects, type PaneRect } from "./pane-rects";
import {
  clearFocusedDockPanelKey,
  isDockGroupFocused,
  resolveDockTabVariant,
  setFocusedDockPanelKey,
} from "./dock-tab-appearance";
import { dividerBeforeTab, functionTabIcon, isSessionTabKey } from "./pane-tab-groups";
import { resolveSessionDisplayActivity, useSessionActivity } from "../../app/session-activity-store";
import { PaneTabCapsule } from "./PaneTabCapsule";
import { sessionForPanel, buildMergedDockTabMenuGroups } from "./session-tab-menu";
import {
  activeSessionMergeTarget,
  activeSessionSplitDrag,
  activeSessionSplitEdge,
  consumeSessionMergeDrop,
  consumeSessionSplitDrop,
  registerSessionMergeDropHandler,
  registerSessionSplitDropHandler,
  setHoveredSessionMergeTarget,
  setHoveredSessionSplitEdge,
  type SessionSplitDragPayload,
  type SplitEdgeZone,
} from "./session-split-drag";

export interface DockContextMenuActions {
  readonly openPanels: ReadonlySet<DockPanelId>;
  /** Registry panel keys currently present in this window's layout (for menu check marks). */
  readonly openRegistryKeys?: ReadonlySet<string>;
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: string) => void;
  readonly onClosePanel: (panel: string) => void;
  readonly onToggleLocked: () => void;
  readonly onResetLayout: () => void;
  /** Open any first-class registry panel (`home`, `swarm`, `projects`…) as a live split panel. */
  readonly onOpenRegistryPanel?: (panelKey: string) => void;
  /** The `stage` (首页 / main route) tab may close: the center holds another tab. */
  readonly stageClosable?: boolean;
}

/** Build IDE-style split & layout context menu groups for right-clicking a panel tab or corner. */
export function buildDockContextMenuGroups(
  panelId: string,
  actions: DockContextMenuActions,
): readonly (readonly ContextMenuItemSpec[])[] {
  const { isZh, locked, openPanels } = actions;
  const openRegistryKeys = actions.openRegistryKeys ?? new Set<string>();
  const anchorPanel: DockPanelId =
    panelId in DOCK_PANEL_LABELS ? (panelId as DockPanelId) : "stage";

  const splitGroup: ContextMenuItemSpec[] = [
    {
      id: "split-right",
      label: isZh ? "向右分屏" : "Split Right",
      disabled: locked,
      onSelect: () => actions.onSplitPanel(anchorPanel, "horizontal"),
    },
    {
      id: "split-down",
      label: isZh ? "向下分屏" : "Split Down",
      disabled: locked,
      onSelect: () => actions.onSplitPanel(anchorPanel, "vertical"),
    },
  ];

  const panelsGroup: ContextMenuItemSpec[] = FREE_WORKBENCH_PANELS.map((p) => {
    const active = openPanels.has(p.id);
    const title = isZh ? p.labelZh : p.labelEn;
    return {
      id: `panel-${p.id}`,
      label: title,
      hint: p.shortcut,
      checked: active,
      disabled: locked && p.id !== "inspector",
      onSelect: () => actions.onTogglePanel(p.id),
    };
  });

  const registryGroup: ContextMenuItemSpec[] = actions.onOpenRegistryPanel
    ? FIRST_CLASS_PANELS.filter((p) => p.quickOpen).map((p) => ({
        id: `open-panel-${p.kind}`,
        label: isZh ? `分屏打开 · ${p.labelZh}` : `Open as Panel · ${p.labelEn}`,
        checked: openRegistryKeys.has(p.kind),
        disabled: locked,
        onSelect: () => actions.onOpenRegistryPanel?.(p.kind),
      }))
    : [];

  const controlsGroup: ContextMenuItemSpec[] = [];
  if (panelId !== "stage" && actions.onTearOutPanel && !locked) {
    controlsGroup.push({
      id: "tear-out",
      label: isZh ? "独立窗口打开" : "Open in New Window",
      onSelect: () => actions.onTearOutPanel?.(panelId),
    });
  }
  controlsGroup.push({
    id: "toggle-lock",
    label: locked
      ? (isZh ? "解锁拖拽布局" : "Unlock Drag Layout")
      : (isZh ? "锁定拖拽布局" : "Lock Drag Layout"),
    onSelect: actions.onToggleLocked,
  });
  controlsGroup.push({
    id: "reset-layout",
    label: isZh ? "重置默认布局" : "Reset Default Layout",
    onSelect: actions.onResetLayout,
  });
  if ((panelId !== "stage" || actions.stageClosable) && !locked) {
    controlsGroup.push({
      id: "close-panel",
      label: isZh ? "关闭当前面板" : "Close Panel",
      danger: true,
      onSelect: () => actions.onClosePanel(panelId),
    });
  }

  return registryGroup.length > 0
    ? [splitGroup, panelsGroup, registryGroup, controlsGroup]
    : [splitGroup, panelsGroup, controlsGroup];
}

export function DockSplitFallback(props: {
  readonly panel: "literature" | "knowledge";
  readonly isZh: boolean;
  readonly onOpenRoute: (route: "literature" | "knowledge") => void;
}) {
  const isLit = () => props.panel === "literature";
  return (
    <View style={{ flex: 1, padding: 16, gap: 10 }}>
      <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>
        {isLit() ? (props.isZh ? "文献对照" : "Literature") : (props.isZh ? "知识库" : "Knowledge")}
      </Text>
      <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>
        {isLit()
          ? (props.isZh ? "同步阅读论文 PDF 与批注，保持科研对话不离场。" : "Read papers and annotations alongside your conversation.")
          : (props.isZh ? "对照编辑知识笔记与手册，随时引用到科研对话。" : "Compare knowledge notes and manuals alongside your conversation.")}
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <V2Button size="xs" variant="secondary" onPress={() => props.onOpenRoute(props.panel)}>
          {isLit() ? (props.isZh ? "前往文献书架" : "Open Literature") : (props.isZh ? "前往知识库" : "Open Knowledge")}
        </V2Button>
      </View>
    </View>
  );
}

export function DockTerminalFallback(props: {
  readonly cwd: string;
  readonly isZh: boolean;
  readonly onHide: () => void;
}) {
  const tt = () => terminalTheme();
  return (
    <View testID="dock-panel-terminal" style={{ flex: 1, backgroundColor: tt().background, padding: 12, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: 28 }}>
        <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt().foreground }}>
          {props.isZh ? "科研终端" : "Research Terminal"}
        </Text>
      </View>
      <Text style={{ fontSize: scaledFontSize(11.5), color: palette().inkMuted }}>
        {`${props.cwd || "~"} $ ${props.isZh ? "原生 PTY 终端已就绪，支持自由停靠与右键分屏。" : "Native PTY terminal ready for docking and split actions."}`}
      </Text>
    </View>
  );
}

/**
 * Pane tab using Item #571-D Scheme A (`dock-single` / `dock-multi` variants on `PaneTabCapsule`).
 * Function-page tabs carry a small icon; a divider separates them from the conversation group that
 * follows. The last panel of a lone group, `stage` and locked layouts show no `×`.
 * Right-click opens the dock menu; passive pointer/focus listeners keep split-group focus in sync.
 */
export function DockTabItem(props: {
  readonly tab: DockTab;
  readonly route: string;
  /** The panels of this tab's group, in order (for the function | conversation divider). */
  readonly groupPanels: readonly string[];
  readonly naturalStageTitle?: string;
  readonly titleOverride?: string;
  readonly menuActions: DockContextMenuActions;
  /** The active session (the `stage` tab shows it during a conversation). */
  readonly activeSessionId?: string | null;
  /** Optional explicit group focus override (falls back to tracked split-group focus). */
  readonly groupFocused?: boolean;
  readonly onMeasureWidth?: (width: number) => void;
}) {
  const tabSession = () => sessionForPanel(props.tab.panel, props.route, props.activeSessionId);
  const tabSessionId = () => props.tab.panel.startsWith("session:") ? props.tab.panel.slice(8) : props.tab.panel === "stage" && props.route === "conversation" ? props.activeSessionId : null;
  const tabLive = useSessionActivity(tabSessionId);
  const tabActivity = () => tabLive() ?? resolveSessionDisplayActivity(tabSession(), null);
  const menuGroups = () => {
    const session = tabSession();
    return buildMergedDockTabMenuGroups(props.tab.panel, props.menuActions, {
      session,
      groupPanels: props.groupPanels,
    });
  };
  const display = () =>
    resolveDockPanelDisplay(props.tab.panel, {
      isZh: props.menuActions.isZh,
      naturalStageTitle: props.naturalStageTitle,
      titleOverride: props.titleOverride,
    });
  const closable = () => !props.menuActions.locked && (props.tab.panel === "stage" ? Boolean(props.menuActions.stageClosable) : props.tab.closable);
  const index = () => {
    const i = props.groupPanels.indexOf(props.tab.panel);
    return i >= 0 ? i : props.tab.index;
  };
  const effectivePanels = () => (props.groupPanels.length > 0 ? props.groupPanels : [props.tab.panel]);
  const variant = () => resolveDockTabVariant(effectivePanels());
  const groupFocused = () => isDockGroupFocused(effectivePanels(), props.groupFocused);
  let closedByClick = false;
  return (
    <View
      onLayout={(e) => props.onMeasureWidth?.(e.bounds.size.width)}
      onFocusIn={() => { if (!closedByClick) setFocusedDockPanelKey(props.tab.panel); }}
      onMouseUp={(e) => {
        if (closedByClick) { closedByClick = false; return; }
        if (e.button !== "right") setFocusedDockPanelKey(props.tab.panel);
      }}
      style={{ flexDirection: "row", alignItems: "center" }}
    >
      <ContextMenu
        testID={`dock-tab-menu-${props.tab.panel}`}
        groups={menuGroups()}
        trigger={
          <PaneTabCapsule
            testID={`dock-tab-${props.tab.panel}`}
            closeTestID={`dock-tab-close-${props.tab.panel}`}
            variant={variant()}
            groupFocused={groupFocused()}
            accent={!isSessionTabKey(props.tab.panel, props.route)}
            tooltipText={tabActivity() ? `${display().title} · ${tabActivity()!.label}` : display().title}
            label={display().title}
            icon={functionTabIcon(props.tab.panel, props.route, display().icon)}
            activityKind={tabActivity()?.kind}
            activityLabel={tabActivity()?.label}
            selected={props.tab.active}
            closable={closable()}
            closeLabel={props.menuActions.isZh ? "关闭面板" : "Close panel"}
            onClose={() => {
              closedByClick = true;
              clearFocusedDockPanelKey(props.tab.panel);
              props.menuActions.onClosePanel(props.tab.panel);
            }}
            dividerBefore={dividerBeforeTab(props.groupPanels, index(), props.route)}
          />
        }
      />
    </View>
  );
}

/** Clean panel container: wraps content without headers or floating chrome (Item #568). */
export function DockPanelFrame(props: {
  readonly panelId: string;
  readonly closable: boolean;
  readonly menuActions: DockContextMenuActions;
  readonly onMeasureWidth?: (width: number) => void;
  readonly children: JSX.Element;
}) {
  effect(() => {
    const id = props.panelId;
    return () => clearFocusedDockPanelKey(id);
  });
  return (
    <View
      onLayout={(e) => props.onMeasureWidth?.(e.bounds.size.width)}
      onFocusIn={() => setFocusedDockPanelKey(props.panelId)}
      onMouseUp={(e) => { if (e.button !== "right") setFocusedDockPanelKey(props.panelId); }}
      style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative", overflow: "hidden" }}
    >
      {props.children}
    </View>
  );
}

/** Half-pane landing rectangle previewed for each session edge hot zone. */
const EDGE_PREVIEW_RECT: Record<SplitEdgeZone, Record<string, number | string>> = {
  left: { top: 8, bottom: 8, left: 8, width: "50%" },
  right: { top: 8, bottom: 8, right: 8, width: "50%" },
  bottom: { left: 8, right: 8, bottom: 8, height: "50%" },
};

const EDGE_ZONE_WIDTH = 96;
const EDGE_ZONE_HEIGHT = 64;

/** Merge zone of a pane: its frame minus the area's split hot-zone strips it touches. */
export function paneMergeZone(rect: PaneRect, areaWidth: number, areaHeight: number): { x: number; y: number; width: number; height: number } {
  const inset = EDGE_ZONE_WIDTH + 8;
  const x0 = rect.x < inset ? inset : rect.x;
  const x1 = rect.x + rect.width > areaWidth - inset ? areaWidth - inset : rect.x + rect.width;
  const y1 = rect.y + rect.height > areaHeight - (EDGE_ZONE_HEIGHT + 16) ? areaHeight - (EDGE_ZONE_HEIGHT + 16) : rect.y + rect.height;
  return { x: x0, y: rect.y, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - rect.y) };
}

/**
 * Session drag overlay (0 blur), shown while dragging a top-bar session tab or sidebar row:
 * - edge hot zones split the center (never the inspector dock), previewing the half they take;
 * - every pane's body/tab bar is a merge zone: the session joins that pane as a tab, previewed by the
 *   distinct merge frame (tab bar insertion bar + "合并到此窗格" badge). Moving between the two switches
 *   the preview at once, so a release is never ambiguous.
 */
export function SessionEdgeDropOverlay(props: {
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly layout: DockAreaLayout;
  readonly onDropSession: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void;
  readonly onMergeSession?: (payload: SessionSplitDragPayload, anchorPanel: string) => void;
}) {
  const size = signal({ width: 0, height: 0 });
  const visible = () => !props.locked && activeSessionSplitDrag() !== null;
  effect(() => {
    if (props.locked) return;
    return registerSessionSplitDropHandler((payload, edge) => props.onDropSession(payload, edge));
  });
  effect(() => {
    if (props.locked || !props.onMergeSession) return;
    return registerSessionMergeDropHandler((payload, anchor) => props.onMergeSession?.(payload, anchor));
  });
  const panes = () => (props.onMergeSession ? computeCenterPaneRects(props.layout, size().width, size().height) : []);
  const renderZone = (edge: SplitEdgeZone, positionStyle: Record<string, number | string>) => {
    const hovered = () => activeSessionSplitEdge() === edge;
    return (
      <View
        testID={`session-split-dropzone-${edge}`}
        onMouseEnter={() => setHoveredSessionSplitEdge(edge)}
        onMouseLeave={() => { if (activeSessionSplitEdge() === edge) setHoveredSessionSplitEdge(null); }}
        onMouseUp={() => { consumeSessionSplitDrop(edge, props.onDropSession); }}
        style={{ position: "absolute", ...positionStyle, zIndex: 40, opacity: hovered() ? 0 : 1, ...motionTransition("opacity", "micro") }}
      >
        <SplitDropPreview side={edge} isZh={props.isZh} emphasized={false} testID={`session-split-zone-hint-${edge}`} />
      </View>
    );
  };
  const hoveredEdge = () => activeSessionSplitEdge();
  const hoveredPane = () => panes().find((p) => p.anchor === activeSessionMergeTarget()) ?? null;
  return (
    <View
      testID="session-drop-overlay-host"
      onLayout={(e) => size.set({ width: e.bounds.size.width, height: e.bounds.size.height })}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 35, pointerEvents: "box-none" }}
    >
      <If when={visible()}>
        <View testID="session-split-dropzones" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, pointerEvents: "box-none" }}>
          <Each of={panes()} key={(p) => p.anchor}>
            {(pane) => {
              const zone = () => paneMergeZone(pane(), size().width, size().height);
              return (
                <View
                  testID={`session-merge-zone-${pane().anchor}`}
                  onMouseEnter={() => setHoveredSessionMergeTarget(pane().anchor)}
                  onMouseLeave={() => { if (activeSessionMergeTarget() === pane().anchor) setHoveredSessionMergeTarget(null); }}
                  onMouseUp={() => { if (props.onMergeSession) consumeSessionMergeDrop(pane().anchor, props.onMergeSession); }}
                  style={{ position: "absolute", left: zone().x, top: zone().y, width: zone().width, height: zone().height, zIndex: 37 }}
                />
              );
            }}
          </Each>
          <If when={hoveredPane() !== null}>
            <View
              testID="session-merge-preview-frame"
              style={{ position: "absolute", left: hoveredPane()?.x ?? 0, top: hoveredPane()?.y ?? 0, width: hoveredPane()?.width ?? 0, height: hoveredPane()?.height ?? 0, zIndex: 38, pointerEvents: "none" }}
            >
              <MergeDropPreview
                isZh={props.isZh}
                insertX={Math.min(Math.max(12, (hoveredPane()?.width ?? 200) - 16), 8 + (hoveredPane()?.panels.length ?? 1) * 112)}
                testID="session-merge-preview"
              />
            </View>
          </If>
          <If when={hoveredEdge() !== null}>
            <View
              testID="session-split-half-preview"
              style={{ position: "absolute", ...EDGE_PREVIEW_RECT[hoveredEdge() ?? "right"], zIndex: 36, pointerEvents: "none" }}
            >
              <SplitDropPreview side={hoveredEdge()} isZh={props.isZh} testID={`session-split-preview-${hoveredEdge() ?? "right"}`} />
            </View>
          </If>
          {renderZone("left", { top: 8, bottom: 72, left: 8, width: EDGE_ZONE_WIDTH })}
          {renderZone("right", { top: 8, bottom: 72, right: 8, width: EDGE_ZONE_WIDTH })}
          {renderZone("bottom", { left: 112, right: 112, bottom: 8, height: EDGE_ZONE_HEIGHT })}
        </View>
      </If>
    </View>
  );
}
