import { Text, View, type JSX } from "nsh";
import { TitleBar } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet, StatusChip, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, SPACE, TYPOGRAPHY } from "../../theme";
import { MemorySources } from "../conversation/Sources";
import { SidebarIconRail } from "./SidebarIconRail";
import type { ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";
import { ICON_RAIL_WIDTH, workbenchBodyStyle, workbenchPanelCardStyle } from "./workbench-dock-styles";

export interface WorkbenchMediumShellProps {
  readonly route: ShellRoute;
  readonly effectiveRoute: ShellRoute;
  readonly headerTitle: string;
  readonly isRunning: boolean;
  readonly activeSessionId?: string | null;
  readonly previewArtifact?: boolean;
  readonly sessions: readonly SessionSummary[];
  readonly sessionsOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly hideInspectorToggle: boolean;
  readonly onRouteChange: (route: ShellRoute) => void;
  readonly onNewSession: () => void;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onOpenCommandPalette?: () => void;
  readonly onToggleSidebar: () => void;
  readonly onCloseSessions: () => void;
  readonly onToggleInspector: () => void;
  readonly onCloseInspector: () => void;
  readonly renderSidebar: (inSheet: boolean) => JSX.Element;
  readonly renderInspector: (inSheet: boolean) => JSX.Element;
  readonly children?: JSX.Element;
}

/**
 * M3 Medium (600–839pt) tablet / narrow-desktop shell:
 * - Permanent 52px left `SidebarIconRail` (direct access to all routes including Slides/Resources/Settings)
 * - Full-width single primary stage (`stageWidth = width - 52 - gaps`)
 * - Sessions list & Right Inspector slide in as overlay `EditorialSheet` drawers without squeezing stage
 * - No bottom MobileTabBar and no bottom 28px StatusBar (`expanded`+ only)
 */
export function WorkbenchMediumShell(props: WorkbenchMediumShellProps) {
  return (
    <View testID="workbench-medium-shell" style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
      <TitleBar
        testID="workbench-medium-titlebar"
        desktop={{ windowDrag: true }}
        style={{ width: "100%", height: CONTROL_HEIGHT.sm, flexShrink: 0 }}
      />
      <View style={{ ...workbenchBodyStyle(), paddingTop: 0, flexDirection: "row" }}>
        <View testID="workbench-medium-rail" style={{ ...workbenchPanelCardStyle(), width: ICON_RAIL_WIDTH, flexShrink: 0 }}>
          <SidebarIconRail
            route={props.route} onRouteChange={props.onRouteChange} onNewSession={props.onNewSession}
            onOpenCommandPalette={props.onOpenCommandPalette} sessions={props.sessions} onSelectSession={props.onSelectSession}
            onExpandSidebar={props.onToggleSidebar} titleBarSpacer={false} inMediumShell={true} onOpenSettings={() => props.onRouteChange("settings")}
          />
        </View>

        <View
          testID="workbench-medium-stage-card"
          style={{ ...workbenchPanelCardStyle(), flex: 1, minWidth: 0, minHeight: 0, backgroundColor: palette().stageCard, overflow: "hidden" }}
        >
          <View
            testID="workbench-medium-header"
            style={{
              height: CONTROL_HEIGHT.lg, paddingHorizontal: SPACE.md, borderBottomWidth: 1, borderBottomColor: palette().border,
              flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
              <V2Button testID="topbar-toggle-sidebar" variant="ghost" size="xs" iconOnly selected={props.sessionsOpen} accessibilityLabel={shellStr("topbar.toggleSidebar")} onPress={props.onToggleSidebar}>
                <UiIcon name="panel-left" size={15} color={palette().inkMuted} strokeWidth={1.6} />
              </V2Button>
              <Text testID="topbar-title" style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {props.headerTitle}
              </Text>
              <If when={props.isRunning}><StatusChip testID="topbar-status" tone="working">{shellStr("topbar.statusRunning")}</StatusChip></If>
            </View>
            <If when={!props.hideInspectorToggle}>
              <V2Button testID="topbar-toggle-inspector" variant="ghost" size="xs" iconOnly selected={props.inspectorOpen} accessibilityLabel={shellStr("topbar.toggleInspector")} onPress={props.onToggleInspector}>
                <UiIcon name="panel-right" size={15} color={palette().inkMuted} strokeWidth={1.6} />
              </V2Button>
            </If>
          </View>
          <If when={props.isRunning}><HorizonStreamBar testID="workbench-running-stream" active={true} height={2} /></If>
          <View testID="workbench-stage" style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{props.children}</View>
        </View>
      </View>

      <EditorialSheet
        testID="medium-sessions-sheet"
        open={props.sessionsOpen}
        side="left"
        title={shellStr("mobile.sessionsTitle")}
        onClose={props.onCloseSessions}
      >
        {props.renderSidebar(true)}
      </EditorialSheet>

      <EditorialSheet
        testID="medium-inspector-sheet"
        open={props.inspectorOpen}
        side="right"
        title={shellStr("mobile.inspectorTitle")}
        onClose={props.onCloseInspector}
      >
        {props.renderInspector(true)}
        <If when={props.effectiveRoute === "conversation" && !props.previewArtifact}>
          <MemorySources session={props.activeSessionId} />
        </If>
      </EditorialSheet>
    </View>
  );
}
