import { Text, View, type JSX } from "nsh";
import { Button, type DockTab } from "nsh/base";
import { motionTransition } from "../../motion";
import { ContextMenu, UiIcon, V2Button, type ContextMenuItemSpec } from "../../primitives";
import { palette, RADIUS, scaledFontSize, terminalTheme } from "../../theme";
import { DOCK_PANEL_LABELS, FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";

export interface DockContextMenuActions {
  readonly openPanels: ReadonlySet<DockPanelId>;
  readonly locked: boolean;
  readonly isZh: boolean;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: DockPanelId) => void;
  readonly onClosePanel: (panel: DockPanelId) => void;
  readonly onToggleLocked: () => void;
  readonly onResetLayout: () => void;
}

/** Build IDE-style split & layout context menu groups for right-clicking a panel tab or corner. */
export function buildDockContextMenuGroups(
  panelId: DockPanelId,
  actions: DockContextMenuActions,
): readonly (readonly ContextMenuItemSpec[])[] {
  const { isZh, locked, openPanels } = actions;

  const splitGroup: ContextMenuItemSpec[] = [
    {
      id: "split-right",
      label: isZh ? "向右分屏" : "Split Right",
      disabled: locked,
      onSelect: () => actions.onSplitPanel(panelId, "horizontal"),
    },
    {
      id: "split-down",
      label: isZh ? "向下分屏" : "Split Down",
      disabled: locked,
      onSelect: () => actions.onSplitPanel(panelId, "vertical"),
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
  readonly menuActions: DockContextMenuActions;
}) {
  const panelId = () => props.tab.panel as DockPanelId;
  const displayLabel = () => {
    if (panelId() === "stage" && props.naturalStageTitle) return props.naturalStageTitle;
    const label = DOCK_PANEL_LABELS[panelId()];
    return label ? (props.menuActions.isZh ? label.zh : label.en) : props.tab.panel;
  };
  return (
    <ContextMenu
      testID={`dock-tab-menu-${props.tab.panel}`}
      groups={buildDockContextMenuGroups(panelId(), props.menuActions)}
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
  readonly panelId: DockPanelId;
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
