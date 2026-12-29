import { expect, open, test } from "nsh/test";
import {
  INSET_SCROLLBAR,
  insetScrollbarTheme,
  insetThumbMetrics,
  isScrollOverflowing,
  MENU_ITEM_PADDING_X,
  MENU_WIDTH,
  menuItemHoverStyle,
  menuItemStyle,
  menuLabelStyle,
  menuPopupStyle,
  menuSeparatorStyle,
  SCROLL_AREA_BAR,
} from "../../primitives";
import { getPaletteForPreset, palette, RADIUS, setDroneThemePreset, SPACE } from "../../theme";

const HARNESS = "../../../tests/harnesses/screens/shell/__test_harness.tsx";

test("right-click menus share one theme look: popover card, hairline, hover capsules, warm shadow", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    setDroneThemePreset(preset, { persist: false });
    const p = getPaletteForPreset(preset);
    const popup = menuPopupStyle() as Record<string, unknown>;
    expect(popup.backgroundColor).toBe(p.popover);
    expect(popup.borderColor).toBe(p.border);
    expect(popup.borderWidth).toBe(1);
    expect(popup.borderRadius).toBe(RADIUS.overlay);
    expect(popup.minWidth).toBe(MENU_WIDTH.min);
    expect(popup.maxWidth).toBe(MENU_WIDTH.max);
    expect(String(popup.boxShadow)).toContain(preset === "light-glass" ? "0.10)" : "0.14)");
    expect(p.popover.startsWith("#")).toBe(true);
    expect("backdropFilter" in popup).toBe(false);
    expect(menuItemHoverStyle().backgroundColor).toBe(p.surfaceHover);
    expect(menuSeparatorStyle().backgroundColor).toBe(p.border);
    expect(menuLabelStyle(false).color).toBe(p.ink);
    expect(menuLabelStyle(true).color).toBe(p.destructive);
  }
  setDroneThemePreset("warm-alabaster", { persist: false });
  const item = menuItemStyle() as Record<string, unknown>;
  expect(item.paddingHorizontal).toBe(MENU_ITEM_PADDING_X);
  expect(item.flexDirection).toBe("row");
  expect(item.borderRadius).toBe(RADIUS.tag);
  expect("width" in item).toBe(false);
  expect(menuItemStyle(true).opacity).toBe(0.45);
  expect(MENU_WIDTH.min >= 156 && MENU_WIDTH.min <= 168).toBe(true);
  expect(MENU_WIDTH.max).toBe(260);
});

test("a drawn right-click menu hugs its labels: no empty band on the right", async () => {
  const app = await open(HARNESS, { width: 1280, height: 820, platform: "macos", host: { params: { viewportMode: "desktop", richSidebarProjects: true } } });
  await app.rightClick("id:sidebar-session-sess-virome-1");
  const itemId = "id:sidebar-session-menu-sess-virome-1-item-rename-sess-virome-1";
  await app.waitFor(itemId);
  const item = app.layout(itemId)!;
  const label = app.layout("text:重命名会话")!;
  // Short labels: the card sits at its 156pt floor (popup padding SPACE.xs=4 + 1px hairline each side), never wider.
  expect(item.width).toBeLessThanOrEqual(MENU_WIDTH.min - (SPACE.xs + 1) * 2);
  // Label starts one balanced inset in and is not stretched across the row (no reserved right column).
  expect(Math.abs(label.x - item.x - MENU_ITEM_PADDING_X)).toBeLessThanOrEqual(1);
  expect(label.width).toBeLessThan(item.width - MENU_ITEM_PADDING_X * 2);
});

