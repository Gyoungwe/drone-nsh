import { expect, open, test } from "nsh/test";

const DESKTOP_HARNESS = "../../../tests/harnesses/app/__break_ui_harness__.tsx";
const MOBILE_HARNESS = "../../../tests/harnesses/screens/mobile/__iphone16pro_harness__.tsx";

test("break-ui desktop: worst-case, empty and 1,000-row datasets boot the workbench without overflow crashes", async () => {
  for (const mode of ["worst", "empty", "huge"] as const) {
    const app = await open(DESKTOP_HARNESS, { width: 1280, height: 820, platform: "macos", host: { params: { mode } } });
    await app.waitFor("id:screen-home");
    await app.waitFor("id:workbench-status-bar");
    expect(app.shows("id:break-ui-dev-toggle")).toBe(true);
    const text = app.texts().join("\n");
    expect(text).not.toContain("NaN");
    expect(text).not.toContain("undefined");
    if (mode === "huge") expect(text).toMatch(/1,020 (篇|papers)/);
  }
});

test("break-ui desktop: worst-case conversation opens with extreme titles and stays inside the window", async () => {
  const app = await open(DESKTOP_HARNESS, { width: 1280, height: 820, platform: "macos", host: { params: { mode: "worst" } } });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-session-open-sess-worst-1");
  await app.waitFor("id:dock-conversation-sess-worst-1");
  await app.waitFor("id:conversation-input");
  const input = app.layout("id:conversation-input");
  expect(input).toBeDefined();
  expect(input!.x + input!.width).toBeLessThanOrEqual(1280);
});

test("break-ui mobile: worst-case header, sessions sheet and literature list stay inside 393pt without overlap", async () => {
  const app = await open(MOBILE_HARNESS, {
    width: 393,
    height: 852,
    platform: "ios",
    host: { params: { mode: "shell", dataset: "worst" } },
  });
  await app.waitFor("id:mobile-tab-bar");
  const title = app.layout("id:mobile-chat-title");
  const files = app.layout("id:mobile-chat-open-files");
  expect(title).toBeDefined();
  expect(files).toBeDefined();
  expect(title!.x + title!.width).toBeLessThanOrEqual(files!.x);
  expect(files!.width).toBeGreaterThanOrEqual(44);

  await app.press("id:mobile-chat-open-sessions");
  await app.waitFor("id:mobile-sessions-sheet");
  const row = app.layout("id:mobile-session-item-sess-worst-2");
  expect(row).toBeDefined();
  expect(row!.x + row!.width).toBeLessThanOrEqual(393);
  expect(app.texts().join("\n")).toContain("1,000,000");
  await app.press("id:mobile-sessions-close");
  await app.waitUntil(() => !app.shows("id:mobile-sessions-sheet"));

  await app.press("id:mobile-tab-literature");
  await app.waitFor("id:mobile-lit-card-lit-worst-1");
  expect(app.texts().join("\n")).toContain("未命名文献");
  const card = app.layout("id:mobile-lit-card-lit-worst-1");
  expect(card).toBeDefined();
  expect(card!.x + card!.width).toBeLessThanOrEqual(393);
});

test("break-ui mobile: 1,000+ papers render progressively with a load-more control", async () => {
  const app = await open(MOBILE_HARNESS, {
    width: 393,
    height: 852,
    platform: "ios",
    host: { params: { mode: "shell", dataset: "huge" } },
  });
  await app.waitFor("id:mobile-tab-bar");
  await app.press("id:mobile-tab-literature");
  await app.waitFor("id:mobile-lit-card-lit-huge-1");
  expect(app.shows("id:mobile-lit-card-lit-huge-80")).toBe(true);
  expect(app.shows("id:mobile-lit-card-lit-huge-81")).toBe(false);
  expect(app.shows("id:mobile-lit-load-more")).toBe(true);
});
