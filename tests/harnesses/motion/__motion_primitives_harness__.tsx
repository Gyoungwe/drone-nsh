import { host, mount, signal, Text, View } from "nsh";
import {
  BreathingPulse,
  IconSwap,
  RevealCard,
  RollingNumber,
  setReducedMotionOverrideForTests,
  SlidingIndicator,
} from "../../../src/motion";
import { V2Button } from "../../../src/primitives/V2Button";
import { applyDroneTheme, palette, setDroneThemePreset } from "../../../src/theme";

interface MotionHarnessParams {
  /** Values the `step-<i>` buttons switch the RollingNumber to (`null` = empty). */
  readonly values?: readonly (number | null)[];
  /** Optional exact display text per value (same index). */
  readonly formatted?: readonly string[];
  readonly suffix?: string;
}

const params = ((host.params as unknown as MotionHarnessParams | undefined) ?? {});
const values = params.values ?? [0, 1];
applyDroneTheme();

const index = signal(0);
const pending = signal(false);
const show = signal(true);
const exited = signal(0);
const iconKey = signal("copy");
const pulse = signal(true);
const indicator = signal({ x: 0, width: 40 });
const mountReveal = signal(true);

function Btn(props: { id: string; label: string; onPress: () => void }) {
  return (
    <V2Button size="xs" testID={props.id} onPress={props.onPress}>
      {props.label}
    </V2Button>
  );
}

mount(() => (
  <View style={{ flex: 1, padding: 16, gap: 8, backgroundColor: palette().canvas }}>
    <RollingNumber
      testID="rn"
      value={values[index()] ?? null}
      formatted={params.formatted?.[index()]}
      suffix={params.suffix}
      pending={pending()}
      fontSize={14}
    />
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
      {values.map((_, i) => (
        <Btn id={`step-${i}`} label={`step ${i}`} onPress={() => index.set(i)} />
      ))}
      <Btn id="pending-on" label="pending on" onPress={() => pending.set(true)} />
      <Btn id="pending-off" label="pending off" onPress={() => pending.set(false)} />
      <Btn id="reduce-on" label="reduce on" onPress={() => setReducedMotionOverrideForTests(true)} />
      <Btn id="reduce-off" label="reduce off" onPress={() => setReducedMotionOverrideForTests(null)} />
      <Btn id="toggle-show" label="toggle show" onPress={() => show.set(!show())} />
      <Btn id="icon-check" label="icon check" onPress={() => iconKey.set("check")} />
      <Btn id="icon-copy" label="icon copy" onPress={() => iconKey.set("copy")} />
      <Btn id="pulse-off" label="pulse off" onPress={() => pulse.set(false)} />
      <Btn id="indicator-wide" label="wide" onPress={() => indicator.set({ x: 60, width: 96 })} />
      <Btn id="theme-warm" label="warm" onPress={() => setDroneThemePreset("warm-alabaster", { persist: false })} />
      <Btn id="theme-glass" label="glass" onPress={() => setDroneThemePreset("light-glass", { persist: false })} />
      <Btn id="unmount-reveal" label="unmount reveal" onPress={() => { show.set(false); mountReveal.set(false); }} />
    </View>
    <If when={mountReveal()}>
      <RevealCard testID="reveal" show={show()} onExited={() => exited.set(exited() + 1)}>
        <Text>reveal body</Text>
      </RevealCard>
    </If>
    <Text testID="exited-count">{`exited:${exited()}`}</Text>
    <IconSwap
      testID="icon"
      swapKey={iconKey()}
      render={(k) => <Text testID={`glyph-${k}`}>{k}</Text>}
    />
    <BreathingPulse testID="pulse" active={pulse()} color={palette().ok} />
    <View testID="pill-track" style={{ height: 30, width: 240 }}>
      <SlidingIndicator
        testID="pill"
        variant="pill"
        x={indicator().x}
        width={indicator().width}
        color={palette().surfaceSubtle}
      />
    </View>
    <View testID="bar-track" style={{ height: 60, width: 20 }}>
      <SlidingIndicator
        testID="bar"
        variant="bar"
        x={0}
        y={indicator().x}
        width={3}
        color={palette().primary}
      />
      <SlidingIndicator
        testID="underline"
        variant="underline"
        x={indicator().x}
        width={indicator().width}
        color={palette().primary}
      />
    </View>
  </View>
));
