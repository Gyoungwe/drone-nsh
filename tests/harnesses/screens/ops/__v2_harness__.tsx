import { createMockFixtureDriver } from "../../../mocks";
import { host, mount, signal, Text, View } from "nsh";
import { type ConnectionState } from "../../../../src/client";
import { language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette, type InsectId } from "../../../../src/theme";
import { ExtensionsSettingsScreen, ResourceLibraryScreen, type SettingsTabId } from "../../../../src/screens/settings";
import { SquadronScheduleScreen, type SquadronTabId } from "../../../../src/screens/ops/SquadronScheduleScreen";

export default function OpsSettingsV2Harness() {
  applyDroneTheme();

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const { modelService } = (host.params ?? {}) as { modelService?: "missing" | "error" | "refresh" };
  if (modelService === "missing") delete client.ops.setBotModel;
  if (modelService === "error") client.ops.setBotModel = async () => { throw new Error("ops.setBotModel"); };
  const { assistance } = (host.params ?? {}) as { assistance?: "missing" | "reject" };
  if (assistance === "missing") {
    client.settings.getFastBrain = async () => ({ installed: false, mode: null, keySet: false });
  }
  if (assistance === "reject") {
    client.settings.setFastBrainKey = async key => { throw new Error("rejected " + key); };
  }
  const revision = signal(0);
  if (modelService === "refresh") {
    host.on("disable_model", async () => {
      await client.ops.setBotModel?.("bee", "deepseek/deepseek-r1");
      await client.settings.toggleModelEnabled?.("deepseek-r1", false);
      revision.update(n => n + 1);
    });
  }
  const mode = signal<"squadron" | "settings" | "resources">("squadron");
  const squadronTab = signal<SquadronTabId>("bots");
  const settingsTab = signal<SettingsTabId>("models");
  const connectionState = signal<ConnectionState>("connected");
  const fastBrain = signal(true);
  const lastEvent = signal("ready");
  const enabledModelsCount = signal(3);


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
          <V2Button
            testID="v2-open-resources"
            size="xs"
            variant={mode() === "resources" ? "primary" : "secondary"}
            onPress={() => mode.set("resources")}
          >
            Resources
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
          revision={revision()}
          models={modelService ? [{ provider: "test", id: "one", label: "Study model", enabled: true, contextWindow: 8192 }] : undefined}
          client={client}
          activeTab={squadronTab()}
          onTabChange={(t) => squadronTab.set(t)}
          onSelectBot={(botId: InsectId) => lastEvent.set(`bot:${botId}`)}
        />
      </If>

      <If when={mode() === "settings"}>
        <ExtensionsSettingsScreen
          client={client}
          connectionState={connectionState()}
          activeTab={settingsTab()}
          onTabChange={(t) => settingsTab.set(t)}
          onFastBrainChange={(next) => {
            fastBrain.set(next.installed && next.mode !== null);
            lastEvent.set(`assistance:${next.mode ?? "off"}`);
          }}
          onModelsChanged={(list) => {
            enabledModelsCount.set(list.filter((m) => m.enabled === true).length);
            lastEvent.set(`models:${list.length}`);
          }}
        />
      </If>

      <If when={mode() === "resources"}>
        <ResourceLibraryScreen client={client} connectionState={connectionState()} />
      </If>
    </View>
  );
}

mount(OpsSettingsV2Harness);
