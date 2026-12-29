import { host, mount, signal, Text, View } from "nsh";
import { createMockFixtureDriver } from "../../../mocks";
import type { DroneSettingsSnapshot } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { ExtensionsSettingsScreen } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { applyDroneTheme, palette, setDroneThemePreset, type DroneThemePreset } from "../../../../src/theme";

interface PendingPatch {
  readonly patch: Partial<DroneSettingsSnapshot>;
  readonly resolve: (snap: DroneSettingsSnapshot) => void;
  readonly reject: (err: Error) => void;
}

export default function CompactionThresholdHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    initialCap?: number | null;
    initialAutoCompact?: boolean;
    failPatch?: boolean;
    failMessage?: string;
    patchMode?: "normal" | "deferred" | "sync-throw";
    language?: Language;
    themePreset?: DroneThemePreset;
    stageWidth?: number;
    showDebugBar?: boolean;
  };

  if (params.language) setLanguage(params.language);
  if (params.themePreset) setDroneThemePreset(params.themePreset, { persist: false });

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const shouldFail = signal(Boolean(params.failPatch));
  const syncThrow = signal(params.patchMode === "sync-throw");
  const activeTab = signal<"appearance" | "about">("appearance");
  const patchLog = signal<string[]>([]);
  const pendingCount = signal(0);
  const pendingQueue: PendingPatch[] = [];

  let currentSettings: DroneSettingsSnapshot = {
    language: (params.language ?? "zh") as "zh" | "en",
    defaultModel: "anthropic/claude-opus-4-6",
    autoCompact: params.initialAutoCompact ?? true,
    compactionMaxTriggerTokens: params.initialCap === undefined ? null : params.initialCap,
    permissionMode: "default",
  };

  const applyPatch = (patch: Partial<DroneSettingsSnapshot>): DroneSettingsSnapshot => {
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

  client.settings.get = async () => ({ ...currentSettings });
  client.settings.patch = ((patch: Partial<DroneSettingsSnapshot>) => {
    patchLog.update((prev) => [...prev, JSON.stringify(patch)]);
    if (syncThrow()) {
      throw new Error(params.failMessage ?? "INVALID_ARGS: invalid threshold");
    }
    if (params.patchMode === "deferred" && "compactionMaxTriggerTokens" in patch) {
      return new Promise<DroneSettingsSnapshot>((resolve, reject) => {
        pendingQueue.push({ patch, resolve, reject });
        pendingCount.set(pendingQueue.length);
      });
    }
    if (shouldFail()) {
      return Promise.reject(new Error(params.failMessage ?? "Simulated compaction threshold save failure"));
    }
    return Promise.resolve(applyPatch(patch));
  }) as typeof client.settings.patch;

  const settleAt = (idx: number, mode: "resolve" | "reject") => {
    const entry = pendingQueue[idx];
    if (!entry) return;
    if (mode === "resolve") {
      entry.resolve(applyPatch(entry.patch));
    } else {
      entry.reject(new Error(params.failMessage ?? `Deferred failure #${idx}`));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={params.showDebugBar !== false}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 4 }}>
          <Text testID="harness-patch-count">{`patches:${patchLog().length}`}</Text>
          <Text testID="harness-pending-count">{`pending:${pendingCount()}`}</Text>
          <Text testID="harness-patch-log">{patchLog().join("|")}</Text>
          <If when={params.patchMode === "deferred" || params.patchMode === "sync-throw"}>
            <V2Button testID="harness-clear-fail" size="sm" onPress={() => { shouldFail.set(false); syncThrow.set(false); }}>ok</V2Button>
            <V2Button testID="harness-resolve-0" size="sm" onPress={() => settleAt(0, "resolve")}>r0</V2Button>
            <V2Button testID="harness-reject-0" size="sm" onPress={() => settleAt(0, "reject")}>e0</V2Button>
            <V2Button testID="harness-resolve-1" size="sm" onPress={() => settleAt(1, "resolve")}>r1</V2Button>
            <V2Button testID="harness-reject-1" size="sm" onPress={() => settleAt(1, "reject")}>e1</V2Button>
            <V2Button testID="harness-resolve-2" size="sm" onPress={() => settleAt(2, "resolve")}>r2</V2Button>
            <V2Button testID="harness-reject-2" size="sm" onPress={() => settleAt(2, "reject")}>e2</V2Button>
            <V2Button testID="harness-reject-3" size="sm" onPress={() => settleAt(3, "reject")}>e3</V2Button>
            <V2Button testID="harness-switch-tab" size="sm" onPress={() => activeTab.set(activeTab() === "appearance" ? "about" : "appearance")}>tab</V2Button>
          </If>
        </View>
      </If>
      <ExtensionsSettingsScreen
        testID="screen-settings"
        stageWidth={params.stageWidth}
        client={client}
        connectionState="connected"
        activeTab={activeTab()}
      />
    </View>
  );
}

mount(CompactionThresholdHarness);
