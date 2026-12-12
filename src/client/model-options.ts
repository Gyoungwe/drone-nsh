import type { ModelInfo, ProviderAuthInfo } from "./types";

export const modelRef = (m: ModelInfo) => m.provider + "/" + m.id;

export function connectedModels(models: readonly ModelInfo[], providers: readonly ProviderAuthInfo[]) {
  const connected = new Set(providers.filter((p) => p.connected).map((p) => p.provider));
  return models.filter((m) => connected.has(m.provider));
}

export function modelOptions(models: readonly ModelInfo[]) {
  return models
    .filter((m) => m.enabled === true)
    .map((m) => ({
      value: modelRef(m),
      label: m.label,
      group: m.provider,
    }));
}