test("inset scrollbar: hidden while content fits, proportional pill with a 28pt floor when it overflows", () => {
  expect(isScrollOverflowing(400, 400)).toBe(false);
  expect(isScrollOverflowing(402, 400)).toBe(false);
  expect(isScrollOverflowing(403, 400)).toBe(true);
  expect(isScrollOverflowing(500, 0)).toBe(false);
  expect(insetThumbMetrics(300, 400, 0)).toBeNull();

  const top = insetThumbMetrics(800, 400, 0)!;
  expect(top.top).toBe(INSET_SCROLLBAR.insetY);
  expect(top.height).toBe((400 - 8) * 0.5);
  const mid = insetThumbMetrics(800, 400, 200)!;
  const end = insetThumbMetrics(800, 400, 400)!;
  expect(mid.top).toBeGreaterThan(top.top);
  expect(end.top + end.height).toBe(400 - INSET_SCROLLBAR.insetY);
  const long = insetThumbMetrics(100_000, 400, 0)!;
  expect(long.height).toBe(INSET_SCROLLBAR.minThumb);

  setDroneThemePreset("warm-alabaster", { persist: false });
  const theme = insetScrollbarTheme();
  expect(theme.mode).toBe("always");
  expect(theme.minThumbLength).toBe(28);
  const bar = theme.vertical!.style as Record<string, unknown>;
  // Round 9: the bar rides the column's outer edge (1pt off it), 5pt thin.
  expect(bar.right).toBe(1);
  expect(bar.width).toBe(5);
  // Horizontal strips (dock tab bars, session capsules) never show a bar.
  const hbar = theme.horizontal!.style as Record<string, unknown>;
  expect(hbar.height).toBe(0);
  expect(hbar.opacity).toBe(0);
  const thumb = theme.vertical!.thumbStyle as Record<string, unknown>;
  expect(thumb.borderRadius).toBe(RADIUS.pill);
  expect(thumb.backgroundColor).toBe(palette().inkSubtle);
});

test("sidebar: header and nav stay put, only the project / session list scrolls, bar only on overflow", async () => {
  const roomy = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { viewportMode: "desktop" } } });
  await roomy.waitFor("id:sidebar-session-list");
  expect(roomy.shows("id:sidebar-session-list-thumb")).toBe(false);

  const tight = await open(HARNESS, { width: 1280, height: 640, platform: "macos", host: { params: { viewportMode: "desktop", richSidebarProjects: true } } });
  await tight.waitFor("id:sidebar-session-list");
  await tight.waitUntil(() => tight.shows("id:sidebar-session-list-thumb"));
  const navBefore = tight.layout("id:sidebar-nav-routes")!;
  const searchBefore = tight.layout("id:sidebar-session-search")!;
  const thumbBefore = tight.layout("id:sidebar-session-list-thumb")!;
  const listFrame = tight.layout("id:sidebar-session-list-frame")!;
  // The thumb rides the list's outer right edge (2pt inset via unified ScrollArea).
  expect(Math.round(listFrame.x + listFrame.width - (thumbBefore.x + thumbBefore.width))).toBe(SCROLL_AREA_BAR.insetRight);

  await tight.scroll("id:sidebar-session-list", 160);
  await tight.waitUntil(() => tight.layout("id:sidebar-session-list-thumb")!.y > thumbBefore.y);
  expect(tight.layout("id:sidebar-nav-routes")!.y).toBe(navBefore.y);
  expect(tight.layout("id:sidebar-session-search")!.y).toBe(searchBefore.y);
  expect(tight.layout("id:sidebar-session-list-thumb")!.height).toBeGreaterThanOrEqual(INSET_SCROLLBAR.minThumb);
});

test("non-fullscreen short/narrow window: sidebar scrollbar sits flush-right and never overlaps sort icon or project names", async () => {
  const app = await open(HARNESS, {
    width: 1100,
    height: 640,
    platform: "macos",
    host: { params: { viewportMode: "desktop", richSidebarProjects: true } },
  });
  await app.waitFor("id:sidebar-session-list");
  await app.waitUntil(() => app.shows("id:sidebar-session-list-thumb"));

  const listFrame = app.layout("id:sidebar-session-list-frame")!;
  const thumb = app.layout("id:sidebar-session-list-thumb")!;
  const sortBtn = app.layout("id:sidebar-project-sort")!;
  const newProjBtn = app.layout("id:sidebar-new-project")!;
  const projectToggle = app.layout("id:sidebar-project-toggle-0")!;

  // Scrollbar rides flush-right (2pt inset) of the sidebar scroll frame
  expect(Math.round(listFrame.x + listFrame.width - (thumb.x + thumb.width))).toBe(SCROLL_AREA_BAR.insetRight);
  // Sort button, new-project button, and project toggle stay strictly to the left of the scrollbar thumb
  expect(sortBtn.x + sortBtn.width).toBeLessThanOrEqual(thumb.x);
  expect(newProjBtn.x + newProjBtn.width).toBeLessThanOrEqual(thumb.x);
  expect(projectToggle.x + projectToggle.width).toBeLessThanOrEqual(thumb.x);
});
