import { expect, open, test } from "nsh/test";
import { PAGE } from "../../theme/page";
import { setLanguage } from "../../i18n";
import { RAIL_BUTTON_SIZE } from "./ShellMotion";
import { settingsLabel, systemSettingsLabel } from "./SidebarSettingsButton";
import { formatShortcut, WORKBENCH_SHORTCUTS } from "./workbench-commands";

const HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";
const APP = "../../../__app_harness__.tsx";

const centerY = (r: { y: number; height: number }) => r.y + r.height / 2;
const centerX = (r: { x: number; width: number }) => r.x + r.width / 2;

function expectRowAlignment(app: Awaited<ReturnType<typeof open>>) {
  const btn = app.layout("id:sidebar-system-settings")!;
  const box = app.layout("id:sidebar-settings-icon-box")!;
  const gear = app.layout("id:sidebar-settings-gear-icon")!;
  const label = app.layout("id:sidebar-settings-label")!;
  const chev = app.layout("id:ui-icon-chevrons-up-down")!;

  expect(btn.height).toBe(40);
  expect(Math.abs(centerY(box) - centerY(btn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(gear) - centerY(box))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(label) - centerY(box))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(chev) - centerY(box))).toBeLessThanOrEqual(0.5);

  // No vertical clipping and strict left-to-right non-overlap inside the button bounds
  expect(label.y).toBeGreaterThanOrEqual(btn.y);
  expect(label.y + label.height).toBeLessThanOrEqual(btn.y + btn.height);
  expect(box.x).toBeGreaterThanOrEqual(btn.x);
  expect(box.x + box.width).toBeLessThanOrEqual(label.x);
  expect(label.x + label.width).toBeLessThanOrEqual(chev.x);
  expect(chev.x + chev.width).toBeLessThanOrEqual(btn.x + btn.width);
}

test("SidebarSettingsButton labels include shortcut hint for a11y/tooltip in zh and en", () => {
  const shortcut = formatShortcut(WORKBENCH_SHORTCUTS.settings);
  expect(shortcut).toBe("⌘,");
  setLanguage("zh");
  try {
    expect(settingsLabel()).toBe("设置");
    expect(systemSettingsLabel()).toBe(`设置 (${shortcut})`);

    setLanguage("en");
    expect(settingsLabel()).toBe("Settings");
    expect(systemSettingsLabel()).toBe(`Settings (${shortcut})`);
  } finally {
    setLanguage("zh");
  }
});

