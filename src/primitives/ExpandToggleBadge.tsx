import { View } from "nsh";
import { palette, RADIUS } from "../theme";
import { UiIcon } from "./UiIcon";

export type ExpandToggleBadgeSize = "sm" | "md";

export interface ExpandToggleBadgeProps {
  expanded: boolean;
  /** `"md"` = 22×22 (default); `"sm"` = 20×20 for compact rows. */
  size?: ExpandToggleBadgeSize;
  testID?: string;
  expandedIconTestID?: string;
  collapsedIconTestID?: string;
}

/**
 * High-contrast vector expand/collapse indicator shared by `<Fold>` and
 * `<InspectorWorkspaceTree>`.
 *
 * Collapsed: subtle surface + strong 1px border + ink chevron-right.
 * Expanded: primary ink fill + primaryForeground chevron-down.
 */
export function ExpandToggleBadge(props: ExpandToggleBadgeProps) {
  const boxSize = () => (props.size === "sm" ? 20 : 22);
  const iconSize = () => (props.size === "sm" ? 12 : 13);

  return (
    <View
      testID={props.testID}
      style={{
        width: boxSize(),
        height: boxSize(),
        borderRadius: RADIUS.tag,
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        borderWidth: 1,
        backgroundColor: props.expanded ? palette().primary : palette().surfaceSubtle,
        borderColor: props.expanded ? palette().primary : palette().borderStrong,
      }}
    >
      <If when={props.expanded}>
        <UiIcon
          name="chevron-down"
          size={iconSize()}
          strokeWidth={2.2}
          color={palette().primaryForeground}
          testID={props.expandedIconTestID}
        />
      </If>
      <If when={!props.expanded}>
        <UiIcon
          name="chevron-right"
          size={iconSize()}
          strokeWidth={2.2}
          color={palette().ink}
          testID={props.collapsedIconTestID}
        />
      </If>
    </View>
  );
}
