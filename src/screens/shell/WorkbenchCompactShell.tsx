import { View, type JSX } from "nsh";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet } from "../../primitives";
import { surfaceProps } from "../../theme";
import { MemorySources } from "../conversation/Sources";
import { MobileTabBar } from "./MobileTabBar";
import type { ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";

export interface WorkbenchCompactShellProps {
  readonly route: ShellRoute;
  readonly headerTitle: string;
  readonly isRunning: boolean;
  readonly activeSessionId?: string | null;
  readonly previewArtifact?: boolean;
  readonly sessionsOpen: boolean;
  readonly inspectorOpen: boolean;
  readonly hideInspectorToggle: boolean;
  readonly onRouteChange: (route: ShellRoute) => void;
  readonly onToggleSidebar: () => void;
  readonly onCloseSessions: () => void;
  readonly onToggleInspector: () => void;
  readonly onCloseInspector: () => void;
  readonly renderSidebar: (inSheet: boolean) => JSX.Element;
  readonly renderInspector: (inSheet: boolean) => JSX.Element;
  readonly children?: JSX.Element;
}

/** M3 Compact (`< 600pt`) narrow-desktop shell: TopBar + bottom MobileTabBar + overlay SidebarPane (all 9 routes) & Inspector sheets. */
export function WorkbenchCompactShell(props: WorkbenchCompactShellProps) {
  return (
    <View testID="workbench-compact-shell" style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
      <TopBar
        compact={true}
        sidebarOpen={props.sessionsOpen}
        onToggleSidebar={props.onToggleSidebar}
        inspectorOpen={props.inspectorOpen}
        onToggleInspector={props.onToggleInspector}
        hideInspectorToggle={props.hideInspectorToggle}
        title={props.headerTitle}
        isRunning={props.isRunning}
      />

      <View testID="workbench-stage" style={{ ...surfaceProps("stage"), flex: 1, minWidth: 0, minHeight: 0 }}>
        <If when={props.isRunning}>
          <HorizonStreamBar testID="workbench-running-stream" active={true} height={2} />
        </If>
        <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
        <MobileTabBar route={props.route} onRouteChange={props.onRouteChange} />
      </View>

      <EditorialSheet
        testID="mobile-sessions-sheet"
        open={props.sessionsOpen}
        side="left"
        title={shellStr("mobile.sessionsTitle")}
        onClose={props.onCloseSessions}
      >
        {props.renderSidebar(true)}
      </EditorialSheet>

      <EditorialSheet
        testID="mobile-inspector-sheet"
        open={props.inspectorOpen}
        side="bottom"
        title={shellStr("mobile.inspectorTitle")}
        onClose={props.onCloseInspector}
      >
        {props.renderInspector(true)}
        <If when={props.route === "conversation" && !props.previewArtifact}>
          <MemorySources session={props.activeSessionId} />
        </If>
      </EditorialSheet>
    </View>
  );
}
