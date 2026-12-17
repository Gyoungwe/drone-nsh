import { Text, View } from "nsh";
import { Button, DockArea, type DockPanelOptions, type DockTab } from "nsh/base";
import type { ComputeHost, DroneClient } from "../client";
import { language } from "../i18n";
import { UiIcon } from "../primitives";
import { ConversationScreen } from "../screens/conversation";
import { ResearchPlanPanel } from "../screens/research-plan";
import { DockDragPreview } from "../screens/shell/DockDragPreview";
import { dockAreaOutsideDropProps } from "../screens/shell/dock-outside-drop";
import { resolveOutsideDropTarget, type DropQuadrant } from "../screens/shell/window-drop-geometry";
import { isExtraPanelKey, renderRegisteredPanel } from "../screens/shell/panel-registry";
import { collectLayoutPanelKeys } from "../screens/shell/window-layout-ops";
import {
  dockDropIndicatorStyle,
  dockGroupCardStyle,
  dockHandleStyle,
  dockTabBarStyle,
  resizeHandleGripStyle,
} from "../screens/shell/workbench-dock-styles";
import type {
  SecondaryWindowRecord,
  WorkbenchWindowRegistry,
} from "../screens/shell/workbench-window-registry";
import { EmbeddedTerminalPanel } from "../screens/terminal/EmbeddedTerminalPanel";
import { palette, RADIUS, scaledFontSize, surfaceProps } from "../theme";
import {
  DetachedNotePane,
  DetachedPaperPane,
  resolveDetachedPanelLabel,
} from "./DetachedResearchPanes";

export interface SecondaryWindowDockPaneProps {
  readonly record: SecondaryWindowRecord;
  readonly registry: WorkbenchWindowRegistry;
  readonly client: DroneClient;
  readonly activeCwd?: string;
  readonly computeHosts?: readonly ComputeHost[];
  readonly refreshRevision?: number;
  readonly onAnnotationsChanged?: (paperId: string) => void;
  readonly onNoteSaved?: (notePath: string) => void;
  readonly onSendTerminalOutputToChat?: (tabTitle: string, output: string) => void;
  readonly onRequestClosePanel: (panelKey: string) => void;
  readonly onRequestDockBackPanel?: (panelKey: string, quadrant?: DropQuadrant) => void;
}

/**
 * Full lightweight `<DockArea>` inside each secondary `<Window>`:
 * supports dragging a second panel in for side-by-side research splits (e.g. PDF + Note/Terminal),
 * dragging any panel back to main via `onPanelDropOutside`, and accessible Dock Back / Close toolbar actions.
 */
