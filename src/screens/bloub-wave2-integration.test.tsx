import { expect, open, test } from "nsh/test";

const HARNESS = "../../tests/harnesses/screens/__bloub_wave2_harness__.tsx";

test("Wave 2A+2B: hides redundant 主助手 text in message/composer/swarm, keeps custom & ephemeral names, and syncs settings/picker", async () => {
  const app = await open(HARNESS, {
    width: 1120,
    height: 900,
    platform: "macos",
    clock: {},
  });

  // 1. HomeScreen companion avatar mounts at 60px with live eyes
  expect(app.shows("id:home-companion-avatar")).toBe(true);
  expect(app.layout("id:home-companion-avatar")?.width).toBe(60);
  expect(app.shows("id:home-companion-avatar-live-eyes")).toBe(true);

  // 2. Composer BotSelect hides redundant "主助手" text in collapsed trigger
  expect(app.shows("id:wave2-bot-select")).toBe(true);
  expect(app.texts("id:wave2-bot-select").join("")).not.toContain("主助手");

  // 3. Built-in MessageAuthorHeader hides "主助手" text while preserving a11y label & live eyes; custom bot keeps name
  expect(app.shows("id:wave2-msg-builtin-avatar")).toBe(true);
  expect(app.shows("id:wave2-msg-builtin-avatar-live-eyes")).toBe(true);
  expect(app.shows("id:wave2-msg-builtin-name")).toBe(false);
  expect(app.accessibility("id:wave2-msg-builtin-avatar")?.label).toBe("主助手");

  expect(app.shows("id:wave2-msg-custom-name")).toBe(true);
  expect(app.texts("id:wave2-msg-custom-name").join("")).toBe("组学专员");

  // 4. Swarm MemberCapsule: lead hides "scheduler" text, ephemeral worker retains "hic-scaffold" + live eyes
  expect(app.shows("id:wave2-swarm-lead")).toBe(true);
  expect(app.texts("id:wave2-swarm-lead").join("")).toBe("");
  expect(app.shows("id:wave2-swarm-ephemeral")).toBe(true);
  expect(app.texts("id:wave2-swarm-ephemeral").join("")).toContain("hic-scaffold");

  // 5. Settings BotAvatarStyleCard switches material 0-restart and disables live eyes on non-plush
  expect(app.shows("id:wave2-style-card")).toBe(true);
  await app.press("id:settings-bot-style-tile-sticker");
  await app.clock!.runFor(50);
  expect(app.shows("id:settings-bot-style-selected-sticker")).toBe(true);
  expect(app.texts("id:settings-bot-live-eyes-desc").join("")).toContain("静态样式");
  expect(app.shows("id:home-companion-avatar-live-eyes")).toBe(false);
  expect(app.shows("id:home-companion-avatar-static")).toBe(true);

  await app.press("id:settings-bot-style-tile-plush");
  await app.clock!.runFor(50);
  expect(app.shows("id:settings-bot-style-selected-plush")).toBe(true);
  expect(app.shows("id:home-companion-avatar-live-eyes")).toBe(true);

  // 6. Ops BotAvatarPickerRow switches insect override without rebounding to server bot.avatar and jumps to Appearance settings
  await app.press("id:ops-bot-avatar-opt-mantis");
  await app.clock!.runFor(50);
  expect(app.shows("id:ops-bot-avatar-reset-bee")).toBe(true);
  expect(app.texts("id:wave2-meta").join("")).toBe("0:mantis");

  await app.press("id:ops-bot-avatar-reset-bee");
  await app.clock!.runFor(50);
  expect(app.shows("id:ops-bot-avatar-reset-bee")).toBe(false);
  expect(app.texts("id:wave2-meta").join("")).toBe("0:reset");

  await app.press("id:ops-bot-avatar-style-link");
  await app.clock!.runFor(50);
  expect(app.texts("id:wave2-meta").join("")).toBe("1:reset");

  // 7. Session done retention activates live eyes ONLY on the latest assistant message, NEVER on historical turn tails
  expect(app.shows("id:msg-author-hist-tail-1-avatar-live-eyes")).toBe(false);
  expect(app.shows("id:msg-author-latest-msg-2-avatar-live-eyes")).toBe(false);
  await app.press("id:wave2-trigger-done");
  await app.clock!.runFor(50);
  expect(app.shows("id:msg-author-hist-tail-1-avatar-live-eyes")).toBe(false);
  expect(app.shows("id:msg-author-latest-msg-2-avatar-live-eyes")).toBe(true);
});
