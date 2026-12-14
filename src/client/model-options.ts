import type { ContextUsageSnapshot } from "./session-types";
import type { ModelInfo, ProviderAuthInfo } from "./types";

export const DEFAULT_CONTEXT_WINDOW = 200_000;

const PROVIDER_ALIASES: Readonly<Record<string, string>> = {
  "google-antigravity": "antigravity",
};

export function canonicalProviderId(id: string): string {
  const trimmed = id.trim();
  return PROVIDER_ALIASES[trimmed] ?? trimmed;
}

export const modelRef = (m: ModelInfo) => m.provider + "/" + m.id;

/**
 * Looks up a positive `contextWindow` in `models` by `provider/id` (with provider alias
 * normalization) or bare `id`. Returns `undefined` when not found or non-positive.
 */
export function resolveModelContextWindow(
  models: readonly ModelInfo[] | undefined,
  modelRefOrId?: string,
): number | undefined {
  const target = modelRefOrId?.trim();
  if (!target || !models?.length) return undefined;
  const slash = target.indexOf("/");
  const targetCanonical =
    slash > 0
      ? `${canonicalProviderId(target.slice(0, slash))}/${target.slice(slash + 1)}`
      : null;
  const found =
    models.find((m) => modelRef(m) === target) ??
    (targetCanonical
      ? models.find((m) => `${canonicalProviderId(m.provider)}/${m.id}` === targetCanonical)
      : undefined) ??
    models.find((m) => m.id === target);
  if (found && Number.isFinite(found.contextWindow) && found.contextWindow > 0) {
    return found.contextWindow;
  }
  return undefined;
}

/**
 * Returns a new `ContextUsageSnapshot` rescaled to `maxTokens`, keeping `ratio` and
 * `breakdown` segment ratios consistent with `usedTokens / maxTokens`.
 */
export function withContextWindow(
  usage: ContextUsageSnapshot,
  maxTokens: number,
): ContextUsageSnapshot {
  const safeMax = Number.isFinite(maxTokens) && maxTokens > 0 ? maxTokens : DEFAULT_CONTEXT_WINDOW;
  const ratio = Math.min(1, Math.max(0, usage.usedTokens / safeMax));
  const breakdown = usage.breakdown?.map((seg) => ({
    ...seg,
    ratio: Math.min(1, Math.max(0, seg.tokens / safeMax)),
  }));
  return {
    ...usage,
    maxTokens: safeMax,
    ratio,
    ...(breakdown ? { breakdown } : {}),
  };
}

/**
 * Formats a context window token limit for display:
 * - `>= 1_000_000`: exact millions (decimal `1_000_000` or binary `1_048_576`) -> `1M`,
 *   fractional millions (e.g. `1_500_000`) -> `1.5M`.
 * - `< 1_000_000`: `${Math.round(maxTokens / 1000)}k` (e.g. `200k`, `128k`).
 */
export function formatContextLimit(maxTokens: number): string {
  if (!Number.isFinite(maxTokens) || maxTokens <= 0) return "0k";
  if (maxTokens >= 1_000_000) {
    if (maxTokens % 1_048_576 === 0) {
      return `${maxTokens / 1_048_576}M`;
    }
    const millions = maxTokens / 1_000_000;
    return `${Number(millions.toFixed(1))}M`;
  }
  return `${Math.round(maxTokens / 1000)}k`;
}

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
