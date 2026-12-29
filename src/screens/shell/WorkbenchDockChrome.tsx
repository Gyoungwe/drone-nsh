import { computed, View, type JSX } from "nsh";
import { DockArea, type DockAreaLayout, type DockPanelOptions, type DockTab } from "nsh/base";
import { t } from "../../i18n";
import { HorizonStreamBar, MotionSurfaceScope } from "../../motion";
import { dockAreaOutsideDropProps, type DockPanelOutsideDropEvent } from "./dock-outside-drop";
import { DockDragPreview } from "./DockDragPreview";
import { DOCK_PANEL_OPTIONS, type DockPanelId } from "./DockLayoutManager";
import type { ArtifactPreviewInfo } from "./RightInspectorPane";
import type { SessionSplitDragPayload, SplitEdgeZone } from "./session-split-drag";
import type { ShellRoute } from "./SidebarPane";
import { renderDockDropPreview } from "./SplitDropPreview";
import { groupPanelsOf } from "./pane-tab-groups";
import { isExtraPanelKey, renderRegisteredPanel } from "./panel-registry";
import { canCloseStage } from "./stage-dismiss";
import { collectActiveLayoutPanelKeys, collectLayoutPanelKeys } from "./window-layout-ops";
import { isTerminalPanelKey, terminalStripFor } from "../terminal/terminal-panes";
import type { DropOutcome, WorkbenchWindowRegistry } from "./workbench-window-registry";
import {
  DockPanelFrame,
  DockSplitFallback,
  DockTabItem,
  DockTerminalFallback,
  SessionEdgeDropOverlay,
  type DockContextMenuActions,
} from "./WorkbenchDockParts";
import {
  createDockTabBarMetrics,
  DockTabBarLeadingSlot,
  DockTabBarTrailingSlot,
  findCornerTabGroups,
} from "./dock-tab-bar-chrome";
import {
  dockGroupCardStyle,
  dockHandleStyle,
  dockTabBarStyle,
  resizeHandleGripStyle,
} from "./workbench-dock-styles";
import { resolveRailTestID, ROUTE_TITLES } from "./workbench-shell-types";

