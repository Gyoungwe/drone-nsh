import { Text, View } from "nsh";
import type { ChatMessage } from "../../client";
import { formatDurationCompact } from "../../text";
import { CopyActionButton, LabelTooltip } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { MessageAction } from "./MessageAction";
import { ct } from "./strings";

export interface MessageFooterActionsProps {
  readonly message: ChatMessage;
  readonly copied: boolean;
  readonly onCopy: () => boolean | void | Promise<boolean | void>;
  readonly onFork: () => void;
}

function formatTurnMeta(cur: ChatMessage): string {
  const parts: string[] = [];
  const dur = formatDurationCompact(cur.durationMs);
  if (dur) parts.push(dur);
  if (cur.tokens && cur.tokens > 0) {
    parts.push(`${cur.tokens.toLocaleString("en-US")} ${ct("conv.tokens")}`);
  }
  if (cur.costUsd !== undefined && cur.costUsd > 0) {
    parts.push(`$${cur.costUsd.toFixed(4)}`);
  }
  return parts.join(" · ");
}

/** Quiet 1-line turn-end metadata footer (Copy, Fork, duration · tokens · cost). */
export function MessageFooterActions(props: MessageFooterActionsProps) {
  const metaRight = () => formatTurnMeta(props.message);

  return (
    <View
      testID={`msg-meta-${props.message.id}`}
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.sm,
        paddingTop: SPACE.xxs,
        paddingRight: SPACE.lg,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <CopyActionButton
          testID={`msg-copy-${props.message.id}`}
          copiedTestID={`msg-copied-${props.message.id}`}
          iconOnly
          size="xs"
          iconSize={14}
          copied={props.copied}
          resetKey={props.message.id}
          accessibilityLabel={ct("conv.copy")}
          copiedAccessibilityLabel={ct("conv.copied")}
          tooltip={<LabelTooltip label={ct("conv.copy")} />}
          onCopy={props.onCopy}
        />
        <MessageAction
          action="fork"
          messageId={props.message.id}
          onPress={props.onFork}
        />
      </View>

      <If when={metaRight().length > 0}>
        <Text
          testID={`msg-meta-stats-${props.message.id}`}
          style={{
            fontSize: TYPOGRAPHY.fontSize.dense,
            fontFamily: "monospace",
            color: palette().inkSubtle,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
          {metaRight()}
        </Text>
      </If>
    </View>
  );
}
