import { Text, View, windowSize } from "nsh";
import { TitleBar } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { t } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { ActiveSessionTabs } from "./ActiveSessionTabs";
import { shellStr } from "./strings";

/** The `[◧]` sidebar toggle; exactly one is mounted at a time (sidebar header, or this strip when collapsed). */
export function SidebarToggleButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <View desktop={{ windowDrag: false }}>
      <V2Button
        testID="topbar-toggle-sidebar"
        variant="ghost"
        size="xs"
        iconOnly={true}
        selected={props.open}
        accessibilityLabel={shellStr("topbar.toggleSidebar")}
        onPress={props.onPress}
      >
        <UiIcon name="panel-left" size={15} color={props.open ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
      </V2Button>
    </View>
  );
}

export interface CenterTitleStripProps {
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar: () => void;
  /** `[◨]` shows only while a conversation is in progress or a custom inspector is active. */
  readonly showInspectorToggle: boolean;
  readonly inspectorOpen: boolean;
  readonly onToggleInspector: () => void;
  readonly route: string;
  readonly activeCwd?: string;
  readonly projects?: readonly ProjectSpace[];
  readonly sessions: readonly SessionSummary[];
  readonly activeSessionId?: string | null;
  readonly dismissedSessionTabIds?: ReadonlySet<string>;
  readonly onSelectSession: (sessionId: string) => void;
  readonly onDismissSessionTab?: (sessionId: string) => void;
  readonly onNewSession: () => void;
}

/**
 * First row inside the center column's full-height card (Orca three cards reaching the window top, no
 * global top bar), closed by a hairline over the panes: a native `TitleBar` (drags the window, double-click zooms, pads itself clear of the traffic lights
 * when the collapsed sidebar lets it reach them) holding the session tab capsules and a minimal `+`.
 * The expand `[◧]` appears here only while the sidebar is collapsed; `[◨]` only during a conversation.
 */
export function CenterTitleStrip(props: CenterTitleStripProps) {
  const maxTabs = () => (windowSize().width >= 1280 ? 5 : 4);
  return (
    <TitleBar
      testID="workbench-topbar"
      desktop={{ windowDrag: true }}
      style={{
        minHeight: PAGE.titleBarHeight - 6, paddingHorizontal: 6, flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0,
        borderBottomWidth: 1, borderBottomColor: palette().border,
      }}
    >
      <If when={!props.sidebarOpen}>
        <View testID="center-strip-sidebar-slot" style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <Text testID="topbar-brand" style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {t("app.name")}
          </Text>
          <SidebarToggleButton open={false} onPress={props.onToggleSidebar} />
          <View style={{ width: 1, height: 14, backgroundColor: palette().border }} />
        </View>
      </If>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1, minWidth: 0 }}>
        <If when={props.sessions.length > 0}>
          <ActiveSessionTabs
            sessions={props.sessions}
            activeSessionId={props.activeSessionId}
            activeRoute={props.route}
            activeCwd={props.activeCwd}
            projects={props.projects}
            dismissedIds={props.dismissedSessionTabIds}
            maxTabs={maxTabs()}
            onSelectSession={props.onSelectSession}
            onDismissTab={props.onDismissSessionTab}
          />
        </If>
        <View desktop={{ windowDrag: false }}>
          <V2Button testID="topbar-new-session" variant="ghost" size="xs" iconOnly={true} accessibilityLabel={shellStr("topbar.newSession")} onPress={props.onNewSession}>
            <UiIcon name="plus" size={14} color={palette().inkMuted} strokeWidth={1.8} />
          </V2Button>
        </View>
      </View>
      <View style={{ flex: 1, minWidth: 12 }} />
      <If when={props.showInspectorToggle}>
        <View desktop={{ windowDrag: false }}>
          <V2Button
            testID="topbar-toggle-inspector"
            variant="ghost"
            size="xs"
            iconOnly={true}
            selected={props.inspectorOpen}
            accessibilityLabel={shellStr("topbar.toggleInspector")}
            onPress={props.onToggleInspector}
          >
            <UiIcon name="panel-right" size={15} color={props.inspectorOpen ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
          </V2Button>
        </View>
      </If>
    </TitleBar>
  );
}

/**
 * Whether the `[◨]` inspector toggle (and the inspector itself) belongs on this page: a conversation
 * in progress (a session with messages or running), a custom inspector (governance proposals…), an
 * artifact preview, or the project / knowledge pages with their own panels. Home and a fresh new
 * session show neither.
 */
export function inspectorToggleVisible(input: {
  readonly route: string;
  readonly activeSession: Pick<SessionSummary, "running" | "messageCount"> | null;
  readonly hasCustomInspector?: boolean;
  readonly previewArtifact?: boolean;
}): boolean {
  if (input.hasCustomInspector || input.previewArtifact) return true;
  if (input.route === "projects" || input.route === "knowledge") return true;
  if (input.route !== "conversation" || !input.activeSession) return false;
  return Boolean(input.activeSession.running) || (input.activeSession.messageCount ?? 1) > 0;
}
