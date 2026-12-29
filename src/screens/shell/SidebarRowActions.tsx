import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { InlineCount, UiIcon, V2Button } from "../../primitives";
import { palette, PROJECT_SWATCH_RADIUS, PROJECT_SWATCH_SIZE, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export interface SidebarProjectHeaderProps {
  readonly groupIndex: number;
  readonly label: string;
  readonly daily: boolean;
  readonly swatchColor?: string;
  readonly sessionCount?: number;
  readonly expanded: boolean;
  readonly containsActive: boolean;
  readonly onToggle: () => void;
  readonly onNewSession: () => void;
}

export function SidebarProjectHeader(props: SidebarProjectHeaderProps) {
  const hovered = signal(false);
  const showAdd = () => hovered() || props.containsActive;

  return (
    <View
      onMouseEnter={() => hovered.set(true)}
      onMouseLeave={() => hovered.set(false)}
      style={{
        width: "100%",
        minWidth: 0,
        overflow: "hidden",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.xs,
        paddingHorizontal: SPACE.xs,
        paddingVertical: SPACE.xs,
        borderRadius: RADIUS.control,
        backgroundColor: props.containsActive || props.expanded ? palette().paperTint : "transparent",
      }}
      hoverStyle={{ backgroundColor: palette().surfaceHover }}
    >
      <Button
        testID={`sidebar-project-toggle-${props.groupIndex}`}
        accessibilityState={{ expanded: props.expanded }}
        onPress={props.onToggle}
        style={{
          flex: 1,
          minWidth: 0,
          flexDirection: "row",
          alignItems: "center",
          gap: SPACE.smOptical,
        }}
      >
        <UiIcon
          name={props.expanded ? "chevron-down" : "chevron-right"}
          size={12}
          color={palette().inkSubtle}
          strokeWidth={1.6}
        />
        <If
          when={props.daily}
          else={
            <View
              testID={`sidebar-project-swatch-${props.groupIndex}`}
              style={{
                width: PROJECT_SWATCH_SIZE,
                height: PROJECT_SWATCH_SIZE,
                borderRadius: PROJECT_SWATCH_RADIUS,
                backgroundColor: props.swatchColor ?? palette().accent,
                flexShrink: 0,
              }}
            />
          }
        >
          <UiIcon
            name="bookmark"
            size={12}
            color={props.containsActive ? palette().ink : palette().inkSubtle}
            strokeWidth={1.55}
          />
        </If>
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            flexShrink: 1,
            fontSize: TYPOGRAPHY.fontSize.dense,
            fontWeight: props.containsActive ? "600" : "500",
            color: props.containsActive ? palette().ink : palette().inkMuted,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.label}
        </Text>
      </Button>

      <View
        style={{
          minWidth: 28,
          height: 28,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-end",
          flexShrink: 0,
          position: "relative",
        }}
      >
        <If when={props.sessionCount !== undefined}>
          <View
            style={{
              paddingRight: SPACE.xs,
              opacity: showAdd() ? 0 : 1,
              pointerEvents: "none",
            }}
          >
            <InlineCount
              testID={`sidebar-project-count-${props.groupIndex}`}
              count={props.sessionCount ?? 0}
              size="dense"
            />
          </View>
        </If>
        <View
          style={{
            position: "absolute",
            right: 0,
            opacity: showAdd() ? 1 : 0,
            pointerEvents: showAdd() ? "auto" : "none",
          }}
        >
          <V2Button
            testID={`sidebar-project-new-session-${props.groupIndex}`}
            variant="ghost"
            size="xs"
            iconOnly
            accessibilityLabel={`${shellStr("sidebar.project.newSession")}: ${props.label}`}
            onPress={props.onNewSession}
          >
            <UiIcon name="plus" size={13} color={palette().inkSubtle} strokeWidth={1.6} />
          </V2Button>
        </View>
      </View>
    </View>
  );
}
