import { mount, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { SessionActivityKind } from "../../../src/client/protocol.generated";
import {
  activeBloubEyeLoopCount,
  ActivityRing,
  BloubLiveEyes,
  BusySpinner,
  isMotionPaused,
  isWindowActive,
  motionAllowed,
  type BloubEyeMood,
} from "../../../src/motion";
import { BloubInsectAvatar } from "../../../src/primitives";
import { BotSelect } from "../../../src/screens/home/BotSelect";
import { BotAvatarStyleCard } from "../../../src/screens/settings/BotAvatarStyleCard";
import { palette, resetBotAvatarPrefsForTest } from "../../../src/theme";

function AntiIdleSpinHarness() {
  resetBotAvatarPrefsForTest("plush", true);
  const mood = signal<BloubEyeMood>("idle");
  const activityKind = signal<SessionActivityKind | undefined>(undefined);
  const slotActive = signal<boolean>(true);

  return (
    <View style={{ padding: 16, gap: 12, backgroundColor: palette().canvas }}>
      <Text testID="telemetry">
        {`loops=${activeBloubEyeLoopCount()};window=${isWindowActive()};paused=${isMotionPaused()};allowed=${motionAllowed()}`}
      </Text>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 48, height: 48, position: "relative" }}>
          <BloubLiveEyes
            testID="direct-eyes"
            insect="bee"
            size={48}
            mood={mood()}
            active={slotActive()}
          />
        </View>
        <BloubInsectAvatar
          testID="avatar-eyes"
          id="dragonfly"
          size={48}
          liveEyes={slotActive()}
          activityKind={activityKind()}
          ambientBreathing={slotActive()}
        />
        <BotSelect
          testID="harness-bot-select"
          value="bee"
          active={slotActive()}
          onChange={() => {}}
        />
        <ActivityRing testID="harness-ring" kind="thinking" size={22} />
        <BusySpinner color={palette().primary} />
      </View>

      <BotAvatarStyleCard testID="harness-style-card" active={slotActive()} />

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <Button testID="btn-mood-idle" onPress={() => { mood.set("idle"); activityKind.set(undefined); }}>Idle</Button>
        <Button testID="btn-mood-thinking" onPress={() => { mood.set("thinking"); activityKind.set("thinking"); }}>Thinking</Button>
        <Button testID="btn-mood-working" onPress={() => { mood.set("working"); activityKind.set("python"); }}>Working</Button>
        <Button testID="btn-mood-done" onPress={() => { mood.set("done"); activityKind.set("done"); }}>Done</Button>
        <Button testID="btn-slot-off" onPress={() => slotActive.set(false)}>SlotOff</Button>
        <Button testID="btn-slot-on" onPress={() => slotActive.set(true)}>SlotOn</Button>
      </View>
    </View>
  );
}

mount(AntiIdleSpinHarness);
