import { Text, View } from "nsh";
import { shouldHideBotTextLabel } from "../../app/bot-avatar-store";
import type { SessionActivityKind } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { displayMemberId } from "./research-plan-receipts";

export interface MemberCapsuleProps {
  /** Raw member id (`@hic-scaffold`, `scheduler`, …); empty falls back to the coordinator. */
  readonly memberId?: string;
  /** Preset insect bot ID for ephemeral workers (`@hic-scaffold` -> `analysis`/`beetle`). */
  readonly presetBotId?: string;
  /** True when the member is an ephemeral Swarm worker whose `@memberId` must stay visible. */
  readonly ephemeral?: boolean;
  /** Icon sizing tier: `sm` (24px) for feeds/overview, `md` (28-32px) for member cards. */
  readonly size?: "sm" | "md";
  /** Enable zero-WebGL live eyes for active Swarm members. */
  readonly liveEyes?: boolean;
  /** Activity kind synced with Item #672 `ActivityRing`. */
  readonly activityKind?: SessionActivityKind;
  readonly testID?: string;
}

/**
 * Swarm member identity badge backed by Bloub 5-insect avatars:
 * - Lead / coordinator (`scheduler` / `main` / `bee`): enlarged icon only + tooltip (no redundant text).
 * - Ephemeral workers (`@xxx`): species Bloub icon (via `presetBotId`) + `@memberId` pill.
 * - Sub-bots / custom members: Bloub icon + compact member pill.
 */
export function MemberCapsule(props: MemberCapsuleProps) {
  const p = () => palette();
  const id = () => displayMemberId(props.memberId);
  const isEphemeral = () => Boolean(props.ephemeral) || id().startsWith("@");
  const hideText = () =>
    shouldHideBotTextLabel("swarm", props.memberId ?? id(), { ephemeral: isEphemeral() });
  const iconSize = () => {
    if (props.size === "md") return props.liveEyes ? 32 : 28;
    return hideText() ? 26 : 24;
  };
  const tooltipText = () => {
    if (hideText()) {
      return language() === "zh" ? "主控 · 统筹调度" : "Coordinator · Lead";
    }
    return id();
  };

  return (
    <If
      when={hideText()}
      else={
        <View
          testID={props.testID}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.smOptical,
            minHeight: iconSize() + 2,
            paddingLeft: SPACE.xxs,
            paddingRight: SPACE.sm,
            borderRadius: RADIUS.pill,
            backgroundColor: p().paperTint,
            flexShrink: 0,
            maxWidth: 196,
          }}
        >
          <BloubInsectAvatar
            id={props.presetBotId ?? props.memberId ?? id()}
            size={iconSize()}
            liveEyes={Boolean(props.liveEyes)}
            activityKind={props.activityKind}
            accessibilityLabel={tooltipText()}
            tooltipLabel={tooltipText()}
          />
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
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
      }
    >
      <View
        testID={props.testID}
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <BloubInsectAvatar
          id={props.presetBotId ?? props.memberId ?? id()}
          size={iconSize()}
          liveEyes={Boolean(props.liveEyes)}
          activityKind={props.activityKind}
          accessibilityLabel={tooltipText()}
          tooltipLabel={tooltipText()}
        />
      </View>
    </If>
  );
}