export function SecondaryWindowDockPane(props: SecondaryWindowDockPaneProps) {
  const isZh = () => language() === "zh";

  const panelOptions = (): DockPanelOptions[] =>
    collectLayoutPanelKeys(props.record.layout).map((id) => ({
      id,
      closable: !props.registry.isPanelDirty(id),
      zoomable: true,
      visible: true,
    }));

  const metaOf = (panelKey: string) =>
    props.record.metaByPanel[panelKey] ?? props.registry.metaFor(panelKey);

  const renderPanel = (panelKey: string) => {
    const meta = metaOf(panelKey);
    // First-class registry panels (live sessions, Swarm board, settings…) render the real component here too.
    const live = isExtraPanelKey(panelKey) ? renderRegisteredPanel(panelKey, { windowId: props.record.id }) : undefined;
    if (live) return live;
    if (panelKey === "literature") {
      return (
        <DetachedPaperPane
          client={props.client}
          registry={props.registry}
          panelKey={panelKey}
          meta={meta}
          refreshRevision={props.refreshRevision}
          onClose={() => props.onRequestClosePanel(panelKey)}
          onAnnotationsChanged={props.onAnnotationsChanged}
        />
      );
    }
    if (panelKey === "knowledge") {
      return (
        <DetachedNotePane
          client={props.client}
          registry={props.registry}
          panelKey={panelKey}
          meta={meta}
          refreshRevision={props.refreshRevision}
          onNoteSaved={props.onNoteSaved}
        />
      );
    }
    if (panelKey === "terminal") {
      return (
        <EmbeddedTerminalPanel
          panelKey={panelKey}
          activeCwd={props.activeCwd ?? "~"}
          computeHosts={props.computeHosts ?? []}
          onSendOutputToChat={props.onSendTerminalOutputToChat}
          onHideDock={() => props.onRequestClosePanel(panelKey)}
        />
      );
    }
    if (panelKey.startsWith("session:")) {
      const sessionId = meta?.sessionId ?? panelKey.slice("session:".length);
      return (
        <View testID={`tearoff-session-${sessionId}`} style={{ ...surfaceProps("stage"), flex: 1, minHeight: 0 }}>
          <ConversationScreen
            testID={`detached-conversation-${sessionId}`}
            active={true}
            client={props.client}
            sessionId={sessionId}
            workspacePath={props.activeCwd}
          />
        </View>
      );
    }
    if (panelKey === "research-plan" || panelKey.startsWith("research-plan:")) {
      const initialPlanId = panelKey.startsWith("research-plan:")
        ? (panelKey.slice("research-plan:".length).trim() || undefined)
        : undefined;
      return (
        <View testID={`tearoff-research-plan-${panelKey}`} style={{ ...surfaceProps("stage"), flex: 1, minHeight: 0, padding: 10 }}>
          <ResearchPlanPanel
            client={props.client}
            projectDir={props.activeCwd}
            initialPlanId={initialPlanId}
          />
        </View>
      );
    }
    return (
      <View testID={`tearoff-panel-${panelKey}`} style={{ ...surfaceProps("stage"), flex: 1, padding: 14, gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <UiIcon name="external-link" size={13} color={palette().primary} strokeWidth={1.7} />
          <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>
            {resolveDetachedPanelLabel(panelKey, meta)}
          </Text>
        </View>
        <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>
          {isZh() ? "独立对照窗口与主窗共享同一 DroneClient 会话与主题状态。" : "Detached window shares live DroneClient state and theme."}
        </Text>
      </View>
    );
  };

  const renderTab = (tab: DockTab) => {
    const dirty = props.registry.isPanelDirty(tab.panel);
    const label = resolveDetachedPanelLabel(tab.panel, metaOf(tab.panel));
    return (
      <View
        testID={`secondary-dock-tab-${props.record.id}-${tab.panel}`}
        style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 10, paddingVertical: 4 }}
      >
        <Text
          style={{
            fontSize: 11.5,
            fontWeight: tab.active ? "600" : "400",
            color: tab.active ? palette().ink : palette().inkMuted,
          }}
        >
          {dirty ? `${label} •` : label}
        </Text>
      </View>
    );
  };

  const renderToolbar = (tab: DockTab) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 4 }}>
      <Button
        testID={`secondary-dock-back-${props.record.id}-${tab.panel}`}
        accessibilityLabel={isZh() ? "归位主窗" : "Dock Back to Main"}
        onPress={() => {
          if (props.onRequestDockBackPanel) props.onRequestDockBackPanel(tab.panel);
          else props.registry.dockPanelBackToMain(props.record.id, tab.panel);
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: 7,
          paddingVertical: 3,
          borderRadius: RADIUS.tag,
          backgroundColor: "transparent",
        }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <UiIcon name="panel-left" size={11} color={palette().inkMuted} strokeWidth={1.7} />
        <Text style={{ fontSize: 11, color: palette().inkMuted }}>{isZh() ? "归位主窗" : "Dock Back"}</Text>
      </Button>
      <Button
        testID={`secondary-close-panel-${props.record.id}-${tab.panel}`}
        accessibilityLabel={isZh() ? "关闭面板" : "Close Panel"}
        onPress={() => props.onRequestClosePanel(tab.panel)}
        style={{
          width: 22,
          height: 22,
          borderRadius: RADIUS.tag,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "transparent",
        }}
        hoverStyle={{ backgroundColor: palette().surfaceHover }}
      >
        <UiIcon name="x" size={12} color={palette().inkSubtle} strokeWidth={1.8} />
      </Button>
    </View>
  );

  const renderDragPreview = (tab: DockTab) => (
    <DockDragPreview
      testID={`secondary-drag-preview-${tab.panel}`}
      tab={tab}
      isZh={isZh()}
      titleOverride={resolveDetachedPanelLabel(tab.panel, metaOf(tab.panel))}
      onDragActiveChange={(active) => props.registry.setDockDragging(active)}
    />
  );

  const handleDropOutside = (e: { readonly panel: string; readonly screenPoint: { readonly x: number; readonly y: number } | null }) => {
    props.registry.setDockDragging(false);
    if (props.registry.isPanelDirty(e.panel) && props.onRequestDockBackPanel) {
      const target = resolveOutsideDropTarget(
        e.screenPoint,
        props.record.id,
        props.registry.windowBoundsMap(),
        props.registry.zOrder(),
      );
      if (target.kind === "dock-into-window" && target.targetWindowId === "main") {
        props.onRequestDockBackPanel(e.panel, target.quadrant);
        return;
      }
    }
    props.registry.dropPanelOutside(props.record.id, e.panel, e.screenPoint);
  };

  return (
    <DockArea
      testID={`secondary-dock-area-${props.record.id}`}
      layout={props.record.layout}
      panels={panelOptions()}
      onLayoutChange={(e) => props.registry.setSecondaryLayout(props.record.id, e.layout)}
      renderPanel={(p) => renderPanel(p.id)}
      renderTab={renderTab}
      renderToolbar={renderToolbar}
      renderHandle={(ctx) => <View style={resizeHandleGripStyle(ctx.axis)} />}
      renderDropIndicator={() => <View style={dockDropIndicatorStyle()} />}
      renderDragPreview={renderDragPreview}
      groupStyle={dockGroupCardStyle()}
      tabBarStyle={dockTabBarStyle(false)}
      handleStyle={dockHandleStyle()}
      style={{ flex: 1, width: "100%", height: "100%" }}
      {...dockAreaOutsideDropProps(handleDropOutside)}
    />
  );
}
