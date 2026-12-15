import { mount, Scroll, signal, Text, View } from "nsh";
import type { DroneClient, ModelInfo, ProviderAuthInfo } from "../../../../src/client";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { ModelsProvidersSection } from "../../../../src/screens/settings/ModelsProvidersSection";
import { createMockFixtureDriver } from "../../../mocks";

const PROVIDERS: ProviderAuthInfo[] = [
  {
    provider: "openrouter",
    label: "OpenRouter",
    authKind: "api-key",
    connected: true,
    accountHint: "200 catalog models",
  },
  {
    provider: "anthropic",
    label: "Anthropic",
    authKind: "oauth",
    connected: true,
  },
];

const INITIAL_MODELS: ModelInfo[] = [
  ...Array.from({ length: 200 }, (_, i) => {
    const num = String(i + 1).padStart(3, "0");
    return {
      provider: "openrouter",
      id: `model-${num}`,
      label: `Catalog Model ${num}`,
      contextWindow: 128_000,
      supportsVision: i % 4 === 0,
      enabled: i < 2,
    };
  }),
  {
    provider: "anthropic",
    id: "claude-sonnet-4",
    label: "Claude Sonnet 4",
    contextWindow: 200_000,
    supportsVision: true,
    enabled: true,
  },
  {
    provider: "anthropic",
    id: "claude-haiku-4",
    label: "Claude Haiku 4",
    contextWindow: 200_000,
    supportsVision: false,
    enabled: false,
  },
];

export default function ProviderModelsVirtualHarness() {
  applyDroneTheme();
  const baseClient = createMockFixtureDriver({ streamChunkDelayMs: 1 });
  const providers = signal<ProviderAuthInfo[]>(PROVIDERS);
  const models = signal<ModelInfo[]>(INITIAL_MODELS);
  const defaultModel = signal("anthropic/claude-sonnet-4");
  const translationModel = signal("anthropic/claude-sonnet-4");
  const toggledCount = signal(0);

  const client: DroneClient = {
    ...baseClient,
    settings: {
      ...baseClient.settings,
      async toggleModelEnabled(ref, enabled) {
        toggledCount.set(toggledCount() + 1);
        const next = models().map((m) =>
          `${m.provider}/${m.id}` === ref ? { ...m, enabled } : m,
        );
        models.set(next);
        return next;
      },
      async configureModel(ref, patch) {
        const next = models().map((m) =>
          `${m.provider}/${m.id}` === ref
            ? {
                ...m,
                ...(patch.contextWindow !== undefined ? { contextWindow: patch.contextWindow } : {}),
                ...(patch.supportsVision !== undefined ? { supportsVision: patch.supportsVision } : {}),
              }
            : m,
        );
        models.set(next);
        return next;
      },
    },
  };

  return (
    <Scroll style={{ flex: 1, backgroundColor: palette().canvas }} contentStyle={{ padding: 16, gap: 12 }}>
      <Text testID="provider-virtual-status">{`toggles:${toggledCount()}`}</Text>
      <ModelsProvidersSection
        client={client}
        quota={null}
        providers={providers()}
        models={models()}
        defaultModel={defaultModel()}
        translationModel={translationModel()}
        searchQuery=""
        onProvidersChange={(next) => providers.set(next)}
        onModelsChange={(next) => models.set(next)}
        onDefaultModelChange={(ref) => defaultModel.set(ref)}
        onTranslationModelChange={(ref) => translationModel.set(ref)}
      />
    </Scroll>
  );
}

mount(ProviderModelsVirtualHarness);
