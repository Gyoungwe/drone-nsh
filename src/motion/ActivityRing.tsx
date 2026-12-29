import { Animated, Canvas, cleanup, computed, createAnimatedValue, effect, untracked, View } from "nsh";
import { Icon } from "nsh-icon";
import type { SessionActivityKind } from "../client";
import { UiIcon } from "../primitives";
import { palette } from "../theme";
import { defaultActivityLabel, resolveActivityGlyph } from "./activity-icons";
import { motionAllowed, motionReduced } from "./env";
import { IconSwap } from "./IconSwap";
import { createSpringMotion, springTo } from "./springs";
import { DURATION } from "./tokens";

export const ACTIVITY_RING_CYCLE_MS = 900;
export const ACTIVITY_RING_FPS = 30;
export const ACTIVITY_RING_COMPACT_SCALE = 0.66;
export const ACTIVITY_RING_EXPANDED_SCALE = 1;
const WARN_BREATHE_LOW_OPACITY = 0.62;
const WARN_BREATHE_FPS = 30;
const RUNNING_ARC_SWEEP = Math.PI * 0.85;

export interface ActivityRingProps {
  /** Semantic research activity state driving ring size, color, spin, and inner glyph. */
  readonly kind: SessionActivityKind;
  /** Fixed square outer slot in points (`22` for sidebar rows, `18` for rail/tabs/process/inspector). */
  readonly size?: 18 | 22;
  /** Accessible label for screen readers (defaults to localized `kind` label). */
  readonly accessibilityLabel?: string;
  readonly testID?: string;
}

export const isActivityRingExpanded = (kind: SessionActivityKind): boolean => kind !== "thinking";
export const isActivityRingSpinning = (kind: SessionActivityKind): boolean =>
  kind !== "waiting_user" && kind !== "done" && kind !== "error";

function ringColors(kind: SessionActivityKind) {
  const p = palette();
  if (kind === "waiting_user") return { track: p.warn, fill: p.warnSurface, arc: p.warn, solid: true };
  if (kind === "done") return { track: p.ok, fill: p.okSurface, arc: p.ok, solid: true };
  if (kind === "error") return { track: p.destructive, fill: p.destructiveSurface, arc: p.destructive, solid: true };
  return { track: p.border, fill: null, arc: p.stream.mid, solid: false };
}

