import { effect, signal, Text, View, type JSX } from "nsh";
import { Button, type DockTab } from "nsh/base";
import { motionTransition } from "../../motion";
import { ContextMenu, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, scaledFontSize, terminalTheme } from "../../theme";
import { resolveDockPanelDisplay } from "./DockDragPreview";
import { DOCK_PANEL_LABELS, FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";
import { FIRST_CLASS_PANELS } from "./panel-registry";
import { SplitDropPreview } from "./SplitDropPreview";
import {
  activeSessionSplitDrag,
  activeSessionSplitEdge,
  consumeSessionSplitDrop,
  registerSessionSplitDropHandler,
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
  if (panelId !== "stage" && !locked) {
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
 * Minimalist Dock tab: natural content label, with the close `×` nested inside the tab on its right
 * (vertically centered, quiet `inkSubtle`, soft rounded hover). The last panel of a lone group, `stage`
 * and locked layouts show no `×`. Right-clicking opens the IDE split/dock layout context menu.
 */
export function DockTabItem(props: {
  readonly tab: DockTab;
  readonly naturalStageTitle?: string;
  readonly titleOverride?: string;
  readonly menuActions: DockContextMenuActions;
}) {
  const hovered = signal(false);
  const displayLabel = () =>
    resolveDockPanelDisplay(props.tab.panel, {
      isZh: props.menuActions.isZh,
      naturalStageTitle: props.naturalStageTitle,
      titleOverride: props.titleOverride,
    }).title;
  const showClose = () => props.tab.closable && props.tab.panel !== "stage" && !props.menuActions.locked;
  return (
    <ContextMenu
      testID={`dock-tab-menu-${props.tab.panel}`}
      groups={buildDockContextMenuGroups(props.tab.panel, props.menuActions)}
      trigger={
        <View
          testID={`dock-tab-${props.tab.panel}`}
          onMouseEnter={() => hovered.set(true)}
          onMouseLeave={() => hovered.set(false)}
          style={{
            position: "relative",
            flexDirection: "row",
            alignItems: "center",
            gap: 4,
            height: 24,
            paddingLeft: 10,
            paddingRight: showClose() ? 4 : 10,
            borderRadius: RADIUS.control,
            backgroundColor: hovered() && !props.tab.active ? palette().surfaceHover : "transparent",
            ...motionTransition("colors", "micro"),
          }}
        >
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: props.tab.active ? "600" : "400",
              color: props.tab.active || hovered() ? palette().ink : palette().inkMuted,
              numberOfLines: 1,
              ...motionTransition("colors", "micro"),
            }}
          >
            {displayLabel()}
          </Text>
          <If when={showClose()}>
            <Button
              testID={`dock-tab-close-${props.tab.panel}`}
              accessibilityLabel={props.menuActions.isZh ? "关闭面板" : "Close panel"}
              onPress={() => props.menuActions.onClosePanel(props.tab.panel)}
              style={{
                width: 16,
                height: 16,
                borderRadius: RADIUS.tag,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "transparent",
                opacity: props.tab.active || hovered() ? 1 : 0.55,
                ...motionTransition("colors", "micro"),
              }}
              hoverStyle={{ backgroundColor: palette().surfaceHover }}
            >
              <UiIcon name="x" size={11} color={palette().inkSubtle} strokeWidth={1.8} />
            </Button>
          </If>
          <View
            style={{
              position: "absolute",
              left: 8,
              right: 8,
              bottom: -3,
              height: 1.5,
              borderRadius: RADIUS.pill,
              backgroundColor: props.tab.active ? palette().primary : "transparent",
              pointerEvents: "none",
              ...motionTransition("colors", "micro"),
            }}
          />
        </View>
      }
    />
  );
}

/**
 * Clean panel container: wraps content without headers or floating chrome. Closing lives in the tab
 * itself (`DockTabItem`); only the always-tabless `stage` keeps an invisible right-click menu corner.
 */
export function DockPanelFrame(props: {
  readonly panelId: string;
  readonly closable: boolean;
  readonly menuActions: DockContextMenuActions;
  readonly children: JSX.Element;
}) {
  return (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative", overflow: "hidden" }}>
      {props.children}
      <If when={props.panelId === "stage"}>
        <View style={{ position: "absolute", top: 6, right: 6, zIndex: 20 }}>
          <ContextMenu
            testID={`dock-panel-menu-${props.panelId}`}
            groups={buildDockContextMenuGroups(props.panelId, props.menuActions)}
            trigger={
              <View testID={`dock-corner-menu-zone-${props.panelId}`} style={{ width: 22, height: 22, borderRadius: RADIUS.tag }} />
            }
          />
        </View>
      </If>
    </View>
  );
}

/** Half-pane landing rectangle previewed for each session edge hot zone. */
const EDGE_PREVIEW_RECT: Record<SplitEdgeZone, Record<string, number | string>> = {
  left: { top: 8, bottom: 8, left: 8, width: "50%" },
  right: { top: 8, bottom: 8, right: 8, width: "50%" },
  bottom: { left: 8, right: 8, bottom: 8, height: "50%" },
};

/**
 * Single-window edge split hot zones shown while dragging a session capsule or sidebar row (0 blur).
 * Works whether the center holds one pane or several: the drop always splits the center (never the
 * inspector dock). Hovering a zone previews the half of the area the new split will take.
 */
export function SessionEdgeDropOverlay(props: {
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly onDropSession: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void;
}) {
  const visible = () => !props.locked && activeSessionSplitDrag() !== null;
  effect(() => {
    if (props.locked) return;
    return registerSessionSplitDropHandler((payload, edge) => props.onDropSession(payload, edge));
  });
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
  return (
    <If when={visible()}>
      <View testID="session-split-dropzones" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 35, pointerEvents: "box-none" }}>
        <If when={hoveredEdge() !== null}>
          <View
            testID="session-split-half-preview"
            style={{ position: "absolute", ...EDGE_PREVIEW_RECT[hoveredEdge() ?? "right"], zIndex: 36, pointerEvents: "none" }}
          >
            <SplitDropPreview side={hoveredEdge()} isZh={props.isZh} testID={`session-split-preview-${hoveredEdge() ?? "right"}`} />
          </View>
        </If>
        {renderZone("left", { top: 8, bottom: 72, left: 8, width: 96 })}
        {renderZone("right", { top: 8, bottom: 72, right: 8, width: 96 })}
        {renderZone("bottom", { left: 112, right: 112, bottom: 8, height: 64 })}
      </View>
    </If>
  );
}
