import type { ModelInfo, ProviderAuthInfo } from "./types";

const PROVIDER_ALIASES: Readonly<Record<string, string>> = {
  "google-antigravity": "antigravity",
};

export function canonicalProviderId(id: string): string {
  const trimmed = id.trim();
  return PROVIDER_ALIASES[trimmed] ?? trimmed;
}

export const modelRef = (m: ModelInfo) => m.provider + "/" + m.id;

const EMBEDDED_EFFORT_SUFFIX_RE = /-(?:low|medium|high|xhigh)$/i;

/**
 * Returns true when the model already embeds its reasoning/thinking effort level
 * (e.g. Antigravity models or IDs ending in `-low`/`-medium`/`-high`/`-xhigh`),
 * so the composer hides the redundant separate thinking-level selector.
 */
export function modelHasEmbeddedEffort(model: ModelInfo | undefined): boolean {
  if (!model) return false;
  if (canonicalProviderId(model.provider) === "antigravity") return true;
  return EMBEDDED_EFFORT_SUFFIX_RE.test(model.id.trim());
}

export function connectedModels(models: readonly ModelInfo[], providers: readonly ProviderAuthInfo[]) {
  const connected = new Set(
    providers.filter((p) => p.connected).map((p) => canonicalProviderId(p.provider)),
  );
  return models.filter((m) => connected.has(canonicalProviderId(m.provider)));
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
  "google-antigravity": "Antigravity",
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
  return providerLabels[id] ?? providerLabels[canonicalProviderId(id)] ?? id.split(/[-_]/).map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
}
