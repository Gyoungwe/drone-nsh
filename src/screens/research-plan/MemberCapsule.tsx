import { Text, View } from "nsh";
import { UiIcon } from "../../primitives";
import { buildInsectIconUri, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { displayMemberId } from "./research-plan-receipts";

export interface MemberCapsuleProps {
  /** Raw member id (`@hic-scaffold`, `scheduler`, …); empty falls back to the coordinator. */
  readonly memberId?: string;
  readonly testID?: string;
}

/** Fixed-height insect pill naming a swarm member; shared by every task-panel page. */
export function MemberCapsule(props: MemberCapsuleProps) {
  const p = () => palette();
  const id = () => displayMemberId(props.memberId);
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        height: 22,
        paddingHorizontal: 9,
        borderRadius: RADIUS.pill,
        backgroundColor: p().surface,
        borderWidth: 1,
        borderColor: p().border,
        flexShrink: 0,
        maxWidth: 180,
      }}
    >
      <UiIcon name="bot" iconUri={buildInsectIconUri(id())} size={13} />
      <Text
        style={{
          fontSize: 11.5,
          fontWeight: "600",
          color: p().ink,
          fontVariant: [...TYPOGRAPHY.tabularNums],
          numberOfLines: 1,
          textOverflow: "ellipsis",
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        {id()}
      </Text>
    </View>
  );
}
