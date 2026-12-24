import { host, mount, signal, Text, View } from "nsh";
import type {
  AccountQuotaSnapshot,
  AuthorizeProviderOptions,
  DroneClient,
  DroneEvent,
  ProviderAuthInfo,
  RespondAuthPromptInput,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { ExtensionsSettingsScreen, type SettingsTabId } from "../../../../src/screens/settings/ExtensionsSettingsScreen";
import { StatusBar } from "../../../../src/screens/shell/StatusBar";
import { buildSubscriptionStatusBarItems } from "../../../../src/app/subscription-quota";
import { palette } from "../../../../src/theme";
import { applyHarnessTheme } from "../../shared/dark-palette";
import { createMockFixtureDriver } from "../../../mocks";

export interface I561AuthHarnessParams {
  readonly theme?: "light" | "dark";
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
    | "headless-prompt-flow"
    | "inline-events-and-mode-switch"
    | "prompt-error-recovery"
    | "codex-select-and-unsafe-device-uri";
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
  applyHarnessTheme(params.theme ?? "light");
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
  const authorizeCallsLog = signal("");
  const activeTab = signal<SettingsTabId>("models");

  let quotaSeq = 0;
  let authCallSeq = 0;

  const readProviders = (): ProviderAuthInfo[] => [
    {
      provider: "antigravity",
      label: "Antigravity",
      authKind: "oauth",
      connected: agyConnected,
      ...(currentAccount ? { accountHint: currentAccount } : {}),
    },
    ...(mode === "codex-select-and-unsafe-device-uri"
      ? [
          {
            provider: "openai-codex",
            label: "OpenAI Codex",
            authKind: "oauth" as const,
            connected: false,
          },
        ]
      : []),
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
      async authorizeProvider(provider, kind, options?: AuthorizeProviderOptions) {
        authCallSeq += 1;
        const loginId = `login-${authCallSeq}`;
        const prevLog = authorizeCallsLog();
        const optFlag = options?.manualCallback ? "manual" : "loopback";
        authorizeCallsLog.set(prevLog ? `${prevLog}|${provider}:${optFlag}` : `${provider}:${optFlag}`);

        if (mode === "error-google") {
          throw new Error("Account verification is required (SUBSCRIPTION_REQUIRED)");
        }
        if (mode === "error-models") {
          throw new Error("Failed to parse models.json: unexpected token");
        }
        if (mode === "loopback-bad-url") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_url",
              provider,
              loginId,
              url: "javascript:alert(1)",
              manualCallbackSupported: true,
              mode: "loopback",
            });
          });
          await new Promise<void>(() => {});
        }
        if (mode === "loopback-safe-url" || mode === "prompt-error-recovery") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_url",
              provider,
              loginId,
              url: params.authUrl ?? "https://accounts.google.com/o/oauth2/v2/auth?client_id=drone&scope=openid",
              manualCallbackSupported: true,
              mode: options?.manualCallback ? "manual" : "loopback",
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
              loginId,
              promptId: "prompt-headless-1",
              message: "请粘贴授权码（无头兜底）：",
              placeholder: "4/0A-code",
            });
          });
          await new Promise<void>(() => {});
        }
        if (mode === "codex-select-and-unsafe-device-uri") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_url",
              provider,
              loginId,
              url: "https://auth.openai.com/oauth/authorize?client_id=codex",
              manualCallbackSupported: true,
              mode: "loopback",
            });
            emitCustom({
              type: "auth_device_code",
              provider,
              loginId,
              userCode: "SAFE-4242",
              verificationUri: "\r\nhttps://auth.openai.com/device\r\n",
            });
            emitCustom({
              type: "auth_prompt",
              provider,
              loginId,
              promptId: "prompt-select-1",
              message: "请选择工作区：",
              inputKind: "select",
              options: [
                { id: "ws-alpha", label: "Alpha Lab" },
                { id: "ws-beta", label: "Beta Lab" },
              ],
            });
          });
          await new Promise<void>(() => {});
        }
        if (mode === "inline-events-and-mode-switch") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_url",
              provider,
              loginId,
              url: options?.manualCallback
                ? "https://antigravity.google/oauth-callback?manual=1"
                : "https://accounts.google.com/o/oauth2/v2/auth?client_id=drone&mode=loopback",
              manualCallbackSupported: true,
              mode: options?.manualCallback ? "manual" : "loopback",
            });
            emitCustom({
              type: "auth_progress",
              provider,
              loginId,
              message: options?.manualCallback ? "手动模式已就绪，请粘贴回调授权码" : "已在本地端口监听回调…",
            });
            if (!options?.manualCallback) {
              emitCustom({
                type: "auth_device_code",
                provider,
                loginId,
                userCode: "WXYZ-7890",
                verificationUri: "https://github.com/login/device",
              });
              // Stale event with mismatched loginId MUST be ignored
              emitCustom({
                type: "auth_progress",
                provider,
                loginId: "stale-login-999",
                message: "STALE_EVENT_SHOULD_NOT_SHOW",
              });
              emitCustom({
                type: "auth_prompt",
                provider,
                loginId,
                promptId: "prompt-1",
                message: "请输入浏览器返回的回调地址：",
                placeholder: "http://localhost:51121/oauth-callback?code=...",
              });
            }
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
      async cancelAuthorize(provider?: string) {
        const prev = cancelLog();
        const item = provider ?? "all";
        queueMicrotask(() => cancelLog.set(prev ? `${prev}|${item}` : item));
        return { ok: true, cancelled: true };
      },
      async respondAuthPrompt(input: RespondAuthPromptInput | string, value?: string) {
        const parsed: RespondAuthPromptInput =
          typeof input === "string" ? { promptId: input, value: value ?? "" } : input;
        if (mode === "prompt-error-recovery" && parsed.value === "bad-code") {
          throw new Error("Invalid OAuth callback state");
        }
        const entry = `${parsed.provider ?? ""}|${parsed.loginId ?? ""}|${parsed.promptId ?? ""}|${parsed.value}`;
        queueMicrotask(() => promptSubmitLog.set(entry));
        if (parsed.promptId === "prompt-1") {
          queueMicrotask(() => {
            emitCustom({
              type: "auth_prompt_cleared",
              provider: parsed.provider ?? "antigravity",
              loginId: parsed.loginId ?? "login-1",
              promptId: "prompt-1",
            });
          });
        }
        return { ok: true, via: parsed.promptId ? "prompt" : "loopback" };
      },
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
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 12, paddingVertical: 2, backgroundColor: palette().surfaceSubtle }}>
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
        <Text testID="harness-auth-log" style={{ fontSize: 10, color: palette().inkSubtle }}>
          {`auth:${authorizeCallsLog()}`}
        </Text>
      </View>

      <View style={{ flex: 1, minHeight: 0 }}>
        <ExtensionsSettingsScreen
          client={client}
          connectionState="connected"
          activeTab={activeTab()}
          onTabChange={(tab) => activeTab.set(tab)}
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