function renderGlyph(kind: SessionActivityKind, glyphSize: () => number) {
  const spec = () => resolveActivityGlyph(kind);
  const mode = () => spec().mode;
  return (
    <>
      <If when={mode() === "none"}>
        <View style={{ width: glyphSize(), height: glyphSize(), pointerEvents: "none" }} />
      </If>
      <If when={mode() === "ui"}>
        {(() => {
          const s = () => spec() as Extract<ReturnType<typeof resolveActivityGlyph>, { mode: "ui" }>;
          return <UiIcon name={s().name} size={glyphSize()} color={s().color} strokeWidth={s().strokeWidth} />;
        })()}
      </If>
      <If when={mode() === "svg"}>
        {(() => {
          const s = () => spec() as Extract<ReturnType<typeof resolveActivityGlyph>, { mode: "svg" }>;
          return (
            <View style={{ width: glyphSize(), height: glyphSize(), alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
              <Icon icon={s().uri} size={glyphSize()} label={null} />
            </View>
          );
        })()}
      </If>
    </>
  );
}

/**
 * Native 60fps semantic activity ring with fixed outer slot (zero layout reflow):
 * `thinking` compact hollow ring (`scale 0.66`) ↔ tool expanded ring (`scale 1.0`) via `snap` spring,
 * `IconSwap` center glyph cross-fade (zero blur), amber breathing `?` for `waiting_user`,
 * pine `✓` for `done`, brick `!` for `error`, and full `motionReduced()` compliance.
 */
export function ActivityRing(props: ActivityRingProps) {
  const size = () => props.size ?? 18;
  const glyphSize = () => (size() >= 22 ? 12 : 11);
  const initialExpanded = untracked(() => isActivityRingExpanded(props.kind));

  const expanded = computed(() => isActivityRingExpanded(props.kind));
  const breathing = computed(() => props.kind === "waiting_user" && motionAllowed());
  const spinning = computed(() => isActivityRingSpinning(props.kind) && motionAllowed());

  const shellMotion = createSpringMotion({ scale: initialExpanded ? ACTIVITY_RING_EXPANDED_SCALE : ACTIVITY_RING_COMPACT_SCALE });
  const breatheMotion = createSpringMotion({ opacity: 1 });
  const angle = createAnimatedValue(0);

  effect(() => {
    const scale = expanded() ? ACTIVITY_RING_EXPANDED_SCALE : ACTIVITY_RING_COMPACT_SCALE;
    void springTo(shellMotion, { scale }, "snap", { instant: motionReduced() });
  });

  effect(() => {
    if (breathing()) {
      void breatheMotion.play({
        keyframes: { opacity: [1, WARN_BREATHE_LOW_OPACITY, 1] },
        duration: DURATION.loop,
        iterations: "infinite",
        easing: "easeInOut",
        frameRate: WARN_BREATHE_FPS,
      });
      cleanup(() => breatheMotion.stop());
      return;
    }
    void springTo(breatheMotion, { opacity: 1 }, "snap", { instant: motionReduced() });
  });

  effect(() => {
    if (!spinning()) {
      void angle.stop();
      angle.set(-Math.PI / 2);
      return;
    }
    angle.set(0);
    const spin = Animated.loop(
      Animated.timing(angle, {
        toValue: Math.PI * 2,
        duration: ACTIVITY_RING_CYCLE_MS,
        easing: "linear",
        frameRate: ACTIVITY_RING_FPS,
      }),
    );
    spin.start();
    cleanup(() => { spin.stop(); void angle.stop(); });
  });

  cleanup(() => { shellMotion.stop(); breatheMotion.stop(); });

  const fillSlotStyle = () => ({
    position: "absolute" as const,
    left: 0,
    top: 0,
    width: size(),
    height: size(),
    alignItems: "center" as const,
    justifyContent: "center" as const,
    pointerEvents: "none" as const,
  });

  return (
    <View
      testID={props.testID}
      role={isActivityRingSpinning(props.kind) ? "progressbar" : "status"}
      accessibilityLabel={props.accessibilityLabel ?? defaultActivityLabel(props.kind)}
      style={{ width: size(), height: size(), flexShrink: 0, alignItems: "center", justifyContent: "center", pointerEvents: "none" }}
    >
      <View testID={props.testID ? `${props.testID}-shell` : undefined} style={{ ...fillSlotStyle(), ...shellMotion.style }}>
        <View style={{ ...fillSlotStyle(), opacity: breatheMotion.opacity }}>
          <Canvas
            style={{ width: size(), height: size() }}
            draw={(cx) => {
              const s = size();
              const center = s / 2;
              const lineWidth = s >= 22 ? 1.8 : 1.6;
              const radius = center - lineWidth;
              const colors = ringColors(props.kind);
              cx.clearRect(0, 0, s, s);
              if (colors.solid) {
                cx.beginPath();
                cx.arc(center, center, radius, 0, Math.PI * 2);
                if (colors.fill) { cx.fillStyle = colors.fill; cx.fill(); }
                cx.strokeStyle = colors.track;
                cx.lineWidth = lineWidth;
                cx.stroke();
                return;
              }
              cx.beginPath();
              cx.strokeStyle = colors.track;
              cx.lineWidth = lineWidth;
              cx.arc(center, center, radius, 0, Math.PI * 2);
              cx.stroke();
              cx.beginPath();
              cx.strokeStyle = colors.arc;
              cx.lineWidth = lineWidth;
              if (motionAllowed()) cx.arc(center, center, radius, angle, Animated.add(angle, RUNNING_ARC_SWEEP));
              else cx.arc(center, center, radius, -Math.PI / 2, Math.PI / 2);
              cx.stroke();
            }}
          />
          <View testID={props.testID ? `${props.testID}-glyph` : undefined} style={fillSlotStyle()}>
            <IconSwap swapKey={props.kind} size={glyphSize()} render={(k) => renderGlyph(k as SessionActivityKind, glyphSize)} />
          </View>
        </View>
      </View>
    </View>
  );
}
