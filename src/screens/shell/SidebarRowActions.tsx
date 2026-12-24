import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export interface SidebarProjectHeaderProps {
  readonly groupIndex: number;
  readonly label: string;
  readonly daily: boolean;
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
        gap: 4,
        paddingHorizontal: 6,
        paddingVertical: 5,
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
          gap: 5,
        }}
      >
        <UiIcon
          name={props.expanded ? "chevron-down" : "chevron-right"}
          size={12}
          color={palette().inkSubtle}
          strokeWidth={1.6}
        />
        <UiIcon
          name={props.daily ? "sparkles" : props.expanded ? "folder-open" : "folder"}
          size={13}
          color={props.containsActive ? palette().ink : palette().inkSubtle}
          strokeWidth={1.5}
        />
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

      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
        <View style={{ opacity: showAdd() ? 1 : 0, pointerEvents: showAdd() ? "auto" : "none" }}>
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
