import { signal } from "nsh";
import { normalizeInsectId, type CanonicalInsectId } from "../assets/insects/registry";

export interface BotAvatarMeta {
  readonly isBuiltin?: boolean;
  readonly displayName?: string;
  readonly ephemeral?: boolean;
}

export type BotLabelContext = "message" | "composer" | "swarm" | "receipt" | "tray";

const BUILTIN_BOT_IDS: ReadonlySet<string> = new Set([
  "bee",
  "main",
  "scheduler",
  "coordinator",
  "dragonfly",
  "literature",
  "butterfly",
  "beetle",
  "analysis",
  "mantis",
  "review",
  "ant",
  "knowledge",
]);

const BUILTIN_DISPLAY_NAMES: ReadonlySet<string> = new Set([
  "主助手",
  "文献助手",
  "分析助手",
  "审核助手",
  "知识助手",
  "main assistant",
  "literature assistant",
  "analysis assistant",
  "review assistant",
  "knowledge assistant",
]);

const LEAD_BOT_IDS: ReadonlySet<string> = new Set([
  "bee",
  "main",
  "scheduler",
  "coordinator",
]);

const avatarOverrides = signal<Readonly<Record<string, CanonicalInsectId>>>({});

function normalizeBotKey(botId?: string): string {
  return (botId ?? "").trim().toLowerCase();
}

/** Reactive map of per-bot local/hydrated insect avatar overrides. */
export function botAvatarOverrides(): Readonly<Record<string, CanonicalInsectId>> {
  return avatarOverrides();
}

/** Hydrate per-bot avatar overrides from `ops.listBots()` payloads. */
export function hydrateBotAvatarMapFromBots(
  bots: ReadonlyArray<{ readonly id: string; readonly avatar?: string | null }>,
): void {
  const next: Record<string, CanonicalInsectId> = {};
  for (const bot of bots) {
    const key = normalizeBotKey(bot.id);
    if (!key || !bot.avatar) continue;
    next[key] = normalizeInsectId(bot.avatar);
  }
  avatarOverrides.set(next);
}

/** Optimistically update or clear a single bot's insect avatar override. */
export function setLocalBotAvatarOverride(botId: string, avatar: string | null): void {
  const key = normalizeBotKey(botId);
  if (!key) return;
  const current = avatarOverrides();
  if (!avatar) {
    if (!(key in current)) return;
    const { [key]: _removed, ...rest } = current;
    avatarOverrides.set(rest);
    return;
  }
  avatarOverrides.set({ ...current, [key]: normalizeInsectId(avatar) });
}

/** Resolve the canonical insect ID for a bot (explicit avatar > store override > bot ID). */
export function resolveBotInsect(
  botId?: string,
  explicitAvatar?: string | null,
): CanonicalInsectId {
  if (explicitAvatar && explicitAvatar.trim().length > 0) {
    return normalizeInsectId(explicitAvatar);
  }
  const key = normalizeBotKey(botId);
  if (key) {
    const override = avatarOverrides()[key];
    if (override) return override;
  }
  return normalizeInsectId(botId);
}

/** Whether a bot represents one of Drone's 5 built-in insect assistants (non-ephemeral). */
export function isBuiltinInsectBot(botId?: string, botMeta?: BotAvatarMeta): boolean {
  if (botMeta?.ephemeral) return false;
  const key = normalizeBotKey(botId);
  if (key.startsWith("@")) return false;
  if (botMeta?.isBuiltin === false) return false;
  if (botMeta?.displayName) {
    const trimmed = botMeta.displayName.trim().toLowerCase();
    if (trimmed.length > 0 && !BUILTIN_DISPLAY_NAMES.has(trimmed)) return false;
  }
  return botMeta?.isBuiltin === true || BUILTIN_BOT_IDS.has(key);
}

/**
 * Unified text-label suppression policy:
 * - Message / Composer / Tray: hide redundant role text for all 5 built-in bots.
 * - Swarm / Receipt: hide redundant `"主助手"`/`"scheduler"` lead text, keep custom/ephemeral/sub-bot names.
 */
export function shouldHideBotTextLabel(
  context: BotLabelContext,
  botId?: string,
  botMeta?: BotAvatarMeta,
): boolean {
  if (!isBuiltinInsectBot(botId, botMeta)) return false;
  if (context === "message" || context === "composer" || context === "tray") {
    return true;
  }
  const key = normalizeBotKey(botId);
  return LEAD_BOT_IDS.has(key);
}

/** Reset bot avatar override store for deterministic unit tests. */
export function resetBotAvatarStoreForTest(): void {
  avatarOverrides.set({});
}
