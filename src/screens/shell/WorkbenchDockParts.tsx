import { effect, Text, View, type JSX } from "nsh";
import { Button, type DockTab } from "nsh/base";
import { motionTransition } from "../../motion";
import { ContextMenu, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { floatingSolid, palette, RADIUS, scaledFontSize, terminalTheme } from "../../theme";
import { resolveDockPanelDisplay } from "./DockDragPreview";
import { DOCK_PANEL_LABELS, FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";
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
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: string) => void;
  readonly onClosePanel: (panel: string) => void;
  readonly onToggleLocked: () => void;
  readonly onResetLayout: () => void;
}

/** Build IDE-style split & layout context menu groups for right-clicking a panel tab or corner. */
export function buildDockContextMenuGroups(
  panelId: string,
  actions: DockContextMenuActions,
): readonly (readonly ContextMenuItemSpec[])[] {
  const { isZh, locked, openPanels } = actions;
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

  return [splitGroup, panelsGroup, controlsGroup];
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
 * Minimalist Dock tab: natural content label only (no "主舞台", no zoom/close chrome).
 * Right-clicking opens the IDE split/dock layout context menu.
 */
export function DockTabItem(props: {
  readonly tab: DockTab;
  readonly naturalStageTitle?: string;
  readonly titleOverride?: string;
  readonly menuActions: DockContextMenuActions;
}) {
  const displayLabel = () =>
    resolveDockPanelDisplay(props.tab.panel, {
      isZh: props.menuActions.isZh,
      naturalStageTitle: props.naturalStageTitle,
      titleOverride: props.titleOverride,
    }).title;
  return (
    <ContextMenu
      testID={`dock-tab-menu-${props.tab.panel}`}
      groups={buildDockContextMenuGroups(props.tab.panel, props.menuActions)}
      trigger={
        <View
          testID={`dock-tab-${props.tab.panel}`}
          style={{
            position: "relative",
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 10,
            paddingVertical: 4,
            ...motionTransition("colors", "micro"),
          }}
        >
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: props.tab.active ? "600" : "400",
              color: props.tab.active ? palette().ink : palette().inkMuted,
              ...motionTransition("colors", "micro"),
            }}
          >
            {displayLabel()}
          </Text>
          <View
            style={{
              position: "absolute",
              left: 8,
              right: 8,
              bottom: 0,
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
 * Clean panel container:
 * - Wraps content without thick headers or zoom chrome.
 * - Closable panels get a minimalist top-right corner `X` icon button (`UiIcon name="x"`).
 * - Right-clicking the top corner triggers the IDE split/dock layout `ContextMenu`.
 */
export function DockPanelFrame(props: {
  readonly panelId: string;
  readonly closable: boolean;
  readonly menuActions: DockContextMenuActions;
  readonly children: JSX.Element;
}) {
  const showCornerClose = () => props.closable && !props.menuActions.locked;
  return (
    <View style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative", overflow: "hidden" }}>
      {props.children}
      <View
        style={{
          position: "absolute",
          top: 6,
          right: 6,
          zIndex: 20,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        <ContextMenu
          testID={`dock-panel-menu-${props.panelId}`}
          groups={buildDockContextMenuGroups(props.panelId, props.menuActions)}
          trigger={
            <If
              when={showCornerClose()}
              else={
                <View
                  testID={`dock-corner-menu-zone-${props.panelId}`}
                  style={{ width: 22, height: 22, borderRadius: RADIUS.tag }}
                />
              }
            >
              <Button
                testID={`dock-corner-close-${props.panelId}`}
                accessibilityLabel={props.menuActions.isZh ? "关闭面板" : "Close panel"}
                onPress={() => props.menuActions.onClosePanel(props.panelId)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: RADIUS.tag,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: "transparent",
                  ...motionTransition("colors", "micro"),
                }}
                hoverStyle={{ backgroundColor: palette().surfaceHover }}
              >
                <UiIcon name="x" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
              </Button>
            </If>
          }
        />
      </View>
    </View>
  );
}

/** Coplanar comparison pane rendered when a `session:<id>` panel is docked into the main window. */
export function DockSessionSplitPane(props: {
  readonly sessionId: string;
  readonly title: string;
  readonly isZh: boolean;
  readonly onFocusInStage: () => void;
  readonly onOpenInNewWindow: () => void;
}) {
  return (
    <View testID={`dock-panel-session-${props.sessionId}`} style={{ flex: 1, padding: 16, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 28 }}>
        <UiIcon name="message-square" size={14} color={palette().primary} strokeWidth={1.6} />
        <Text style={{ flex: 1, fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {props.title}
        </Text>
      </View>
      <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>
        {props.isZh
          ? "会话已并排分屏对照，可直接拖动标签到窗边拆成独立窗口。"
          : "Session docked for side-by-side comparison. Drag its tab outside to pop into a window."}
      </Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <V2Button size="xs" variant="primary" testID={`dock-session-focus-${props.sessionId}`} onPress={props.onFocusInStage}>
          {props.isZh ? "切换到主舞台" : "Focus in Main Stage"}
        </V2Button>
        <V2Button size="xs" variant="secondary" testID={`dock-session-detach-${props.sessionId}`} onPress={props.onOpenInNewWindow}>
          {props.isZh ? "独立窗口打开" : "Open in New Window"}
        </V2Button>
      </View>
    </View>
  );
}

/** Single-window edge split hotzones shown while dragging a session capsule or sidebar row (0 blur). */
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
  const zoneLabel = (edge: SplitEdgeZone) => {
    if (edge === "left") return props.isZh ? "左侧分屏对照" : "Split Left";
    if (edge === "right") return props.isZh ? "右侧分屏对照" : "Split Right";
    return props.isZh ? "底部分屏对照" : "Split Bottom";
  };
  const renderZone = (edge: SplitEdgeZone, positionStyle: Record<string, number | string>) => {
    const hovered = () => activeSessionSplitEdge() === edge;
    return (
      <View
        testID={`session-split-dropzone-${edge}`}
        onMouseEnter={() => setHoveredSessionSplitEdge(edge)}
        onMouseLeave={() => { if (activeSessionSplitEdge() === edge) setHoveredSessionSplitEdge(null); }}
        onMouseUp={() => { consumeSessionSplitDrop(edge, props.onDropSession); }}
        style={{
          ...floatingSolid(),
          position: "absolute",
          ...positionStyle,
          zIndex: 40,
          borderRadius: RADIUS.panel,
          borderWidth: 2,
          borderColor: hovered() ? palette().primary : palette().borderStrong,
          opacity: hovered() ? 0.96 : 0.72,
          alignItems: "center",
          justifyContent: "center",
          ...motionTransition("opacity", "micro"),
        }}
      >
        <Text style={{ fontSize: 11.5, fontWeight: "600", color: hovered() ? palette().primary : palette().inkMuted }}>
          {zoneLabel(edge)}
        </Text>
      </View>
    );
  };
  return (
    <If when={visible()}>
      <View testID="session-split-dropzones" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 35, pointerEvents: "box-none" }}>
        {renderZone("left", { top: 8, bottom: 72, left: 8, width: 96 })}
        {renderZone("right", { top: 8, bottom: 72, right: 8, width: 96 })}
        {renderZone("bottom", { left: 112, right: 112, bottom: 8, height: 64 })}
      </View>
    </If>
  );
}
