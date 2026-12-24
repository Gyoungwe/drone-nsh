import { Text, View } from "nsh";
import type { SessionSummary } from "../../client/types";
import { t } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

/** The `[◧]` sidebar toggle; exactly one is mounted at a time (sidebar header, or top-left Dock tab bar when collapsed). */
export function SidebarToggleButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <View desktop={{ windowDrag: false }} style={{ flexShrink: 0 }}>
      <V2Button
        testID="topbar-toggle-sidebar"
        variant="ghost"
        size="xs"
        iconOnly={true}
        height={28}
        desktop={{ windowDrag: false }}
        selected={props.open}
        accessibilityLabel={shellStr("topbar.toggleSidebar")}
        onPress={props.onPress}
      >
        <UiIcon name="panel-left" size={15} color={props.open ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
      </V2Button>
    </View>
  );
}

/** The `[◨]` right inspector toggle, mounted at the top-right Dock tab bar when visible. */
export function InspectorToggleButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <View desktop={{ windowDrag: false }} style={{ padding: 4 }}>
      <V2Button
        testID="topbar-toggle-inspector"
        variant="ghost"
        size="xs"
        iconOnly={true}
        desktop={{ windowDrag: false }}
        selected={props.open}
        accessibilityLabel={shellStr("topbar.toggleInspector")}
        onPress={props.onPress}
      >
        <UiIcon name="panel-right" size={15} color={props.open ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
      </V2Button>
    </View>
  );
}

/** Brand + `[◧]` expand slot rendered at the top-left Dock pane tab bar when the sidebar is collapsed. */
export function CollapsedSidebarSlot(props: { readonly onToggleSidebar: () => void }) {
  return (
    <View testID="center-strip-sidebar-slot" desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0, paddingHorizontal: 4 }}>
      <Text testID="topbar-brand" style={{ fontFamily: "Georgia", fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
        {t("app.name")}
      </Text>
      <SidebarToggleButton open={false} onPress={props.onToggleSidebar} />
      <View style={{ width: 1, height: 14, backgroundColor: palette().border }} />
    </View>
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
