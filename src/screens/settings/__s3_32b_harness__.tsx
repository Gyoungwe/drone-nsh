import { host, mount, signal, View } from "nsh";
import { createMockFixtureDriver } from "../../client";
import { INITIAL_LITERATURE } from "../../client/mock-fixtures";
import { applyDroneTheme, palette } from "../../theme";
import { LiteratureReaderView } from "../literature/LiteratureReaderView";
import { ExtensionsSettingsScreen, type SettingsTabId } from "./ExtensionsSettingsScreen";

export default function SettingsS332bHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    mode?: "settings" | "lit-disabled-models";
    stageWidth?: number;
    layaInitial?: "not_installed" | "ready";
  };

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (params.layaInitial === "not_installed") {
    void client.settings.uninstallLocalLaya?.();
  }

  if (params.mode === "lit-disabled-models") {
    client.settings.listModels = async () => [
      { provider: "anthropic", id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000, enabled: false },
      { provider: "deepseek", id: "deepseek-r1", label: "DeepSeek R1", contextWindow: 128_000, enabled: false },
    ];
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <LiteratureReaderView
          client={client}
          paper={INITIAL_LITERATURE[0]!}
          records={INITIAL_LITERATURE}
          stageWidth={1120}
          qaHistory={[]}
          onAppendQaTurn={() => {}}
          onClose={() => {}}
          onSelectPaper={() => {}}
        />
      </View>
    );
  }

  const activeTab = signal<SettingsTabId>("models");
  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <ExtensionsSettingsScreen
        testID="screen-settings"
        stageWidth={params.stageWidth}
        client={client}
        connectionState="connected"
        activeTab={activeTab()}
        onTabChange={(t) => activeTab.set(t)}
      />
    </View>
  );
}

mount(SettingsS332bHarness);
