import { host, mount, signal, Text, View } from "nsh";
import type { AccountQuotaSnapshot, DroneClient, DroneEvent, ProviderAuthInfo } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ExtensionsSettingsScreen } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { StatusBar } from "../../../../src/screens/shell/StatusBar";
import { buildSubscriptionStatusBarItems } from "../../../../src/app/subscription-quota";
import { applyDroneTheme, palette, setDroneThemePreset } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

export interface I561AuthHarnessParams {
  readonly preset?: "warm-alabaster" | "light-glass";
  readonly lang?: "zh" | "en";
  readonly mode?:
    | "disconnected"
    | "connected"
    | "error-google"
    | "error-models"
    | "loopback-bad-url"
    | "loopback-safe-url"
    | "loopback-complete"
    | "switch-waiting"
    | "headless-prompt-flow";
  readonly authUrl?: string;
}

const DEFAULT_QUOTA: AccountQuotaSnapshot = {
  provider: "antigravity",
  accountName: "old.user@example.edu",
  tier: "Pro",
  fiveHourRemainingPct: 82,
  sevenDayRemainingPct: 64,
};

export default function I561AuthHarness() {
  const params = (host.params ?? {}) as I561AuthHarnessParams;
  if (params.preset) setDroneThemePreset(params.preset);
  applyDroneTheme();
  setLanguage(params.lang ?? "zh");

  const mode = params.mode ?? "disconnected";
  const base = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const listeners = new Set<(event: DroneEvent) => void>();

  const emitCustom = (event: unknown) => {
    for (const fn of [...listeners]) fn(event as DroneEvent);
  };

  let agyConnected =
    mode === "connected" || mode === "switch-waiting" || mode === "headless-prompt-flow";
  let currentAccount = agyConnected ? "researcher@example.edu · Antigravity OAuth" : "";
  let currentQuota: AccountQuotaSnapshot | null = agyConnected ? { ...DEFAULT_QUOTA } : null;

  const accountLabel = signal(agyConnected ? "researcher@example.edu" : "");
  const syncedQuota = signal<AccountQuotaSnapshot | null>(currentQuota);
  const quotaCallsLog = signal("");
  const promptSubmitLog = signal("");
  const cancelLog = signal("");

  let quotaSeq = 0;

  const readProviders = (): ProviderAuthInfo[] => [
    {
      provider: "antigravity",
      label: "Antigravity",
      authKind: "oauth",
      connected: agyConnected,
      ...(currentAccount ? { accountHint: currentAccount } : {}),
    },
    {
      provider: "deepseek",
      label: "DeepSeek",
      authKind: "api-key",
      connected: true,
      accountHint: "sk-••••9f2a",
    },
  ];

  const client: DroneClient = {
    ...base,
    events: {
      subscribe(onEvent) {
        listeners.add(onEvent);
        return () => listeners.delete(onEvent);
      },
    },
    statusBar: {
      async listItems() {
        return [];
      },
      async quota(force) {
        quotaSeq += 1;
        const entry = `${quotaSeq}:${force ? "force" : "cached"}`;
        queueMicrotask(() => quotaCallsLog.set(entry));
        if (!agyConnected || !currentQuota) {
          throw new Error("Subscription quota unavailable");
        }
        return { ...currentQuota };
      },
    },
    settings: {
      ...base.settings,
      async listProviders() {
        return readProviders();
      },
      async listModels() {
        return agyConnected
          ? [
              {
                provider: "antigravity",
                providerName: "Google Antigravity",
                id: "gemini-3.1-pro",
                label: "Gemini 3.1 Pro",
                contextWindow: 1_000_000,
                supportsVision: true,
                enabled: true,
              },
              {
                provider: "antigravity",
                providerName: "Google Antigravity",
                id: "claude-sonnet-4-5",
                label: "Claude Sonnet 4.5",
                contextWindow: 200_000,
                supportsVision: true,
                enabled: false,
              },
            ]
          : [];
      },
      async authorizeProvider(provider, kind) {
        if (mode === "error-google") {
          throw new Error("Account verification is required (SUBSCRIPTION_REQUIRED)");
        }
        if (mode === "error-models") {
          throw new Error("Failed to parse models.json: unexpected token");
        }
        if (mode === "loopback-bad-url") {
          queueMicrotask(() => {
            emitCustom({ type: "auth_url", provider, url: "javascript:alert(1)" });
          });
          await new Promise<void>(() => {});
        }
        if (mode === "loopback-safe-url") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_url",
              provider,
              url: params.authUrl ?? "https://accounts.google.com/o/oauth2/v2/auth?client_id=drone&scope=openid",
            });
          });
          await new Promise<void>(() => {});
        }
        if (mode === "switch-waiting") {
          await new Promise<void>(() => {});
        }
        if (mode === "headless-prompt-flow") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_prompt",
              provider,
              promptId: "prompt-headless-1",
              message: "请粘贴授权码（无头兜底）：",
              placeholder: "4/0A-code",
            });
          });
          await new Promise<void>(() => {});
        }
        agyConnected = true;
        currentAccount = "alice.research@example.edu · Antigravity OAuth";
        currentQuota = {
          provider: "antigravity",
          accountName: "alice.research@example.edu",
          tier: "Pro",
          fiveHourRemainingPct: 96,
          sevenDayRemainingPct: 88,
        };
        emitCustom({ type: "auth_changed", provider, action: "login" });
        return {
          provider,
          label: "Antigravity",
          authKind: kind ?? "oauth",
          connected: true,
          accountHint: currentAccount,
          ok: true,
        };
      },
      async logoutProvider(provider) {
        agyConnected = false;
        currentAccount = "";
        currentQuota = null;
        emitCustom({ type: "auth_changed", provider, action: "logout" });
        return readProviders();
      },
      ...({
        cancelAuthorize: async (provider: string) => {
          queueMicrotask(() => cancelLog.set(provider));
        },
        respondAuthPrompt: async (promptId: string, value: string) => {
          queueMicrotask(() => promptSubmitLog.set(`${promptId}:${value}`));
        },
      } as Partial<DroneClient["settings"]>),
    },
  };

  const statusItems = () =>
    buildSubscriptionStatusBarItems({
      quota: syncedQuota(),
      loggedInAccountLabel: accountLabel(),
      isZh: (params.lang ?? "zh") === "zh",
      onOpenSettings: () => {},
    });

  return (
    <View style={{ flex: 1, backgroundColor: palette().stageCard }}>
      <View style={{ flexDirection: "row", gap: 12, paddingHorizontal: 12, paddingVertical: 2, backgroundColor: palette().surfaceSubtle }}>
        <Text testID="harness-account-label" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`account:${accountLabel()}`}
        </Text>
        <Text testID="harness-quota-log" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`quota:${quotaCallsLog()}`}
        </Text>
        <Text testID="harness-prompt-log" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`prompt:${promptSubmitLog()}`}
        </Text>
        <Text testID="harness-cancel-log" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`cancel:${cancelLog()}`}
        </Text>
      </View>

      <View style={{ flex: 1, minHeight: 0 }}>
        <ExtensionsSettingsScreen
          client={client}
          connectionState="connected"
          activeTab="models"
          stageWidth={1180}
          onQuotaChange={(q) => syncedQuota.set(q)}
          onAccountLabelChange={(label) => accountLabel.set(label)}
        />
      </View>

      <StatusBar items={statusItems()} />
    </View>
  );
}

mount(I561AuthHarness);
