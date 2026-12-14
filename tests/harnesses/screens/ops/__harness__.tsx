import { createMockFixtureDriver } from "../../../mocks";
import { mount, signal, Text, View } from "nsh";

import { language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette, type InsectId } from "../../../../src/theme";
import { CommandPalette, type ScreenId } from "../../../../src/screens/command";
import { SquadronScheduleScreen, type SquadronTabId } from "../../../../src/screens/ops/SquadronScheduleScreen";

export default function OpsSettingsCmdHarness() {
  applyDroneTheme();

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const opsOpen = signal(false);
  const opsTab = signal<SquadronTabId>("bots");
  const cmdOpen = signal(false);

  const activeScreen = signal<ScreenId>("home");
  const activeBot = signal<InsectId>("bee");
  const lastEvent = signal("ready");

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 16, gap: 10 }}>
      <Text testID="harness-theme">{`theme:${palette().scheme}`}</Text>
      <Text testID="harness-lang">{`lang:${language()}`}</Text>
      <Text testID="harness-screen">{`screen:${activeScreen()}`}</Text>
      <Text testID="harness-bot">{`bot:${activeBot()}`}</Text>
      <Text testID="harness-last-event">{lastEvent()}</Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <V2Button testID="open-cmd-btn" size="sm" onPress={() => cmdOpen.set(true)}>
          Open Cmd
        </V2Button>
      </View>

      <If when={opsOpen()}>
        <SquadronScheduleScreen
          client={client}
          activeTab={opsTab()}
          onSelectBot={(botId) => {
            activeBot.set(botId);
            lastEvent.set(`ops-bot:${botId}`);
          }}
        />
      </If>

      <CommandPalette
        open={cmdOpen()}
        onClose={() => cmdOpen.set(false)}
        activeScreen={activeScreen()}
        activeBotId={activeBot()}
        actions={{
          onNavigateScreen: (screen) => {
            activeScreen.set(screen);
            lastEvent.set(`cmd-nav:${screen}`);
          },
          onNewSession: () => lastEvent.set("cmd-new-session"),
          onSelectBot: (botId) => {
            activeBot.set(botId);
            lastEvent.set(`cmd-bot:${botId}`);
          },
          onOpenOps: (tab) => {
            opsTab.set(tab === "compute" || tab === "schedules" ? tab : "bots");
            opsOpen.set(true);
            lastEvent.set(`cmd-ops:${tab ?? "bots"}`);
          },
          onOpenSettings: () => {
            lastEvent.set("cmd-settings");
          },
        }}
      />
    </View>
  );
}

mount(OpsSettingsCmdHarness);
