import { Text, View } from "nsh";
import type { SessionSummary } from "../../client/types";
import { t } from "../../i18n";
import { PressableRow, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

/** The `[◧]` sidebar toggle with a restrained 1px hairline border (`DESIGN.md` §6.3); mounted once at a time. */
export function SidebarToggleButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <View desktop={{ windowDrag: false }} style={{ flexShrink: 0 }}>
      <PressableRow
        testID="topbar-toggle-sidebar"
        desktop={{ windowDrag: false }}
        selected={props.open}
        hitSlop={4}
        radius={RADIUS.control}
        accessibilityLabel={shellStr("topbar.toggleSidebar")}
        onPress={props.onPress}
        style={{
          width: CONTROL_HEIGHT.xs,
          height: CONTROL_HEIGHT.xs,
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: props.open ? palette().surfaceSubtle : "transparent",
        }}
        hoverStyle={{
          backgroundColor: palette().surfaceHover,
          borderColor: palette().borderStrong,
        }}
        activeStyle={{ transform: [{ scale: 0.97 }] }}
      >
        <UiIcon name="panel-left" size={15} color={props.open ? palette().ink : palette().inkSubtle} strokeWidth={1.6} />
      </PressableRow>
    </View>
  );
}

/** The `[◨]` right inspector toggle, mounted at the top-right Dock tab bar when visible. */
export function InspectorToggleButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <View desktop={{ windowDrag: false }} style={{ padding: SPACE.xs }}>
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
    <View testID="center-strip-sidebar-slot" desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0, paddingHorizontal: SPACE.xs }}>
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
