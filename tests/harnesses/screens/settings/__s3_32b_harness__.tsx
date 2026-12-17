import { createMockFixtureDriver } from "../../../mocks";
import { host, mount, signal, Text, View } from "nsh";
import { type InstallMethod, type LocalLayaStatusView } from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { INITIAL_LITERATURE } from "../../../mocks/mock-fixtures";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { LiteratureReaderView } from "../../../../src/screens/literature/LiteratureReaderView";
import { ExtensionsSettingsScreen, type SettingsTabId } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { ResourceLibraryScreen, resourceLibraryTab, resourceTabForSettingsTab } from "../../../../src/screens/settings/ResourceLibraryScreen";
import { TaskAssistance } from "../../../../src/screens/settings/TaskAssistance";

export default function SettingsS332bHarness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    mode?:
      | "settings"
      | "lit-disabled-models"
      | "lit-model-rollback"
      | "models-patch-rollback"
      | "laya-cancel-and-unmount"
      | "usage-unsupported"
      | "usage-long-model";
    stageWidth?: number;
    layaInitial?: "not_installed" | "ready";
    initialTab?: SettingsTabId;
    initialUsageSelectedDate?: string | null;
    initialConnectorCatalogOpen?: boolean;
    initialConnectorCatalogConfirmId?: string;
    installMethod?: InstallMethod;
    language?: Language;
    quotaMode?: "refresh" | "refresh-fail";
  };

  if (params.language) {
    setLanguage(params.language);
  }

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (params.installMethod && client.updates) {
    const origStatus = client.updates.status.bind(client.updates);
    client.updates.status = async () => ({
      ...(await origStatus()),
      installMethod: params.installMethod!,
      homebrewAvailable: params.installMethod === "homebrew-cask",
    });
  }

  // Quota refresh: count real statusBar.quota calls; later reads return new numbers (or fail).
  const quotaCalls = signal(0);
  if (params.quotaMode && client.statusBar) {
    const origQuota = client.statusBar.quota.bind(client.statusBar);
    let calls = 0; // plain counter: reading the signal here would subscribe the caller's effect
    client.statusBar.quota = async () => {
      const n = ++calls;
      quotaCalls.set(n);
      const base = await origQuota();
      if (n === 1) return base;
      if (params.quotaMode === "refresh-fail") throw new Error("quota backend offline");
      return {
        ...base,
        providers: (base.providers ?? []).map((p) =>
          p.provider === "anthropic" ? { ...p, fiveHourRemainingPct: 55, sevenDayRemainingPct: 33 } : p,
        ),
      };
    };
  }
  const lastQuotaPush = signal("none");

  if (params.layaInitial === "not_installed") {
    void client.settings.uninstallLocalLaya?.();
  }

  if (params.mode === "lit-disabled-models") {
    client.settings.listProviders = async () => [
      { provider: "anthropic", label: "Anthropic", authKind: "oauth", connected: true },
      { provider: "openai", label: "OpenAI", authKind: "api-key", connected: false },
      { provider: "deepseek", label: "DeepSeek", authKind: "api-key", connected: true },
    ];
    client.settings.listModels = async () => [
      { provider: "anthropic", id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000, enabled: false },
      { provider: "openai", id: "gpt-5", label: "GPT-5 Disconnected", contextWindow: 200_000, enabled: true },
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

  if (params.mode === "lit-model-rollback") {
    client.settings.listProviders = async () => [
      { provider: "anthropic", label: "Anthropic", authKind: "oauth", connected: true },
      { provider: "openai", label: "OpenAI", authKind: "api-key", connected: false },
    ];
    client.settings.listModels = async () => [
      { provider: "anthropic", id: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", contextWindow: 200_000, enabled: true },
      { provider: "anthropic", id: "claude-opus-4-6", label: "Claude Opus 4.6", contextWindow: 1_000_000, enabled: true },
      { provider: "anthropic", id: "claude-disabled", label: "Claude Disabled", contextWindow: 200_000, enabled: false },
      { provider: "openai", id: "gpt-5-off", label: "GPT-5 Offline", contextWindow: 200_000, enabled: true },
    ];
    const origGet = client.settings.get.bind(client.settings);
    client.settings.get = async () => ({
      ...(await origGet()),
      translationModel: "anthropic/claude-sonnet-4-5",
    });
    client.settings.patch = async () => {
      throw new Error("Simulated patch failure");
    };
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

  if (params.mode === "models-patch-rollback") {
    client.settings.patch = async () => {
      throw new Error("Simulated settings patch failure");
    };
  }

  if (params.mode === "laya-cancel-and-unmount") {
    const mounted = signal(true);
    const activeSubs = signal(0);
    const cancelCalled = signal(0);
    const listeners = new Set<(event: import("../../../../src/client").DroneEvent) => void>();
    let resolveInstall: ((v: LocalLayaStatusView) => void) | null = null;

    const wrappedClient = {
      ...client,
      events: {
        subscribe: (handler: (event: import("../../../../src/client").DroneEvent) => void) => {
          listeners.add(handler);
          activeSubs.set(listeners.size);
          return () => {
            listeners.delete(handler);
            activeSubs.set(listeners.size);
          };
        },
      },
    };

    const notInstalled: LocalLayaStatusView = {
      installed: false,
      state: "not_installed",
      modelId: "drone-laya-zh-en-v1",
      repoId: "Gyoungwe/drone-laya-zh-en-v1",
    };

    client.settings.getFastBrain = async () => ({
      installed: true,
      mode: "local",
      keySet: false,
      localLaya: notInstalled,
    });
    client.settings.getLocalLayaStatus = async () => notInstalled;
    client.settings.installLocalLaya = () =>
      new Promise<LocalLayaStatusView>((resolve) => {
        resolveInstall = resolve;
        for (const fn of listeners) {
          fn({
            type: "local_laya_progress",
            state: "downloading",
            fileName: "laya-q4.gguf",
            percent: 35,
            downloadedBytes: 350_000,
            totalBytes: 1_000_000,
          });
        }
      });
    client.settings.cancelLocalLayaInstall = async () => {
      cancelCalled.update((n) => n + 1);
      resolveInstall?.(notInstalled);
      resolveInstall = null;
      return notInstalled;
    };

    return (
      <View style={{ flex: 1, padding: 16, gap: 12, backgroundColor: palette().canvas }}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
          <Text testID="laya-sub-count">{`subs:${activeSubs()}`}</Text>
          <Text testID="laya-cancel-count">{`cancels:${cancelCalled()}`}</Text>
          <V2Button
            testID="laya-toggle-mount"
            variant="secondary"
            size="xs"
            onPress={() => mounted.set(!mounted())}
          >
            Toggle Mount
          </V2Button>
        </View>
        <If when={mounted()}>
          <TaskAssistance client={wrappedClient} connected={true} />
        </If>
      </View>
    );
  }

  if (params.mode === "usage-unsupported") {
    let calls = 0;
    client.settings.getUsageStats = async () => {
      calls += 1;
      throw new Error(`UNKNOWN_METHOD (${calls})`);
    };
  }

  if (params.mode === "usage-long-model") {
    const origGetUsageStats = client.settings.getUsageStats!.bind(client.settings);
    client.settings.getUsageStats = async () => {
      const base = await origGetUsageStats();
      return {
        ...base,
        models: [
          {
            key: "Reclaude/reclaude-cli/claude-opus-5-5@personal",
            totalTokens: 98_500_000,
            inputTokens: 15_000_000,
            outputTokens: 1_800_000,
            cacheReadTokens: 81_700_000,
            requests: 856,
            costUsd: 42.18,
            lastUsedAt: new Date().toISOString(),
          },
          ...base.models,
        ],
      };
    };
  }

  // Skills / ACP & MCP moved to 资源库: old tab requests land on that page, like the real app.
  const initialShelf = resourceTabForSettingsTab(params.initialTab);
  if (initialShelf) resourceLibraryTab.set(initialShelf);
  const page = signal<"settings" | "resources">(initialShelf ? "resources" : "settings");
  const activeTab = signal<SettingsTabId>(initialShelf ? "models" : (params.initialTab ?? "models"));
  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={Boolean(params.quotaMode)}>
        <Text testID="harness-quota-calls">{`quota-calls:${quotaCalls()}`}</Text>
        <Text testID="harness-quota-push">{`quota-push:${lastQuotaPush()}`}</Text>
      </If>
      <If when={page() === "settings"}>
        <ExtensionsSettingsScreen
          testID="screen-settings"
          stageWidth={params.stageWidth}
          client={client}
          connectionState="connected"
          activeTab={activeTab()}
          onTabChange={(t) => {
            const shelf = resourceTabForSettingsTab(t);
            if (shelf) { resourceLibraryTab.set(shelf); page.set("resources"); return; }
            activeTab.set(t);
          }}
          initialUsageSelectedDate={params.initialUsageSelectedDate}
          onQuotaChange={(q) => lastQuotaPush.set(String(q?.providers?.[0]?.fiveHourRemainingPct ?? "null"))}
        />
      </If>
      <If when={page() === "resources"}>
        <ResourceLibraryScreen
          client={client}
          connectionState="connected"
          initialConnectorCatalogOpen={params.initialConnectorCatalogOpen}
          initialConnectorCatalogConfirmId={params.initialConnectorCatalogConfirmId}
          onOpenUsageStats={() => { activeTab.set("usage"); page.set("settings"); }}
        />
      </If>
    </View>
  );
}

mount(SettingsS332bHarness);
