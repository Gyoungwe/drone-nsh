import { cleanup, effect, signal, untracked, View, type JSX } from "nsh";
import { createCadenceGate, motionReduced } from "./env";
import { DURATION } from "./tokens";
import { createSpringMotion, springTo } from "./springs";

export interface IconSwapProps {
  /** Identity of what is shown ("copy" → "check"); a change cross-fades. */
  swapKey: string;
  /** Draws the content for a key; lets the outgoing layer keep its old glyph. */
  render?: (key: string) => JSX.Element;
  /** Content for the current key when `render` is not given (no cross-fade: the single layer pops in). */
  children?: JSX.Element;
  /** Fixed square box in points (default 16): swaps never change layout or hit area. */
  size?: number;
  testID?: string;
}

const OUT_SCALE = 0.85;

/**
 * Two-slot icon cross-fade in a fixed box: incoming opacity 0→1 + scale
 * 0.85→1, outgoing the reverse, both on `snap`; the outgoing layer unmounts
 * once its exit finishes. A third rapid swap reuses the fading slot from
 * where it is (velocity kept). Key-repeat bursts (<90ms) land at once.
 * Reduced motion: NSH lands every play at once.
 */
export function IconSwap(props: IconSwapProps) {
  const size = () => props.size ?? 16;
  const initialKey = untracked(() => props.swapKey);
  const keys = [signal<string | null>(initialKey), signal<string | null>(null)] as const;
  const motions = [
    createSpringMotion({ opacity: 1, scale: 1 }),
    createSpringMotion({ opacity: 0, scale: OUT_SCALE }),
  ] as const;
  const generations = [0, 0];
  const activeSlot = signal<0 | 1>(0);
  let shownKey = initialKey;
  const rapid = createCadenceGate();

  effect(() => {
    const key = props.swapKey;
    if (key === shownKey) return;
    shownKey = key;
    const instant = rapid();
    if (!props.render) {
      if (instant || untracked(motionReduced)) {
        void springTo(motions[0], { opacity: 1, scale: 1 }, "snap", { instant: true });
        return;
      }
      // Single layer: a short dip-and-pop that ends at rest (opacity 1, scale 1).
      void motions[0].play({
        keyframes: { opacity: [0.4, 1], scale: [OUT_SCALE, 1] },
        duration: DURATION.micro,
        easing: "easeOut",
      });
      return;
    }
    const outgoing = untracked(activeSlot);
    const incoming: 0 | 1 = outgoing === 0 ? 1 : 0;
    activeSlot.set(incoming);
    keys[incoming].set(key);
    generations[incoming]++;
    const g = ++generations[outgoing];
    void springTo(motions[incoming], { opacity: 1, scale: 1 }, "snap", { instant });
    void springTo(motions[outgoing], { opacity: 0, scale: OUT_SCALE }, "snap", { instant }).then(
      ({ finished }) => {
        if (finished && g === generations[outgoing] && outgoing !== untracked(activeSlot)) keys[outgoing].set(null);
      },
    );
  });
  cleanup(() => {
    generations[0]++;
    generations[1]++;
    motions[0].stop();
    motions[1].stop();
  });

  const layer = (i: 0 | 1) => (
    <View
      accessibilityElementsHidden={i !== activeSlot()}
      style={{
        position: "absolute",
        left: 0,
        top: 0,
        width: size(),
        height: size(),
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
        ...motions[i].style,
      }}
    >
      <If when={props.render} else={i === 0 ? props.children : undefined}>
        <Each of={keys[i]() === null ? [] : [keys[i]()!]} key={(k) => k}>
          {(k) => props.render!(k())}
        </Each>
      </If>
    </View>
  );

  return (
    <View testID={props.testID} style={{ width: size(), height: size() }}>
      {layer(0)}
      {layer(1)}
    </View>
  );
}
