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
      group: providerTitle(m.provider, m.providerName),
    }));
}

const providerLabels: Record<string, string> = {
  antigravity: "Antigravity",
  "antigravity-acp": "Google Antigravity",
  "openai-codex": "OpenAI Codex",
  openai: "OpenAI",
  deepseek: "DeepSeek",
  anthropic: "Anthropic",
  google: "Google",
};

export function providerTitle(id: string, name?: string) {
  const display = name?.trim().replace(/\s*\((?:ACP|(?:Pi )?OAuth)\)$/i, "");
  if (display && display !== id) return display;
  return providerLabels[id] ?? id.split(/[-_]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