export interface WorkbenchDockChromeProps {
  readonly route: ShellRoute;
  readonly inspectorRoute?: ShellRoute;
  readonly activeSessionId?: string | null;
  readonly stageSessionId?: string | null;
  readonly workspacePath?: string;
  readonly activeSessionCwd?: string;
  readonly isRunning: boolean;
  readonly isZh: boolean;
  readonly previewArtifact?: ArtifactPreviewInfo | null;
  readonly hasCustomInspector?: boolean;
  readonly dockLayout: DockAreaLayout;
  readonly dockLocked: boolean;
  readonly hideDockTabBar: boolean;
  readonly sidebarOpen?: boolean;
  readonly onToggleSidebar?: () => void;
  readonly showInspectorToggle?: boolean;
  readonly inspectorOpen?: boolean;
  readonly onToggleInspector?: () => void;
  readonly openMenuPanels: ReadonlySet<DockPanelId>;
  readonly visibleDockPanels: ReadonlySet<DockPanelId>;
  readonly isTerminalOpen: boolean;
  readonly onDockLayoutChange: (layout: DockAreaLayout) => void;
  readonly onSplitPanel: (anchorPanel: DockPanelId, axis: "horizontal" | "vertical") => void;
  readonly onTogglePanel: (panel: DockPanelId) => void;
  readonly onTearOutPanel?: (panel: string) => void;
  readonly onClosePanel: (panel: string) => void;
  readonly onPanelDropOutside?: (event: DockPanelOutsideDropEvent) => void;
  readonly onDockDragActiveChange?: (active: boolean) => void;
  readonly onDropSessionSplit?: (payload: SessionSplitDragPayload, edge: SplitEdgeZone) => void;
  readonly onSelectSession?: (sessionId: string) => void;
  /** A session dragged onto a pane's merge zone joins that pane (anchored by one of its panels) as a tab. */
  readonly onMergeSessionIntoPane?: (payload: SessionSplitDragPayload, anchorPanel: string) => void;
  /** A panel became its pane's displayed tab (click in a shared pane, merge-activate…). */
  readonly onPanelActivated?: (panel: string) => void;
  readonly resolvePanelTitle?: (panelKey: string) => string | undefined;
  readonly onToggleLocked: () => void;
  readonly onOpenRegistryPanel?: (panelKey: string) => void;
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
 * Guarded main-window `onPanelDropOutside` handler:
 * - Always clears `isDockDragging()` so WebView shields never stick.
 * - Rejects drops when `dockLocked` is true or when `panel === "stage"` (main stage cannot be torn out).
 * - Routes all other panels (`literature`, `knowledge`, `terminal`, `inspector`, `session:<id>`)
 *   to `registry.dropPanelOutside("main", panel, screenPoint)`.
 */
export function createMainDockOutsideDropHandler(options: {
  readonly isLocked: () => boolean;
  readonly registry: WorkbenchWindowRegistry;
  readonly onHandled?: (panel: string, outcome: DropOutcome) => void;
}): (event: DockPanelOutsideDropEvent) => DropOutcome {
  return (event: DockPanelOutsideDropEvent): DropOutcome => {
    options.registry.setDockDragging(false);
    if (options.isLocked() || event.panel === "stage") {
      return { kind: "rejected" };
    }
    const outcome = options.registry.dropPanelOutside("main", event.panel, event.screenPoint);
    options.onHandled?.(event.panel, outcome);
    return outcome;
  };
}

/**
 * Center free-form DockArea chrome extracted from `WorkbenchShell`.
 * Preserves Item #513 adaptive layouts, tab-embedded close `×` (no floating corner button),
 * zero-blur `DockDragPreview`, `onPanelDropOutside`, and single-window session edge drop zones.
 */
export function WorkbenchDockChrome(props: WorkbenchDockChromeProps) {
  const tabBarMetrics = createDockTabBarMetrics();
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
    onOpenRegistryPanel: props.onOpenRegistryPanel,
    openRegistryKeys: new Set(collectLayoutPanelKeys(props.dockLayout).filter(isExtraPanelKey)),
    stageClosable: canCloseStage(props.dockLayout),
  });

  const renderDockPanel = (panelId: string) => {
    const pid = panelId as DockPanelId;
    if (pid === "stage") {
      return (
        <DockPanelFrame panelId="stage" closable={false} menuActions={dockMenuActions()} onMeasureWidth={(w) => tabBarMetrics.recordPaneWidth("stage", w)}>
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
      const iRoute = props.inspectorRoute ?? props.route;
      return (
        <DockPanelFrame panelId="inspector" closable={true} menuActions={dockMenuActions()} onMeasureWidth={(w) => tabBarMetrics.recordPaneWidth("inspector", w)}>
          <View
            testID={resolveRailTestID(iRoute)}
            style={{ flex: 1, minHeight: 0, overflow: "hidden" }}
          >
            {props.renderInspector(true)}
          </View>
        </DockPanelFrame>
      );
    }

    if (pid === "terminal") {
      return (
        <DockPanelFrame panelId="terminal" closable={true} menuActions={dockMenuActions()} onMeasureWidth={(w) => tabBarMetrics.recordPaneWidth("terminal", w)}>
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

    if (isExtraPanelKey(panelId)) {
      // First-class registry panel (live session, swarm board, settings…): always the real component.
      return (
        <DockPanelFrame panelId={panelId} closable={true} menuActions={dockMenuActions()} onMeasureWidth={(w) => tabBarMetrics.recordPaneWidth(panelId, w)}>
          <View testID={`dock-panel-${panelId}`} style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "hidden" }}>
            {renderRegisteredPanel(panelId, { windowId: "main" }) ?? <View style={{ flex: 1 }} />}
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
      <DockPanelFrame panelId={targetPanel} closable={true} menuActions={dockMenuActions()} onMeasureWidth={(w) => tabBarMetrics.recordPaneWidth(targetPanel, w)}>
        <View testID={`dock-panel-${panelId}`} style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
          <If when={dockActive()} else={fallback()}>
            {(() => (targetPanel === "literature" ? props.literatureDockSlot : props.knowledgeDockSlot) ?? fallback())()}
          </If>
        </View>
      </DockPanelFrame>
    );
  };

  const corners = () => findCornerTabGroups(props.dockLayout);

  const renderTabBarPrefix = (tab: DockTab) => (
    <DockTabBarLeadingSlot
      panel={tab.panel}
      groupPanels={groupPanelsOf(props.dockLayout, tab.panel)}
      corners={corners()}
      metrics={tabBarMetrics}
      sidebarOpen={props.sidebarOpen ?? true}
      onToggleSidebar={props.onToggleSidebar}
      showInspectorToggle={Boolean(props.showInspectorToggle)}
      inspectorOpen={Boolean(props.inspectorOpen)}
      onToggleInspector={props.onToggleInspector}
      terminalStrip={terminalStripFor(tab.panel)}
    />
  );

  const renderTabBarToolbar = (tab: DockTab) => (
    <DockTabBarTrailingSlot
      panel={tab.panel}
      groupPanels={groupPanelsOf(props.dockLayout, tab.panel)}
      corners={corners()}
      metrics={tabBarMetrics}
      sidebarOpen={props.sidebarOpen ?? true}
      onToggleSidebar={props.onToggleSidebar}
      showInspectorToggle={Boolean(props.showInspectorToggle)}
      inspectorOpen={Boolean(props.inspectorOpen)}
      onToggleInspector={props.onToggleInspector}
      route={props.route}
    />
  );

  const renderDockTab = (tab: DockTab) => isTerminalPanelKey(tab.panel) && terminalStripFor(tab.panel) ? (
    <View testID={`dock-tab-${tab.panel}`} style={{ width: 0, height: 0 }} />
  ) : (
    <DockTabItem
      tab={tab}
      route={props.route}
      groupPanels={groupPanelsOf(props.dockLayout, tab.panel)}
      naturalStageTitle={t(ROUTE_TITLES[props.route])}
      titleOverride={props.resolvePanelTitle?.(tab.panel)}
      menuActions={dockMenuActions()}
      activeSessionId={props.stageSessionId ?? props.activeSessionId}
      onMeasureWidth={(w) => tabBarMetrics.recordTabWidth(tab.panel, w)}
    />
  );

  const renderDragPreview = (tab: DockTab) => (
    <DockDragPreview
      tab={tab}
      isZh={props.isZh}
      naturalStageTitle={t(ROUTE_TITLES[props.route])}
      titleOverride={props.resolvePanelTitle?.(tab.panel)}
      onDragActiveChange={props.onDockDragActiveChange}
    />
  );

  const dynamicPanels = (): DockPanelOptions[] => {
    const keys = collectLayoutPanelKeys(props.dockLayout);
    const extras: DockPanelOptions[] = [];
    for (const key of keys) {
      if (isExtraPanelKey(key)) {
        extras.push({ id: key, closable: true, zoomable: true, visible: true });
      }
    }
    return extras.length > 0 ? [...DOCK_PANEL_OPTIONS, ...extras] : DOCK_PANEL_OPTIONS;
  };

  const outsideDropProps = () =>
    props.onPanelDropOutside ? dockAreaOutsideDropProps(props.onPanelDropOutside) : {};

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", position: "relative", minWidth: 0, minHeight: 0 }}>
      <DockArea
        testID="workbench-dock-area"
        layout={props.dockLayout}
        locked={props.dockLocked}
        panels={dynamicPanels()}
        onLayoutChange={(e) => props.onDockLayoutChange(e.layout)}
        onPanelActiveChange={(e) => { if (e.active) props.onPanelActivated?.(e.panel); }}
        {...outsideDropProps()}
        renderPanel={(p) => (
          <MotionSurfaceScope
            active={!props.dockLayout || collectActiveLayoutPanelKeys(props.dockLayout).includes(p.id)}
          >
            {renderDockPanel(p.id)}
          </MotionSurfaceScope>
        )}
        renderTab={renderDockTab}
        renderTabBarPrefix={renderTabBarPrefix}
        renderToolbar={renderTabBarToolbar}
        renderDragPreview={renderDragPreview}
        renderHandle={(ctx) => <View style={resizeHandleGripStyle(ctx.axis, ctx.state)} />}
        renderDropIndicator={(indicator) => renderDockDropPreview(indicator, props.isZh)}
        groupStyle={dockGroupCardStyle()}
        dockStyle={dockGroupCardStyle()}
        tabBarStyle={dockTabBarStyle(props.hideDockTabBar)}
        handleStyle={dockHandleStyle()}
        style={{ flex: 1, width: "100%", height: "100%" }}
      />
      <If when={Boolean(props.onDropSessionSplit)}>
        <SessionEdgeDropOverlay
          locked={props.dockLocked}
          isZh={props.isZh}
          layout={props.dockLayout}
          onDropSession={(payload, edge) => props.onDropSessionSplit?.(payload, edge)}
          onMergeSession={props.onMergeSessionIntoPane}
        />
      </If>
    </View>
  );
}