test("expanded row and collapsed rail settings button stay single-line, aligned, and accessible", async () => {
  const app = await open(HARNESS, {
    width: 1280,
    height: 820,
    platform: "macos",
    host: { params: { viewportMode: "desktop", hour: 9, defaultInspectorOpen: false } },
  });

  // Expanded row (inactive)
  expect(app.shows("id:sidebar-settings-footer-row")).toBe(true);
  expect(app.shows("id:sidebar-settings-label")).toBe(true);
  expect(app.shows("id:sidebar-settings-icon-box")).toBe(true);

  const btnTexts = app.texts("id:sidebar-system-settings");
  expect(btnTexts).toEqual(["设置"]);
  const allTexts = app.texts().join("\n");
  expect(allTexts).not.toContain("浅色液态玻璃");
  expect(allTexts).not.toContain("温润亚麻");
  expect(allTexts).not.toContain("Light Glass");
  expect(allTexts).not.toContain("Warm Alabaster");
  expect(allTexts).not.toContain("⌘,");

  const a11yRow = app.accessibility("id:sidebar-system-settings");
  expect(a11yRow?.label).toBe("设置 (⌘,)");
  expect(a11yRow?.selected).toBe(false);
  expectRowAlignment(app);

  // Active state in expanded row (bold label must remain centered without clipping)
  await app.press("id:sidebar-system-settings");
  expect(app.texts()).toContain("route:settings");
  expect(app.accessibility("id:sidebar-system-settings")?.selected).toBe(true);
  expectRowAlignment(app);

  // Return home, collapse to 52px icon rail, and verify rail geometry + a11y + click
  await app.press("id:sidebar-nav-home");
  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:sidebar-settings-footer-rail")).toBe(true);
  expect(app.shows("id:sidebar-settings-label")).toBe(false);
  expect(app.shows("id:ui-icon-chevrons-up-down")).toBe(false);

  const railBtn = app.layout("id:sidebar-system-settings")!;
  const railBox = app.layout("id:sidebar-settings-icon-box")!;
  const railGear = app.layout("id:sidebar-settings-gear-icon")!;
  expect(railBtn.width).toBe(RAIL_BUTTON_SIZE);
  expect(railBtn.height).toBe(RAIL_BUTTON_SIZE);
  expect(Math.abs(centerX(railBox) - centerX(railBtn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(railBox) - centerY(railBtn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerX(railGear) - centerX(railBox))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(railGear) - centerY(railBox))).toBeLessThanOrEqual(0.5);

  const a11yRail = app.accessibility("id:sidebar-system-settings");
  expect(a11yRail?.label).toBe("设置 (⌘,)");
  expect(a11yRail?.selected).toBe(false);

  await app.press("id:sidebar-system-settings");
  expect(app.texts()).toContain("route:settings");
  expect(app.accessibility("id:sidebar-system-settings")?.selected).toBe(true);
});

test("English copy, Soft Light Glass theme, and 16px font scale preserve single-line alignment", async () => {
  const app = await open(APP, { width: 1280, height: 820, platform: "macos" });
  await app.waitFor("id:sidebar-system-settings");

  // Switch to English via StatusBar toggle
  await app.press("id:statusbar-lang");
  await app.waitUntil(() => app.texts("id:sidebar-system-settings").includes("Settings"));

  expect(app.texts("id:sidebar-system-settings")).toEqual(["Settings"]);
  expect(app.accessibility("id:sidebar-system-settings")?.label).toBe("Settings (⌘,)");
  expectRowAlignment(app);

  // Open Settings (active state), switch to Soft Light Glass & 16px global font size
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:settings-nav-appearance");
  await app.press("id:settings-nav-appearance");
  await app.waitFor("id:settings-theme-preset-seg");
  expect(app.accessibility("id:sidebar-system-settings")?.selected).toBe(true);

  await app.press("text:Soft Light Glass · Terracotta");
  await app.press("text:Large 16px");
  await app.wait(30);

  expect(app.texts("id:sidebar-system-settings")).toEqual(["Settings"]);
  expect(app.accessibility("id:sidebar-system-settings")?.label).toBe("Settings (⌘,)");
  expectRowAlignment(app);

  // Shrink sidebar to its minimum desktop width (PAGE.sidebarMin) and verify single-line layout + non-overflow
  await app.drag("id:sidebar-resize", { x: -120, y: 0 });
  const leftPanel = app.layout("id:workbench-left-panel")!;
  expect(leftPanel.width).toBeGreaterThanOrEqual(PAGE.sidebarMin);
  expect(leftPanel.width).toBeLessThanOrEqual(PAGE.sidebarMin + 5);
  expectRowAlignment(app);

  // Hover reveals LabelTooltip with shortcut hint in row mode, and rail mode keeps alignment in Glass + 16px
  await app.hover("id:sidebar-system-settings");
  await app.waitFor("text:Settings (⌘,)");
  await app.press("id:topbar-toggle-sidebar");
  expect(app.shows("id:sidebar-settings-footer-rail")).toBe(true);
  expect(app.accessibility("id:sidebar-system-settings")?.label).toBe("Settings (⌘,)");
  expect(app.accessibility("id:sidebar-system-settings")?.selected).toBe(true);
  await app.hover("id:sidebar-system-settings");
  await app.waitFor("text:Settings (⌘,)");
  const railBtn = app.layout("id:sidebar-system-settings")!;
  const railBox = app.layout("id:sidebar-settings-icon-box")!;
  const railGear = app.layout("id:sidebar-settings-gear-icon")!;
  expect(railBtn.width).toBe(RAIL_BUTTON_SIZE);
  expect(railBtn.height).toBe(RAIL_BUTTON_SIZE);
  expect(Math.abs(centerX(railBox) - centerX(railBtn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(railBox) - centerY(railBtn))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerX(railGear) - centerX(railBox))).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centerY(railGear) - centerY(railBox))).toBeLessThanOrEqual(0.5);
});
