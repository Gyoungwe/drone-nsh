import { Image, View } from "nsh";
import { resolveBotInsect } from "../app/bot-avatar-store";
import {
  getInsectEyelessAsset,
  getInsectStaticAsset,
  type CanonicalInsectId,
} from "../assets/insects/registry";
import type { SessionActivityKind } from "../client/protocol.generated";
import { language } from "../i18n";
import { BloubAmbientBreath, BloubLiveEyes, motionAllowed, resolveEyeMood } from "../motion";
import {
  assistantTheme,
  botAvatarLiveEyes,
  botAvatarStyle,
  type BotAvatarStyle,
  type InsectId,
} from "../theme";
import { LabelTooltip } from "./Overlays";

export const BLOUB_LIVE_EYES_MIN_SIZE = 28;
export const BLOUB_DEFAULT_AVATAR_SIZE = 28;

export interface BloubInsectAvatarProps {
  /** Bot ID or Swarm member ID (resolved via `bot-avatar-store` and `normalizeInsectId`). */
  readonly id?: string;
  /** Explicit insect avatar override (takes precedence over store override and `id`). */
  readonly avatar?: InsectId | CanonicalInsectId | string;
  /** Force a specific material style (used by Settings 4-tile live preview). */
  readonly styleOverride?: BotAvatarStyle;
  /** Square icon size in points (default `28`). Sizes `< 28` always use static fast path. */
  readonly size?: number;
  /** Opt in to zero-WebGL live eyes (only active on `plush` + `size >= 28` + `motionAllowed()`). */
  readonly liveEyes?: boolean;
  /** Item #672 `SessionActivityKind` driving 6-mood live-eye choreography. */
  readonly activityKind?: SessionActivityKind;
  /** Optional subtle ambient breathing for the HomeScreen companion insect. */
  readonly ambientBreathing?: boolean;
  /** Accessible label for screen readers (defaults to localized insect role label). */
  readonly accessibilityLabel?: string;
  /** Optional hover tooltip text rendered via `<LabelTooltip>`. */
  readonly tooltipLabel?: string;
  readonly testID?: string;
}

/**
 * Resolve whether `<BloubInsectAvatar>` should mount the zero-WebGL live-eye `<Canvas>` layer
 * or take the single-`<Image>` static fast path.
 */
export function shouldUseBloubLiveEyes(
  effectiveStyle: BotAvatarStyle,
  liveEyesProp: boolean | undefined,
  size: number,
  liveEyesPref: boolean = botAvatarLiveEyes(),
  allowed: boolean = motionAllowed(),
): boolean {
  return (
    effectiveStyle === "plush" &&
    liveEyesPref &&
    Boolean(liveEyesProp) &&
    size >= BLOUB_LIVE_EYES_MIN_SIZE &&
    allowed
  );
}

/**
 * Transparent Bloub 5-insect avatar primitive with zero square colored background:
 * - Static fast path: single `<Image>` across all 4 materials (`plush`, `flat`, `sticker`, `led`).
 * - Live path (`plush` + `liveEyes` + `size >= 28` + `motionAllowed()`): eyeless plush base +
 *   pure UI-thread `<BloubLiveEyes>` `<Canvas>` synced with Item #672 `SessionActivityKind`.
 */
export function BloubInsectAvatar(props: BloubInsectAvatarProps) {
  const size = () => props.size ?? BLOUB_DEFAULT_AVATAR_SIZE;
  const effectiveStyle = () => props.styleOverride ?? botAvatarStyle();
  const insect = () => resolveBotInsect(props.id, props.avatar);
  const mood = () => resolveEyeMood(props.activityKind, insect());
  const useLive = () => shouldUseBloubLiveEyes(effectiveStyle(), props.liveEyes, size());

  const defaultLabel = () => {
    const theme = assistantTheme(insect());
    return language() === "zh" ? theme.labelZh : theme.labelEn;
  };
  const a11yLabel = () => props.accessibilityLabel ?? defaultLabel();
  const baseTestID = () => props.testID ?? `avatar-${insect()}`;

  const avatarContent = () => (
    <View
      style={{
        width: size(),
        height: size(),
        position: "relative",
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <If when={useLive()}>
        <Image
          testID={baseTestID() ? `${baseTestID()}-eyeless` : undefined}
          src={getInsectEyelessAsset(insect())}
          style={{
            width: size(),
            height: size(),
            objectFit: "contain",
          }}
        />
        <BloubLiveEyes
          testID={baseTestID() ? `${baseTestID()}-live-eyes` : undefined}
          insect={insect()}
          size={size()}
          mood={mood()}
          active={useLive()}
        />
      </If>
      <If when={!useLive()}>
        <Image
          testID={baseTestID() ? `${baseTestID()}-static` : undefined}
          src={getInsectStaticAsset(effectiveStyle(), insect())}
          style={{
            width: size(),
            height: size(),
            objectFit: "contain",
          }}
        />
      </If>
    </View>
  );

  return (
    <View
      testID={baseTestID()}
      accessibilityLabel={a11yLabel()}
      tooltip={props.tooltipLabel ? <LabelTooltip label={props.tooltipLabel} /> : undefined}
      style={{
        width: size(),
        height: size(),
        flexShrink: 0,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <If when={Boolean(props.ambientBreathing)}>
        <BloubAmbientBreath
          testID={baseTestID() ? `${baseTestID()}-breath` : undefined}
          active={Boolean(props.ambientBreathing)}
        >
          {avatarContent()}
        </BloubAmbientBreath>
      </If>
      <If when={!props.ambientBreathing}>
        {avatarContent()}
      </If>
    </View>
  );
}
