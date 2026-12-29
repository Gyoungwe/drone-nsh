import { host, mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import type { DroneSettingsSnapshot } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { ExtensionsSettingsScreen } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { applyDroneTheme, palette, setDroneThemePreset, type DroneThemePreset } from "../../../../src/theme";

export default function CompactionThresholdHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    initialCap?: number | null;
    initialAutoCompact?: boolean;
    failPatch?: boolean;
    failMessage?: string;
    language?: Language;
    themePreset?: DroneThemePreset;
    stageWidth?: number;
    showDebugBar?: boolean;
  };

  if (params.language) setLanguage(params.language);
  if (params.themePreset) setDroneThemePreset(params.themePreset, { persist: false });

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const shouldFail = signal(Boolean(params.failPatch));
  const patchLog = signal<string[]>([]);

  let currentSettings: DroneSettingsSnapshot = {
    language: (params.language ?? "zh") as "zh" | "en",
    defaultModel: "anthropic/claude-opus-4-6",
    autoCompact: params.initialAutoCompact ?? true,
    compactionMaxTriggerTokens: params.initialCap === undefined ? null : params.initialCap,
    permissionMode: "default",
  };

  client.settings.get = async () => ({ ...currentSettings });
  client.settings.patch = async (patch) => {
    patchLog.update((prev) => [...prev, JSON.stringify(patch)]);
    if (shouldFail()) {
      throw new Error(params.failMessage ?? "Simulated compaction threshold save failure");
    }
    currentSettings = {
      ...currentSettings,
      ...patch,
      compactionMaxTriggerTokens:
        patch.compactionMaxTriggerTokens === 0
          ? null
          : patch.compactionMaxTriggerTokens !== undefined
            ? patch.compactionMaxTriggerTokens
            : currentSettings.compactionMaxTriggerTokens,
    };
    return { ...currentSettings };
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={params.showDebugBar !== false}>
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 4 }}>
          <Text testID="harness-patch-count">{`patches:${patchLog().length}`}</Text>
          <Text testID="harness-patch-log">{patchLog().join("|")}</Text>
        </View>
      </If>
      <ExtensionsSettingsScreen
        testID="screen-settings"
        stageWidth={params.stageWidth}
        client={client}
        connectionState="connected"
        activeTab="appearance"
      />
    </View>
  );
}

mount(CompactionThresholdHarness);
