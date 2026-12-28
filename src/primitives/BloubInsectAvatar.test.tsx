import { expect, open, test } from "nsh/test";
import {
  botAvatarOverrides,
  hydrateBotAvatarMapFromBots,
  isBuiltinInsectBot,
  resetBotAvatarStoreForTest,
  resolveBotInsect,
  resolveBotMemberInsect,
  setLocalBotAvatarOverride,
  shouldHideBotTextLabel,
} from "../app/bot-avatar-store";
import { shouldUseBloubLiveEyes } from "./BloubInsectAvatar";

const HARNESS = "../../tests/harnesses/primitives/__bloub_avatar_harness__.tsx";

const opts = (reducedMotion = false) => ({
  width: 960,
  height: 600,
  platform: "macos" as const,
  reducedMotion,
  clock: {},
});

test("BloubInsectAvatar mounts live eyes for plush >= 28px and falls back to static fast path for < 28px, non-plush, or pref off", async () => {
  const app = await open(HARNESS, opts(false));

  // Default: plush + liveEyes=true + size=32 + motionAllowed -> live path (eyeless + Canvas, no static)
  expect(app.shows("id:main-avatar")).toBe(true);
  expect(app.shows("id:main-avatar-eyeless")).toBe(true);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);
  expect(app.shows("id:main-avatar-static")).toBe(false);
  expect(app.layout("id:main-avatar")?.width).toBe(32);
  expect(app.layout("id:main-avatar")?.height).toBe(32);

  // Explicit accessibilityLabel preserved
  expect(app.accessibility("id:custom-label-avatar")?.label).toBe("Custom Literature Label");

  // Size < 28 (24px) -> forces static fast path (zero Canvas)
  await app.press("id:btn-size-24");
  await app.clock!.runFor(50);
  expect(app.shows("id:main-avatar-static")).toBe(true);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(false);
  expect(app.layout("id:main-avatar")?.width).toBe(24);

  // Restore size 60 + ambient breathing -> live path + breath wrapper mounted
  await app.press("id:btn-size-60");
  await app.press("id:btn-breath-on");
  await app.clock!.runFor(100);
  expect(app.shows("id:main-avatar-eyeless")).toBe(true);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);
  expect(app.shows("id:main-avatar-breath")).toBe(true);
  expect(app.layout("id:main-avatar")?.width).toBe(60);

  // Switch activityKind -> thinking / done keeps live canvas mounted without crashing
  await app.press("id:btn-act-thinking");
  await app.clock!.runFor(100);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);
  await app.press("id:btn-act-done");
  await app.clock!.runFor(100);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);

  // Switch to flat / sticker / led -> static fast path (zero Canvas)
  for (const btnId of ["id:btn-style-flat", "id:btn-style-sticker", "id:btn-style-led"]) {
    await app.press(btnId);
    await app.clock!.runFor(50);
    expect(app.shows("id:main-avatar-static")).toBe(true);
    expect(app.shows("id:main-avatar-live-eyes")).toBe(false);
  }

  // Back to plush, then disable global liveEyes pref -> static fast path
  await app.press("id:btn-style-plush");
  await app.clock!.runFor(50);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);

  await app.press("id:btn-live-off");
  await app.clock!.runFor(50);
  expect(app.shows("id:main-avatar-static")).toBe(true);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(false);

  // Re-enable liveEyes, then force styleOverride="flat" -> static fast path
  await app.press("id:btn-live-on");
  await app.clock!.runFor(50);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(true);
  await app.press("id:btn-style-override-flat");
  await app.clock!.runFor(50);
  expect(app.shows("id:main-avatar-static")).toBe(true);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(false);
});

test("BloubInsectAvatar forces static fast path under reducedMotion (zero Canvas)", async () => {
  const app = await open(HARNESS, opts(true));

  expect(app.shows("id:main-avatar")).toBe(true);
  expect(app.shows("id:main-avatar-static")).toBe(true);
  expect(app.shows("id:main-avatar-eyeless")).toBe(false);
  expect(app.shows("id:main-avatar-live-eyes")).toBe(false);

  expect(shouldUseBloubLiveEyes("plush", true, 32, true, true)).toBe(true);
  expect(shouldUseBloubLiveEyes("plush", true, 27, true, true)).toBe(false);
  expect(shouldUseBloubLiveEyes("flat", true, 32, true, true)).toBe(false);
  expect(shouldUseBloubLiveEyes("plush", false, 32, true, true)).toBe(false);
  expect(shouldUseBloubLiveEyes("plush", true, 32, false, true)).toBe(false);
  expect(shouldUseBloubLiveEyes("plush", true, 32, true, false)).toBe(false);
});

test("bot-avatar-store override precedence and builtin label-hiding policy", () => {
  resetBotAvatarStoreForTest();
  expect(resolveBotInsect("main")).toBe("bee");
  expect(resolveBotInsect("literature")).toBe("dragonfly");

  hydrateBotAvatarMapFromBots([
    { id: "main", avatar: "mantis" },
    { id: "custom-omics", avatar: "beetle" },
  ]);
  expect(botAvatarOverrides()).toEqual({ main: "mantis", "custom-omics": "beetle" });
  expect(resolveBotInsect("main")).toBe("mantis");
  // Built-in alias propagation: "main" override applies to "bee" & "scheduler" without leaking to custom bots
  expect(resolveBotInsect("bee")).toBe("mantis");
  expect(resolveBotInsect("scheduler")).toBe("mantis");
  expect(resolveBotInsect("custom-omics")).toBe("beetle");
  expect(resolveBotMemberInsect("main", "bee")).toBe("mantis");
  expect(resolveBotMemberInsect("bee", "bee")).toBe("mantis");

  // Explicit avatar prop takes precedence over store override
  expect(resolveBotInsect("main", "ant")).toBe("ant");

  // Older host listBots() without avatar fields must not wipe optimistic local overrides
  hydrateBotAvatarMapFromBots([{ id: "main" }, { id: "literature" }]);
  expect(resolveBotInsect("bee")).toBe("mantis");

  // Local override & clear (including no rebound to stale server avatar)
  setLocalBotAvatarOverride("main", "dragonfly");
  expect(resolveBotInsect("main")).toBe("dragonfly");
  expect(resolveBotInsect("bee")).toBe("dragonfly");
  setLocalBotAvatarOverride("main", null);
  expect(resolveBotInsect("main")).toBe("bee");
  expect(resolveBotInsect("bee")).toBe("bee");
  expect(resolveBotMemberInsect("main", "dragonfly")).toBe("bee");

  // Built-in detection & text label suppression
  expect(isBuiltinInsectBot("main")).toBe(true);
  expect(isBuiltinInsectBot("literature", { isBuiltin: true, displayName: "文献助手" })).toBe(true);
  expect(isBuiltinInsectBot("custom-omics", { isBuiltin: false, displayName: "Omics" })).toBe(false);
  expect(isBuiltinInsectBot("@hic-scaffold", { ephemeral: true })).toBe(false);

  expect(shouldHideBotTextLabel("message", "main")).toBe(true);
  expect(shouldHideBotTextLabel("composer", "literature")).toBe(true);
  expect(shouldHideBotTextLabel("swarm", "scheduler")).toBe(true);
  expect(shouldHideBotTextLabel("swarm", "literature")).toBe(false);
  expect(shouldHideBotTextLabel("receipt", "main")).toBe(true);
  expect(shouldHideBotTextLabel("receipt", "analysis")).toBe(false);
  expect(shouldHideBotTextLabel("message", "custom-omics", { isBuiltin: false })).toBe(false);

  resetBotAvatarStoreForTest();
});
