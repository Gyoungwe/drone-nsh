import { createMockFixtureDriver } from "../../mocks";
import { host, mount, signal, Text, View } from "nsh";
import { type DroneClient, type ModelInfo, type PickedAttachment } from "../../../src/client";
import { setLanguage } from "../../../src/i18n";
import { applyDroneTheme, palette } from "../../../src/theme";
import { type AttachmentChipItem, ConversationScreen } from "../../../src/screens/conversation";
import { ExtensionsSettingsScreen } from "../../../src/screens/settings/ExtensionsSettingsScreen";

interface D30bHarnessParams {
  readonly mode?: "settings-agy" | "settings-agy-connected" | "conversation-multimodal" | "conversation-vision-hint";
  readonly pickReturnsNullFirst?: boolean;
  readonly initialModelId?: string;
  readonly showTelemetry?: boolean;
}

export default function D30bHarness() {
  applyDroneTheme();
  setLanguage("zh");

  const params = (host.params ?? {}) as D30bHarnessParams;
  const mode = params.mode ?? "settings-agy";
  const showTelemetry = params.showTelemetry !== false;
  const baseClient = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  let providersCount = 0;
  let modelsCount = 0;
  let authCount = 0;
  let logoutCount = 0;
  let pickCount = 0;

  const listProvidersCalls = signal(0);
  const listModelsCalls = signal(0);
  const authorizeCalls = signal(0);
  const logoutCalls = signal(0);
  const pickCalls = signal(0);
  const sentAttachmentsLog = signal("");
  const sentModelLog = signal("");

  let nextPickShouldReturnNull = Boolean(params.pickReturnsNullFirst);

  const wrappedClient: DroneClient = {
    ...baseClient,
    workspace: {
      ...baseClient.workspace,
      async pickAttachment(): Promise<PickedAttachment | null> {
        pickCount += 1;
        pickCalls.set(pickCount);
        if (nextPickShouldReturnNull) {
          nextPickShouldReturnNull = false;
          return null;
        }
        return {
          id: `att-real-${pickCount}`,
          path: "/Users/researcher/Desktop/fig2b-umap-cluster.png",
          name: "fig2b-umap-cluster.png",
          kind: "image",
          sizeBytes: 428_910,
        };
      },
      async validateAttachments(paths) {
        return baseClient.workspace.validateAttachments?.(paths);
      },
    },
    sessions: {
      ...baseClient.sessions,
      async send(sessionId, text, attachments, config) {
        sentAttachmentsLog.set((attachments ?? []).join("|"));
        sentModelLog.set(typeof config?.modelRef === "string" ? config.modelRef : "");
        return baseClient.sessions.send(sessionId, text, attachments, config);
      },
    },
    settings: {
      ...baseClient.settings,
      async listProviders() {
        providersCount += 1;
        listProvidersCalls.set(providersCount);
        return baseClient.settings.listProviders();
      },
      async listModels() {
        modelsCount += 1;
        listModelsCalls.set(modelsCount);
        return baseClient.settings.listModels();
      },
      async authorizeProvider(provider, kind) {
        authCount += 1;
        authorizeCalls.set(authCount);
        return baseClient.settings.authorizeProvider!(provider, kind);
      },
      async logoutProvider(provider) {
        logoutCount += 1;
        logoutCalls.set(logoutCount);
        return baseClient.settings.logoutProvider!(provider);
      },
    },
  };

  if (mode === "settings-agy" || mode === "settings-agy-connected") {
    if (mode === "settings-agy-connected") {
      void baseClient.settings.authorizeProvider!("antigravity", "oauth");
    }
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <If when={showTelemetry}>
          <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 2 }}>
            <Text testID="telemetry-providers-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
              {`providers:${listProvidersCalls()}`}
            </Text>
            <Text testID="telemetry-models-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
              {`models:${listModelsCalls()}`}
            </Text>
            <Text testID="telemetry-auth-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
              {`auth:${authorizeCalls()}`}
            </Text>
            <Text testID="telemetry-logout-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
              {`logout:${logoutCalls()}`}
            </Text>
          </View>
        </If>
        <ExtensionsSettingsScreen
          client={wrappedClient}
          connectionState="connected"
          stageWidth={1280}
          activeTab="models"
        />
      </View>
    );
  }

  const models: readonly ModelInfo[] = [
    {
      provider: "antigravity",
      id: "gemini-3.1-pro",
      label: "Gemini 3.1 Pro",
      contextWindow: 1_000_000,
      enabled: true,
      supportsVision: true,
    },
    {
      provider: "anthropic",
      id: "claude-opus-4-6",
      label: "Claude Opus 4.6",
      contextWindow: 1_000_000,
      enabled: true,
      supportsVision: true,
    },
    {
      provider: "deepseek",
      id: "deepseek-r1",
      label: "DeepSeek R1",
      contextWindow: 128_000,
      enabled: true,
      supportsVision: false,
    },
  ];

  const selectedModelId = signal<string>(
    params.initialModelId ??
      (mode === "conversation-vision-hint"
        ? "deepseek/deepseek-r1"
        : "antigravity/gemini-3.1-pro"),
  );

  const initialAttachments: readonly AttachmentChipItem[] =
    mode === "conversation-vision-hint"
      ? [
          {
            id: "att-umap-png",
            name: "fig2b-umap-cluster.png",
            path: "/Users/researcher/Desktop/fig2b-umap-cluster.png",
            kind: "image",
          },
        ]
      : [];

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={showTelemetry}>
        <View style={{ flexDirection: "row", gap: 8, paddingHorizontal: 12, paddingVertical: 2 }}>
          <Text testID="telemetry-pick-calls" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`pick:${pickCalls()}`}
          </Text>
          <Text testID="telemetry-sent-attachments" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`sent:${sentAttachmentsLog()}`}
          </Text>
          <Text testID="telemetry-sent-model" style={{ fontSize: 10, color: palette().inkSubtle }}>
            {`model:${sentModelLog()}`}
          </Text>
        </View>
      </If>
      <ConversationScreen
        client={wrappedClient}
        sessionId="sess-lung-gut-01"
        project="肺肠多组学图谱"
        selectedBot="bee"
        models={models}
        selectedModelId={selectedModelId()}
        onSelectModel={(ref) => selectedModelId.set(ref)}
        initialAttachments={initialAttachments}
      />
    </View>
  );
}

mount(D30bHarness);
