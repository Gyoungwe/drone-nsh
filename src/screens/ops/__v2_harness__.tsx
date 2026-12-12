import { mount, signal, Text, View } from "nsh";
import {
  createMockFixtureDriver,
  type ConnectionState,
  type DriverKind,
  type DroneClientConfig,
} from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { applyDroneTheme, palette, type InsectId } from "../../theme";
import { ExtensionsSettingsScreen, type SettingsTabId } from "../settings";
import { SquadronScheduleScreen, type SquadronTabId } from "./SquadronScheduleScreen";

export default function OpsSettingsV2Harness() {
  applyDroneTheme();

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const mode = signal<"squadron" | "settings">("squadron");
  const squadronTab = signal<SquadronTabId>("bots");
  const settingsTab = signal<SettingsTabId>("models");
  const activeDriver = signal<DriverKind>("mock");
  const connectionState = signal<ConnectionState>("connected");
  const fastBrain = signal(true);
  const lastEvent = signal("ready");
  const enabledModelsCount = signal(3);

  const handleSwitchDriver = (config: DroneClientConfig) => {
    activeDriver.set(config.kind);
    lastEvent.set(`driver:${config.kind}`);
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", gap: 6 }}>
          <V2Button
            testID="v2-open-squadron"
            size="xs"
            variant={mode() === "squadron" ? "primary" : "secondary"}
            onPress={() => mode.set("squadron")}
          >
            Squadron
          </V2Button>
          <V2Button
            testID="v2-open-settings"
            size="xs"
            variant={mode() === "settings" ? "primary" : "secondary"}
            onPress={() => mode.set("settings")}
          >
            Settings
          </V2Button>
        </View>
        <View style={{ flexDirection: "row", gap: 10 }}>
          <Text testID="v2-lang">{`lang:${language()}`}</Text>
          <Text testID="v2-fastbrain">{`fb:${fastBrain() ? "on" : "off"}`}</Text>
          <Text testID="v2-enabled-models">{`models-enabled:${enabledModelsCount()}`}</Text>
          <Text testID="v2-last-event">{lastEvent()}</Text>
        </View>
      </View>

      <If when={mode() === "squadron"}>
        <SquadronScheduleScreen
          client={client}
          activeTab={squadronTab()}
          onTabChange={(t) => squadronTab.set(t)}
          onSelectBot={(botId: InsectId) => lastEvent.set(`bot:${botId}`)}
        />
      </If>

      <If when={mode() === "settings"}>
        <ExtensionsSettingsScreen
          client={client}
          activeDriverKind={activeDriver()}
          connectionState={connectionState()}
          activeTab={settingsTab()}
          onTabChange={(t) => settingsTab.set(t)}
          fastBrainEnabled={fastBrain()}
          onFastBrainChange={(next) => {
            fastBrain.set(next);
            lastEvent.set(`fastbrain:${next}`);
          }}
          onSwitchDriver={handleSwitchDriver}
          onModelsChanged={(list) => {
            enabledModelsCount.set(list.filter((m) => m.enabled !== false).length);
            lastEvent.set(`models:${list.length}`);
          }}
        />
      </If>
    </View>
  );
}

mount(OpsSettingsV2Harness);
