import { Storage } from "nsh";
import { expect, test } from "nsh/test";
import {
  BOT_AVATAR_LIVE_EYES_STORAGE_KEY,
  BOT_AVATAR_STYLE_STORAGE_KEY,
  BOT_AVATAR_STYLES,
  botAvatarLiveEyes,
  botAvatarStyle,
  DEFAULT_BOT_AVATAR_STYLE,
  hydrateBotAvatarPrefs,
  isValidBotAvatarStyle,
  parseStoredBotAvatarLiveEyes,
  resetBotAvatarPrefsForTest,
  setBotAvatarLiveEyes,
  setBotAvatarStyle,
  syncBotAvatarPrefsFromHost,
} from "./bot-avatar-prefs";

test("bot-avatar-prefs defaults to plush + liveEyes=true and switches reactively with Storage persistence", async () => {
  resetBotAvatarPrefsForTest();
  expect(botAvatarStyle()).toBe(DEFAULT_BOT_AVATAR_STYLE);
  expect(botAvatarStyle()).toBe("plush");
  expect(botAvatarLiveEyes()).toBe(true);

  for (const style of BOT_AVATAR_STYLES) {
    setBotAvatarStyle(style);
    expect(botAvatarStyle()).toBe(style);
  }
  setBotAvatarStyle("sticker");
  setBotAvatarLiveEyes(false);
  expect(botAvatarStyle()).toBe("sticker");
  expect(botAvatarLiveEyes()).toBe(false);

  await new Promise((r) => setTimeout(r, 15));
  expect(await Storage.getItem(BOT_AVATAR_STYLE_STORAGE_KEY)).toBe("sticker");
  expect(await Storage.getItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY)).toBe("false");

  resetBotAvatarPrefsForTest();
});

test("hydrateBotAvatarPrefs restores valid stored values and safely ignores corrupt storage", async () => {
  await Storage.setItem(BOT_AVATAR_STYLE_STORAGE_KEY, "led");
  await Storage.setItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY, "false");
  resetBotAvatarPrefsForTest("plush", true);

  hydrateBotAvatarPrefs();
  await new Promise((r) => setTimeout(r, 15));
  expect(botAvatarStyle()).toBe("led");
  expect(botAvatarLiveEyes()).toBe(false);

  // Corrupt values must safely fall back to defaults
  await Storage.setItem(BOT_AVATAR_STYLE_STORAGE_KEY, "invalid-material");
  await Storage.setItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY, "not-a-bool");
  resetBotAvatarPrefsForTest("plush", true);

  hydrateBotAvatarPrefs();
  await new Promise((r) => setTimeout(r, 15));
  expect(botAvatarStyle()).toBe("plush");
  expect(botAvatarLiveEyes()).toBe(true);

  expect(isValidBotAvatarStyle("plush")).toBe(true);
  expect(isValidBotAvatarStyle("flat")).toBe(true);
  expect(isValidBotAvatarStyle("sticker")).toBe(true);
  expect(isValidBotAvatarStyle("led")).toBe(true);
  expect(isValidBotAvatarStyle("3d")).toBe(false);
  expect(parseStoredBotAvatarLiveEyes("true")).toBe(true);
  expect(parseStoredBotAvatarLiveEyes("false")).toBe(false);
  expect(parseStoredBotAvatarLiveEyes("yes")).toBeNull();

  resetBotAvatarPrefsForTest();
});

test("explicit user selection before async hydration completes is never overwritten", async () => {
  await Storage.setItem(BOT_AVATAR_STYLE_STORAGE_KEY, "flat");
  await Storage.setItem(BOT_AVATAR_LIVE_EYES_STORAGE_KEY, "false");
  resetBotAvatarPrefsForTest("plush", true);

  hydrateBotAvatarPrefs();
  setBotAvatarStyle("sticker", { persist: false });
  setBotAvatarLiveEyes(true, { persist: false });

  await new Promise((r) => setTimeout(r, 15));
  expect(botAvatarStyle()).toBe("sticker");
  expect(botAvatarLiveEyes()).toBe(true);

  resetBotAvatarPrefsForTest();
});

test("syncBotAvatarPrefsFromHost applies valid host settings without clobbering explicit user clicks", () => {
  resetBotAvatarPrefsForTest("plush", true);
  syncBotAvatarPrefsFromHost({ botAvatarStyle: "led", botAvatarLiveEyes: false });
  expect(botAvatarStyle()).toBe("led");
  expect(botAvatarLiveEyes()).toBe(false);

  // Invalid values are ignored
  syncBotAvatarPrefsFromHost({ botAvatarStyle: "3d", botAvatarLiveEyes: "nope" });
  expect(botAvatarStyle()).toBe("led");
  expect(botAvatarLiveEyes()).toBe(false);

  // Explicit user choice wins over subsequent host sync
  setBotAvatarStyle("flat", { persist: false });
  setBotAvatarLiveEyes(true, { persist: false });
  syncBotAvatarPrefsFromHost({ botAvatarStyle: "sticker", botAvatarLiveEyes: false });
  expect(botAvatarStyle()).toBe("flat");
  expect(botAvatarLiveEyes()).toBe(true);

  resetBotAvatarPrefsForTest();
});
