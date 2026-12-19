import { cleanup, effect, signal, untracked, View, type JSX, type ViewStyle } from "nsh";
import { createSpringMotion, springTo } from "./springs";

export interface RevealCardProps {
  /** Shown (enter on `glide`) or hidden (exit on `snap`, then unmount). */
  show: boolean;
  /** Axis of the small entrance offset (default "y"). */
  axis?: "x" | "y";
  /** Signed entrance offset in points, clamped to -8..8 (default 4). */
  distance?: number;
  /** Also animate the very first mount when `show` starts true (default false: first paint is never choreographed). */
  appear?: boolean;
  /** Called once an exit finished (never when a re-show interrupted it). */
  onExited?: () => void;
  style?: ViewStyle;
  children?: JSX.Element;
  testID?: string;
}

/**
 * Enter / exit wrapper for a solid (never glass) card: opacity + a ≤8pt
 * translate. Re-showing mid-exit retargets the same motion (velocity kept)
 * and keeps the card mounted; a finished exit unmounts it. Interaction is
 * withdrawn the moment `show` turns false. Reduced motion: NSH lands at once.
 */
export function RevealCard(props: RevealCardProps) {
  const distance = () => Math.max(-8, Math.min(8, props.distance ?? 4));
  const channel = () => (props.axis === "x" ? "translateX" : "translateY");
  const initiallyShown = untracked(() => props.show);
  const appear = untracked(() => props.appear === true);
  const start = untracked(() => (initiallyShown && !appear ? 0 : distance()));
  const m = createSpringMotion({
    opacity: initiallyShown && !appear ? 1 : 0,
    [untracked(channel)]: start,
  });
  const present = signal(initiallyShown);
  let generation = 0;
  let first = true;

  effect(() => {
    const show = props.show;
    const ch = channel();
    const d = distance();
    if (first) {
      first = false;
      if (show && appear) void springTo(m, { opacity: 1, [ch]: 0 }, "glide");
      return;
    }
    const g = ++generation;
    if (show) {
      present.set(true);
      void springTo(m, { opacity: 1, [ch]: 0 }, "glide");
      return;
    }
    void springTo(m, { opacity: 0, [ch]: d }, "snap").then(({ finished }) => {
      if (!finished || g !== generation) return;
      present.set(false);
      props.onExited?.();
    });
  });
  cleanup(() => {
    generation++;
    m.stop();
  });

  return (
    <If when={present()}>
      <View
        testID={props.testID}
        accessibilityElementsHidden={!props.show}
        style={{
          ...props.style,
          ...m.style,
          pointerEvents: props.show ? "auto" : "none",
        }}
      >
        {props.children}
      </View>
    </If>
  );
}
