import { mount, signal, View } from "nsh";
import { Button } from "nsh/base";
import {
  resetBotAvatarStoreForTest,
  setLocalBotAvatarOverride,
} from "../../../src/app/bot-avatar-store";
import type { SessionActivityKind } from "../../../src/client/protocol.generated";
import { BloubInsectAvatar } from "../../../src/primitives";
import {
  resetBotAvatarPrefsForTest,
  setBotAvatarLiveEyes,
  setBotAvatarStyle,
  type BotAvatarStyle,
} from "../../../src/theme/bot-avatar-prefs";

function BloubAvatarHarness() {
  resetBotAvatarPrefsForTest("plush", true);
  resetBotAvatarStoreForTest();

  const botId = signal<string>("main");
  const size = signal<number>(32);
  const liveEyes = signal<boolean>(true);
  const activityKind = signal<SessionActivityKind | undefined>(undefined);
  const ambientBreathing = signal<boolean>(false);
  const styleOverride = signal<BotAvatarStyle | undefined>(undefined);

  return (
    <View style={{ padding: 16, gap: 12 }}>
      <BloubInsectAvatar
        testID="main-avatar"
        id={botId()}
        size={size()}
        liveEyes={liveEyes()}
        activityKind={activityKind()}
        ambientBreathing={ambientBreathing()}
        styleOverride={styleOverride()}
        tooltipLabel="Main Assistant"
      />
      <BloubInsectAvatar
        testID="custom-label-avatar"
        id="literature"
        size={28}
        liveEyes={true}
        accessibilityLabel="Custom Literature Label"
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button testID="btn-style-plush" onPress={() => setBotAvatarStyle("plush", { persist: false })}>Plush</Button>
        <Button testID="btn-style-flat" onPress={() => setBotAvatarStyle("flat", { persist: false })}>Flat</Button>
        <Button testID="btn-style-sticker" onPress={() => setBotAvatarStyle("sticker", { persist: false })}>Sticker</Button>
        <Button testID="btn-style-led" onPress={() => setBotAvatarStyle("led", { persist: false })}>LED</Button>
        <Button testID="btn-live-off" onPress={() => setBotAvatarLiveEyes(false, { persist: false })}>LiveOff</Button>
        <Button testID="btn-live-on" onPress={() => setBotAvatarLiveEyes(true, { persist: false })}>LiveOn</Button>
        <Button testID="btn-size-24" onPress={() => size.set(24)}>Size24</Button>
        <Button testID="btn-size-32" onPress={() => size.set(32)}>Size32</Button>
        <Button testID="btn-size-60" onPress={() => size.set(60)}>Size60</Button>
        <Button testID="btn-act-thinking" onPress={() => activityKind.set("thinking")}>Think</Button>
        <Button testID="btn-act-done" onPress={() => activityKind.set("done")}>Done</Button>
        <Button testID="btn-breath-on" onPress={() => ambientBreathing.set(true)}>BreathOn</Button>
        <Button testID="btn-override-mantis" onPress={() => setLocalBotAvatarOverride("main", "mantis")}>Mantis</Button>
        <Button testID="btn-style-override-flat" onPress={() => styleOverride.set("flat")}>OverrideFlat</Button>
      </View>
    </View>
  );
}

mount(BloubAvatarHarness);
