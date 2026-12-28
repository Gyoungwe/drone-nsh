import { Text, View } from "nsh";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import type { SessionActivityKind } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar } from "../../primitives";
import { formatClock } from "../../text";
import { assistantTheme, palette, SPACE, TYPOGRAPHY } from "../../theme";

export interface MessageAuthorHeaderProps {
  readonly botId?: string;
  readonly avatar?: string;
  readonly displayName?: string;
  readonly isBuiltin?: boolean;
  readonly createdAt?: number;
  readonly size?: number;
  readonly liveEyes?: boolean;
  readonly activityKind?: SessionActivityKind;
  readonly testID?: string;
}

/**
 * Quiet assistant message header:
 * - Built-in 5 insect bots render an enlarged Bloub avatar (default 32px) + timestamp with zero
 *   redundant `"主助手"` role text (full label preserved in `accessibilityLabel` + `<LabelTooltip>`).
 * - Custom bots retain their display name beside the chosen insect icon.
 */
export function MessageAuthorHeader(props: MessageAuthorHeaderProps) {
  const authorLabel = () => {
    if (props.displayName && props.displayName.trim().length > 0) return props.displayName.trim();
    const insect = assistantTheme(props.botId ?? "bee");
    return language() === "en" ? insect.labelEn : insect.labelZh;
  };

  const hideText = () =>
    shouldHideBotTextLabel("message", props.botId ?? "bee", {
      isBuiltin: props.isBuiltin,
      displayName: props.displayName,
    });

  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.sm,
      }}
    >
      <BloubInsectAvatar
        testID={props.testID ? `${props.testID}-avatar` : undefined}
        id={props.botId ?? "bee"}
        avatar={props.avatar}
        size={props.size ?? 32}
        liveEyes={props.liveEyes}
        activityKind={props.activityKind}
        accessibilityLabel={authorLabel()}
        tooltipLabel={authorLabel()}
      />
      <If when={!hideText()}>
        <Text
          testID={props.testID ? `${props.testID}-name` : undefined}
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {authorLabel()}
        </Text>
      </If>
      <If when={props.createdAt !== undefined}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            color: palette().inkSubtle,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {formatClock(props.createdAt!)}
        </Text>
      </If>
    </View>
  );
}
