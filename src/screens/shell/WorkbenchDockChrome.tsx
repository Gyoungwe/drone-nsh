import { computed, View, type JSX } from "nsh";
import { DockArea, type DockAreaLayout, type DockTab } from "nsh/base";
import { t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { MemorySources } from "../conversation/Sources";
import { DOCK_PANEL_OPTIONS, type DockPanelId } from "./DockLayoutManager";
import type { ArtifactPreviewInfo } from "./RightInspectorPane";
import type { ShellRoute } from "./SidebarPane";
import {
  DockPanelFrame,
  DockSplitFallback,
  DockTabItem,
  DockTerminalFallback,
  type DockContextMenuActions,
} from "./WorkbenchDockParts";
import {
  dockDropIndicatorStyle,
  dockGroupCardStyle,
  dockHandleStyle,
  dockTabBarStyle,
  resizeHandleGripStyle,
} from "./workbench-dock-styles";
import { resolveRailTestID, ROUTE_TITLES } from "./workbench-shell-types";

export interface WorkbenchDockChromeProps {
  readonly route: ShellRoute;
  readonly activeSessionId?: string | null;
  readonly workspacePath?: string;
  readonly activeSessionCwd?: string;
  readonly isRunning: boolean;
  readonly isZh: boolean;
  readonly previewArtifact?: ArtifactPreviewInfo | null;
  readonly hasCustomInspector?: boolean;
  readonly dockLayout: DockAreaLayout;
  readonly dockLocked: boolean;
  readonly hideDockTabBar: boolean;
  readonly openMenuPanels: ReadonlySet<DockPanelId>;
  readonly visibleDockPanels: ReadonlySet<DockPanelId>;
  readonly isTerminalOpen: boolean;
  readonly onDockLayoutChange: (layout: DockAreaLayout) => void;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: DockPanelId) => void;
  readonly onClosePanel: (panel: DockPanelId) => void;
  readonly onToggleLocked: () => void;
  readonly onRestoreDefault: () => void;
  readonly onToggleTerminal: () => void;
  readonly onOpenRoute: (route: ShellRoute) => void;
  readonly renderInspector: (inSheet: boolean) => JSX.Element;
  readonly terminalDockSlot?: JSX.Element;
  readonly literatureDockSlot?: JSX.Element;
  readonly knowledgeDockSlot?: JSX.Element;
  readonly children: JSX.Element;
}

/**
 * Center free-form DockArea chrome extracted from `WorkbenchShell`.
 * Preserves Item #513 adaptive layouts, minimalist corner `X` close chrome,
 * and zero `animateLayout` on `DockArea` / panels to avoid #2066 frame drops.
 */
export function WorkbenchDockChrome(props: WorkbenchDockChromeProps) {
  const dockMenuActions = (): DockContextMenuActions => ({
    openPanels: props.openMenuPanels,
    locked: props.dockLocked,
    isZh: props.isZh,
    onSplitPanel: props.onSplitPanel,
    onTogglePanel: props.onTogglePanel,
    onTearOutPanel: props.onTearOutPanel,
    onClosePanel: props.onClosePanel,
    onToggleLocked: props.onToggleLocked,
    onResetLayout: props.onRestoreDefault,
  });

  const renderDockPanel = (panelId: string) => {
    const pid = panelId as DockPanelId;
    if (pid === "stage") {
      return (
        <DockPanelFrame panelId="stage" closable={false} menuActions={dockMenuActions()}>
          <View
            testID="workbench-stage"
            style={{ flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0, overflow: "hidden" }}
          >
            <If when={props.isRunning}>
              <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
            </If>
            <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
          </View>
        </DockPanelFrame>
      );
    }

    if (pid === "inspector") {
      return (
        <DockPanelFrame panelId="inspector" closable={true} menuActions={dockMenuActions()}>
          <View
            testID={resolveRailTestID(props.route)}
            style={{ flex: 1, minHeight: 0, overflow: "hidden" }}
          >
            {props.renderInspector(true)}
            <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}>
              <MemorySources session={props.activeSessionId} />
            </If>
          </View>
        </DockPanelFrame>
      );
    }

    if (pid === "terminal") {
      return (
        <DockPanelFrame panelId="terminal" closable={true} menuActions={dockMenuActions()}>
          <View style={{ flex: 1, minHeight: 0 }}>
            <If when={props.isTerminalOpen}>
              {(() =>
                props.terminalDockSlot ?? (
                  <DockTerminalFallback
                    cwd={props.workspacePath || props.activeSessionCwd || "~"}
                    isZh={props.isZh}
                    onHide={props.onToggleTerminal}
                  />
                ))()}
            </If>
          </View>
        </DockPanelFrame>
      );
    }

    const targetPanel: "literature" | "knowledge" = pid === "literature" ? "literature" : "knowledge";
    const dockActive = computed(
      () => props.visibleDockPanels.has(targetPanel) && props.route !== targetPanel,
    );
    const fallback = () => (
      <DockSplitFallback panel={targetPanel} isZh={props.isZh} onOpenRoute={props.onOpenRoute} />
    );

    return (
      <DockPanelFrame panelId={targetPanel} closable={true} menuActions={dockMenuActions()}>
        <View testID={`dock-panel-${panelId}`} style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <If when={dockActive()} else={fallback()}>
            {(() => (targetPanel === "literature" ? props.literatureDockSlot : props.knowledgeDockSlot) ?? fallback())()}
          </If>
        </View>
      </DockPanelFrame>
    );
  };

  const renderDockTab = (tab: DockTab) => (
    <DockTabItem
      tab={tab}
      naturalStageTitle={t(ROUTE_TITLES[props.route])}
      menuActions={dockMenuActions()}
    />
  );

  return (
    <DockArea
      testID="workbench-dock-area"
      layout={props.dockLayout}
      locked={props.dockLocked}
      panels={DOCK_PANEL_OPTIONS}
      onLayoutChange={(e) => props.onDockLayoutChange(e.layout)}
      renderPanel={(p) => renderDockPanel(p.id)}
      renderTab={renderDockTab}
      renderHandle={(ctx) => <View style={resizeHandleGripStyle(ctx.axis)} />}
      renderDropIndicator={() => <View style={dockDropIndicatorStyle()} />}
      groupStyle={dockGroupCardStyle()}
      tabBarStyle={dockTabBarStyle(props.hideDockTabBar)}
      handleStyle={dockHandleStyle()}
      style={{ flex: 1, width: "100%", height: "100%" }}
    />
  );
}
