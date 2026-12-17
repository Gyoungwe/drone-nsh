import type { DroneClient, UsageCategory } from "../client/types";
import type { SquadronTabId } from "../screens/ops";
import type { SettingsTabId } from "../screens/settings/helpers";
import type { ShellRoute } from "../screens/shell";

export const SAFE_USAGE_KEY_RE =
  /^(?:@[a-zA-Z0-9._-]+\/[a-zA-Z0-9._:-]+|[a-zA-Z0-9._:@-]{1,80})$/;

const FORBIDDEN_USAGE_KEYS = new Set([
  "__proto__",
  "constructor",
  "prototype",
  ".",
  "..",
]);

export const USAGE_CATEGORIES: readonly UsageCategory[] = [
  "skills",
  "mcp",
  "connectors",
  "plugins",
  "tools",
  "ui",
];

const VALID_CATEGORIES = new Set<UsageCategory>(USAGE_CATEGORIES);

export function isValidUsageCategory(category: unknown): category is UsageCategory {
  return typeof category === "string" && VALID_CATEGORIES.has(category as UsageCategory);
}

/**
 * Validates a usage telemetry key against the host's strict allowlist.
 * Rejects paths, prompts, whitespace, prototype-pollution keys, and overlong strings.
 */
export function isSafeUsageKey(key: unknown): key is string {
  if (typeof key !== "string" || key.length === 0 || key.length > 80) return false;
  if (key.includes("..")) return false;
  if (!SAFE_USAGE_KEY_RE.test(key)) return false;
  if (FORBIDDEN_USAGE_KEYS.has(key)) return false;
  return true;
}

/**
 * Normalizes a static service/plugin identifier into a safe usage key slug.
 * Preserves valid scoped package names (`@scope/pkg`) and strips unsafe characters.
 */
export function toSafeUsageSlug(raw: string): string | null {
  const trimmed: string = raw.trim();
  if (!trimmed) return null;
  if (isSafeUsageKey(trimmed)) return trimmed;
  const cleaned = (raw.trim())
    .toLowerCase()
    .replace(/[^a-z0-9._:@-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return isSafeUsageKey(cleaned) ? cleaned : null;
}

/**
 * Privacy-safe, zero-blocking fire-and-forget usage telemetry emitter.
 * Silently drops invalid keys and swallows any host/RPC errors so UI interactions never block or surface errors.
 */
export function trackUsageEvent(
  client: DroneClient | null | undefined,
  category: UsageCategory,
  key: string,
): boolean {
  if (!isValidUsageCategory(category) || !isSafeUsageKey(key)) return false;
  const record = client?.settings?.recordUsageEvent;
  if (typeof record !== "function") return false;
  try {
    const pending = record({ category, key });
    if (pending && typeof pending.catch === "function") {
      void pending.catch(() => {
        /* Silent fallback for disconnected / older hosts */
      });
    }
    return true;
  } catch {
    return false;
  }
}

export function routeToUsageKey(route: ShellRoute): string | null {
  switch (route) {
    case "home":
    case "conversation":
      return "screen:chat";
    case "projects":
      return "screen:projects";
    case "knowledge":
      return "screen:knowledge";
    case "literature":
      return "screen:literature";
    case "squadron":
      return "screen:squadron";
    case "settings":
      return "screen:settings";
    default:
      return null;
  }
}

export function knowledgeTabToUsageKey(tab: "vault" | "memory"): string {
  return tab === "memory" ? "tab:knowledge:memory" : "tab:knowledge:vault";
}

export function squadronTabToUsageKey(tab: SquadronTabId): string {
  switch (tab) {
    case "research-plan":
      return "tab:squadron:research-plan";
    case "schedules":
      return "tab:squadron:schedules";
    case "compute":
      return "tab:squadron:compute";
    case "bots":
    default:
      return "tab:squadron:bots";
  }
}

export function settingsTabToUsageKey(tab: SettingsTabId): string {
  switch (tab) {
    case "rules":
    case "customize":
    case "harness":
      return "tab:settings:harness";
    case "skills":
    case "extensions":
      return "tab:settings:skills";
    case "integrations":
    case "mcp":
    case "connections":
      return "tab:settings:integrations";
    case "usage":
    case "stats":
      return "tab:settings:usage";
    case "appearance":
    case "general":
      return "tab:settings:appearance";
    case "about":
    case "fastbrain":
      return "tab:settings:about";
    case "sync":
      return "tab:settings:mobile";
    case "models":
    case "providers":
    default:
      return "tab:settings:models";
  }
}
