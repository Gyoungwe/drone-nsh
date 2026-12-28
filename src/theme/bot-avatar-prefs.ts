import { signal, Storage } from "nsh";

export type BotAvatarStyle = "plush" | "flat" | "sticker" | "led";

export const BOT_AVATAR_STYLES = ["plush", "flat", "sticker", "led"] as const;
export const DEFAULT_BOT_AVATAR_STYLE: BotAvatarStyle = "plush";
export const DEFAULT_BOT_AVATAR_LIVE_EYES = true;

export const BOT_AVATAR_STYLE_STORAGE_KEY = "drone.appearance.botAvatarStyle";
export const BOT_AVATAR_LIVE_EYES_STORAGE_KEY = "drone.appearance.botAvatarLiveEyes";

/** Warm-paper eye tokens for zero-WebGL live eyes (no harsh cold white, subtle warm rim). */
export const BLOUB_EYE_COLORS = {
  fill: "#FAF8F3",
  rimStroke: "rgba(60, 40, 20, 0.10)",
} as const;

const activeStyle = signal<BotAvatarStyle>(DEFAULT_BOT_AVATAR_STYLE);
const activeLiveEyes = signal<boolean>(DEFAULT_BOT_AVATAR_LIVE_EYES);

let userHasChosenStyle = false;
let userHasChosenLiveEyes = false;

export function isValidBotAvatarStyle(value: unknown): value is BotAvatarStyle {
  return value === "plush" || value === "flat" || value === "sticker" || value === "led";
}

export function parseStoredBotAvatarLiveEyes(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

/** Reactive global Bloub insect avatar material style (0-restart). */
export function botAvatarStyle(): BotAvatarStyle {
  return activeStyle();
}

/** Update global Bloub insect avatar material style with Storage persistence. */
export function setBotAvatarStyle(
  style: BotAvatarStyle,
  options?: { persist?: boolean },
): void {
  if (!isValidBotAvatarStyle(style)) return;
  userHasChosenStyle = true;
  activeStyle.set(style);
  if (options?.persist !== false) {
    try {
      void Storage.setItem(BOT_AVATAR_STYLE_STORAGE_KEY, style).catch(() => {});
    } catch {
      // Ignore storage failures in restricted test environments
    }
  }
}

/** Reactive global Bloub live-eyes enablement flag (0-restart). */
export function botAvatarLiveEyes(): boolean {
  return activeLiveEyes();
}

/** Update global Bloub live-eyes enablement flag with Storage persistence. */
export function setBotAvatarLiveEyes(
  enabled: boolean,
  options?: { persist?: boolean },
): void {
  if (typeof enabled !== "boolean") return;
  userHasChosenLiveEyes = true;
  activeLiveEyes.set(enabled);
  if (options?.persist !== false) {
    try {
      void Storage.setItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY, String(enabled)).catch(() => {});
    } catch {
      // Ignore storage failures in restricted test environments
    }
  }
}

/** Hydrate persisted Bloub avatar style and live-eyes preferences from Storage. */
export function hydrateBotAvatarPrefs(): void {
  try {
    void Storage.getItem(BOT_AVATAR_STYLE_STORAGE_KEY)
      .then((saved) => {
        if (userHasChosenStyle) return;
        if (isValidBotAvatarStyle(saved)) activeStyle.set(saved);
      })
      .catch(() => {});
  } catch {
    // Ignore storage unavailability
  }

  try {
    void Storage.getItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY)
      .then((saved) => {
        if (userHasChosenLiveEyes) return;
        const parsed = parseStoredBotAvatarLiveEyes(saved);
        if (parsed !== null) activeLiveEyes.set(parsed);
      })
      .catch(() => {});
  } catch {
    // Ignore storage unavailability
  }
}

/** Sync persisted Bloub avatar preferences from a Host `settings.get()` snapshot without clobbering user clicks. */
export function syncBotAvatarPrefsFromHost(
  snap?: { readonly botAvatarStyle?: unknown; readonly botAvatarLiveEyes?: unknown } | null,
): void {
  if (!snap) return;
  if (!userHasChosenStyle && isValidBotAvatarStyle(snap.botAvatarStyle)) {
    activeStyle.set(snap.botAvatarStyle);
    try {
      void Storage.setItem(BOT_AVATAR_STYLE_STORAGE_KEY, snap.botAvatarStyle).catch(() => {});
    } catch {
      // Ignore storage unavailability
    }
  }
  if (!userHasChosenLiveEyes) {
    const parsed = parseStoredBotAvatarLiveEyes(snap.botAvatarLiveEyes);
    if (parsed !== null) {
      activeLiveEyes.set(parsed);
      try {
        void Storage.setItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY, String(parsed)).catch(() => {});
      } catch {
        // Ignore storage unavailability
      }
    }
  }
}

/** Reset Bloub avatar preference state for deterministic unit tests. */
export function resetBotAvatarPrefsForTest(
  style: BotAvatarStyle = DEFAULT_BOT_AVATAR_STYLE,
  liveEyes: boolean = DEFAULT_BOT_AVATAR_LIVE_EYES,
): void {
  userHasChosenStyle = false;
  userHasChosenLiveEyes = false;
  activeStyle.set(isValidBotAvatarStyle(style) ? style : DEFAULT_BOT_AVATAR_STYLE);
  activeLiveEyes.set(typeof liveEyes === "boolean" ? liveEyes : DEFAULT_BOT_AVATAR_LIVE_EYES);
}
