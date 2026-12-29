import { Text, View } from "nsh";
import { ActionChip, CountBadge, InlineBanner, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ArtifactCommentRef } from "../../client";
import type { AttachmentChipItem } from "./ConversationComposer";
import { ct } from "./strings";

export const MAX_PENDING_QUEUE = 3;

export interface PendingQueueItem {
  readonly id: string;
  readonly text: string;
  readonly createdAt: number;
  readonly attachments?: readonly AttachmentChipItem[];
  readonly commentRefs?: readonly ArtifactCommentRef[];
}

export interface PendingQueueBarProps {
  readonly items: readonly PendingQueueItem[];
  readonly limitReachedNotice?: boolean;
  readonly onSteer: (id: string) => void;
  readonly onRecall: (id: string) => void;
  readonly onRemove: (id: string) => void;
  readonly testID?: string;
}

/**
 * Up-to-3 pending follow-up queue stack shown while a session is streaming.
 * Each item supports Steer (interrupt & send now), Recall (back to composer draft), and Remove.
 */
export function PendingQueueBar(props: PendingQueueBarProps) {
  return (
    <If when={props.items.length > 0 || Boolean(props.limitReachedNotice)}>
      <View
        testID={props.testID ?? "pending-queue-bar"}
        style={{
          borderRadius: RADIUS.overlay,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          padding: 10,
          gap: 8,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
              {ct("conv.queueTitle")}
            </Text>
            <CountBadge
              count={props.items.length}
              tone={props.items.length >= MAX_PENDING_QUEUE ? "warn" : "default"}
            />
          </View>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {`${props.items.length}/${MAX_PENDING_QUEUE}`}
          </Text>
        </View>

        <If when={Boolean(props.limitReachedNotice)}>
          <InlineBanner tone="warn" testID="pending-queue-limit-banner">
            {ct("conv.queueFull", { max: MAX_PENDING_QUEUE })}
          </InlineBanner>
        </If>

        <Each of={props.items} key={(item) => item.id}>
          {(item, index) => (
            <View
              testID={`queue-item-${item().id}`}
              style={{
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingHorizontal: SPACE.mdOptical,
                paddingVertical: SPACE.sm,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <Text
                style={{
                  numberOfLines: 1,
                  fontSize: 12,
                  color: palette().ink,
                  flex: 1,
                }}
              >
                {`${index() + 1}. ${item().text}`}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <ActionChip
                  label={ct("conv.queueSteer")}
                  testID={`queue-steer-${item().id}`}
                  onPress={() => props.onSteer(item().id)}
                />
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID={`queue-recall-${item().id}`}
                  onPress={() => props.onRecall(item().id)}
                >
                  {ct("conv.queueRecall")}
                </V2Button>
                <V2Button
                  variant="ghost"
                  size="xs"
                  testID={`queue-remove-${item().id}`}
                  onPress={() => props.onRemove(item().id)}
                >
                  {ct("conv.queueRemove")}
                </V2Button>
              </View>
            </View>
          )}
        </Each>
      </View>
    </If>
  );
}
