import { expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import { settingsLabel, systemSettingsLabel } from "./SidebarSettingsButton";

const HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";

test("SidebarSettingsButton labels include shortcut hint for a11y/tooltip in zh and en", () => {
  setLanguage("zh");
  try {
    expect(settingsLabel()).toBe("设置");
    expect(systemSettingsLabel()).toBe("设置 (⌘,)");

    setLanguage("en");
    expect(settingsLabel()).toBe("Settings");
    expect(systemSettingsLabel()).toBe("Settings (⌘,)");
  } finally {
    setLanguage("zh");
  }
});

test("expanded sidebar settings button is single-line and vertically centered with icons", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", hour: 9, defaultInspectorOpen: false } },
  });

  expect(app.shows("id:sidebar-settings-footer-row")).toBe(true);
  expect(app.shows("id:sidebar-settings-label")).toBe(true);
  expect(app.shows("id:sidebar-settings-icon-box")).toBe(true);

  const texts = app.texts().join("\n");
  expect(app.texts()).toContain("设置");
  expect(texts).not.toContain("浅色液态玻璃");
  expect(texts).not.toContain("温润亚麻");
  expect(texts).not.toContain("Light Glass");
  expect(texts).not.toContain("Warm Alabaster");
  expect(texts).not.toContain("⌘,");

  const btn = app.layout("id:sidebar-system-settings")!;
  const box = app.layout("id:sidebar-settings-icon-box")!;
  const label = app.layout("id:sidebar-settings-label")!;
  const chev = app.layout("id:ui-icon-chevrons-up-down")!;

  expect(btn.height).toBe(40);
  const center = (r: { y: number; height: number }) => r.y + r.height / 2;
  expect(Math.abs(center(box) - center(btn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(center(label) - center(box))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(center(chev) - center(box))).toBeLessThanOrEqual(0.5);

  await app.press("id:sidebar-system-settings");
  expect(app.texts()).toContain("route:settings");
});
