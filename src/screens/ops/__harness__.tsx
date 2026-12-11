import { host, mount, signal, Text, View } from "nsh";
import {
  createMockFixtureDriver,
  type ConnectionState,
  type DriverKind,
  type DroneClientConfig,
} from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { applyDroneTheme, palette, resolvedColorScheme, type InsectId } from "../../theme";
import { CommandPalette, type ScreenId } from "../command";
import { SettingsSheet } from "../settings";
import { OpsDrawer, type OpsTabId } from "./OpsDrawer";

export default function OpsSettingsCmdHarness() {
  applyDroneTheme();

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  host.on("emit_job_update", () => {
    client.emitDemoEvent({
      type: "job_updated",
      job: {
        id: "job-4821",
        hostId: "host-hpc-01",
        name: "scvi_lung_gut_v3",
        state: "running",
        progress: 0.92,
        elapsed: "31m 05s",
      },
    });
  });
  const opsOpen = signal(false);
  const opsTab = signal<OpsTabId>("bots");
  const settingsOpen = signal(false);
  const cmdOpen = signal(false);

  const activeDriver = signal<DriverKind>("mock");
  const connectionState = signal<ConnectionState>("connected");
  const activeScreen = signal<ScreenId>("home");
  const activeBot = signal<InsectId>("bee");
  const lastEvent = signal("ready");

  const handleSwitchDriver = (config: DroneClientConfig) => {
    activeDriver.set(config.kind);
    if (config.kind === "mobile-gateway") {
      lastEvent.set(`driver:${config.kind}|${config.gatewayOrigin}|${config.deviceToken}`);
    } else if (config.kind === "mock") {
      lastEvent.set("driver:mock");
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 16, gap: 10 }}>
      <Text testID="harness-theme">{`theme:${resolvedColorScheme()}`}</Text>
      <Text testID="harness-lang">{`lang:${language()}`}</Text>
      <Text testID="harness-screen">{`screen:${activeScreen()}`}</Text>
      <Text testID="harness-bot">{`bot:${activeBot()}`}</Text>
      <Text testID="harness-last-event">{lastEvent()}</Text>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        <V2Button
          testID="open-ops-btn"
          size="sm"
          onPress={() => {
            opsTab.set("bots");
            opsOpen.set(true);
          }}
        >
          Open Ops
        </V2Button>
        <V2Button
          testID="open-settings-btn"
          size="sm"
          onPress={() => settingsOpen.set(true)}
        >
          Open Settings
        </V2Button>
        <V2Button testID="open-cmd-btn" size="sm" onPress={() => cmdOpen.set(true)}>
          Open Cmd
        </V2Button>
        <V2Button
          testID="emit-job-update-btn"
          size="sm"
          onPress={() => {
            client.emitDemoEvent({
              type: "job_updated",
              job: {
                id: "job-4821",
                hostId: "host-hpc-01",
                name: "scvi_lung_gut_v3",
                state: "running",
                progress: 0.92,
                elapsed: "31m 05s",
              },
            });
          }}
        >
          Emit Job Update
        </V2Button>
      </View>

      <OpsDrawer
        open={opsOpen()}
        onClose={() => opsOpen.set(false)}
        client={client}
        initialTab={opsTab()}
        onSelectBot={(botId) => {
          activeBot.set(botId);
          lastEvent.set(`ops-bot:${botId}`);
        }}
        onSelectProject={(project) => {
          lastEvent.set(`ops-project:${project.cwd}`);
        }}
      />

      <SettingsSheet
        open={settingsOpen()}
        onClose={() => settingsOpen.set(false)}
        client={client}
        activeDriverKind={activeDriver()}
        connectionState={connectionState()}
        onSwitchDriver={handleSwitchDriver}
      />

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
            opsTab.set(tab ?? "bots");
            opsOpen.set(true);
            lastEvent.set(`cmd-ops:${tab ?? "bots"}`);
          },
          onOpenSettings: () => {
            settingsOpen.set(true);
            lastEvent.set("cmd-settings");
          },
          onRunStressTest: (turns) => {
            lastEvent.set(`cmd-stress:${turns ?? 200}`);
          },
        }}
      />
    </View>
  );
}

mount(OpsSettingsCmdHarness);
