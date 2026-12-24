import { expect, open, test } from "nsh/test";
import {
  isScrollAreaOverflowing,
  SCROLL_AREA_BAR,
  scrollAreaScrollbarTheme,
  scrollAreaThumbMetrics,
} from "./ScrollArea";
import {
  createMobileMarkdownStyles,
  mobileUserBubbleColors,
} from "../screens/mobile/MobileChatMessageRow";
import { buildKnowledgeGraphModel } from "../screens/knowledge/knowledge-graph-model";
import {
  LIGHT_GLASS_PALETTE,
  palette,
  RADIUS,
  setDroneThemePreset,
  setPaletteOverrideForTests,
  WARM_ALABASTER_PALETTE,
} from "../theme";
import { overlayShadow } from "../theme/overlay";
import { TRUE_DARK_HARNESS_PALETTE } from "../../tests/harnesses/shared/dark-palette";

const SHELL_HARNESS = "../../tests/harnesses/screens/shell/__test_harness.tsx";
const MOBILE_HARNESS = "../../tests/harnesses/screens/mobile/__iphone16pro_harness__.tsx";

test("ScrollArea: unified scrollbar theme adapts across Warm Alabaster, Light Glass & Dark palettes", () => {
  expect(SCROLL_AREA_BAR.insetRight).toBe(2);
  expect(SCROLL_AREA_BAR.gutterRight).toBe(10);
  expect(isScrollAreaOverflowing(300, 300)).toBe(false);
  expect(isScrollAreaOverflowing(303, 300)).toBe(true);
  expect(scrollAreaThumbMetrics(300, 300, 0)).toBeNull();
  const m = scrollAreaThumbMetrics(900, 300, 300)!;
  expect(m.height).toBeGreaterThanOrEqual(SCROLL_AREA_BAR.minThumb);

  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    setDroneThemePreset(preset, { persist: false });
    setPaletteOverrideForTests(null);
    const theme = scrollAreaScrollbarTheme();
    const bar = theme.vertical!.style as Record<string, unknown>;
    const thumb = theme.vertical!.thumbStyle as Record<string, unknown>;
    expect(bar.right).toBe(2);
    expect(bar.width).toBe(5);
    expect(thumb.borderRadius).toBe(RADIUS.pill);
    expect(thumb.backgroundColor).toBe(palette().inkSubtle);
  }

  setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
  const darkTheme = scrollAreaScrollbarTheme();
  expect((darkTheme.vertical!.thumbStyle as Record<string, unknown>).backgroundColor).toBe(
    TRUE_DARK_HARNESS_PALETTE.inkSubtle,
  );
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
});

test("Sidebar top-right collapse button has >=28x28 hit area, >=8px right safety margin and clear accessibilityLabel", async () => {
  const app = await open(SHELL_HARNESS, {
    width: 1360,
    height: 860,
    platform: "macos",
    host: { params: { viewportMode: "desktop", richSidebarProjects: true } },
  });
  await app.waitFor("id:topbar-toggle-sidebar");
  const sidebar = app.layout("id:workbench-sidebar")!;
  const toggle = app.layout("id:topbar-toggle-sidebar")!;
  expect(toggle.width).toBeGreaterThanOrEqual(28);
  expect(toggle.height).toBeGreaterThanOrEqual(28);
  const rightGap = sidebar.x + sidebar.width - (toggle.x + toggle.width);
  expect(rightGap).toBeGreaterThanOrEqual(8);
  expect(app.shows("id:sidebar-session-list-scrollbar")).toBe(true);
});

test("W0-Theme: knowledge-graph-model dynamically reads palette().graph across light & dark palettes", () => {
  const docs = [
    { path: "notes/a.md", title: "Alpha", content: "See [[Beta]]", tags: ["bio"], updatedAt: 1 },
    { path: "notes/b.md", title: "Beta", content: "Body", tags: ["bio"], updatedAt: 2 },
  ];
  const nodes = docs.map((d) => ({ id: d.path, path: d.path, title: d.title, kind: "note" as const, tags: d.tags }));

  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
  const warm = buildKnowledgeGraphModel(nodes, docs, [], { colorMode: "cluster" });
  expect(warm.clusters[0]?.color).toBe(WARM_ALABASTER_PALETTE.graph.clusterPalette[0]);

  setDroneThemePreset("light-glass", { persist: false });
  const glass = buildKnowledgeGraphModel(nodes, docs, [], { colorMode: "cluster" });
  expect(glass.clusters[0]?.color).toBe(LIGHT_GLASS_PALETTE.graph.clusterPalette[0]);

  const darkWithCustomGraph = {
    ...TRUE_DARK_HARNESS_PALETTE,
    graph: {
      ...TRUE_DARK_HARNESS_PALETTE.graph,
      clusterPalette: ["#52B796", "#E8B05B", "#69A9F5", "#F07178", "#A8B2C5", "#7A869E"] as const,
    },
  };
  setPaletteOverrideForTests(darkWithCustomGraph);
  const dark = buildKnowledgeGraphModel(nodes, docs, [], { colorMode: "cluster" });
  expect(dark.clusters[0]?.color).toBe("#52B796");
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
});

test("W0-Theme: overlayShadow provides warm brown floating shadow across themes", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    setDroneThemePreset(preset, { persist: false });
    const shadow = overlayShadow();
    expect(typeof shadow.boxShadow).toBe("string");
    expect(String(shadow.boxShadow)).toContain("rgba(");
  }
  setDroneThemePreset("warm-alabaster", { persist: false });
});

test("W0-Mobile: user bubble uses warm linen / charcoal ink (never #111) and compact Markdown styles", () => {
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
  const warm = mobileUserBubbleColors(WARM_ALABASTER_PALETTE);
  expect(warm.backgroundColor).toBe(WARM_ALABASTER_PALETTE.infoSurface);
  expect(warm.backgroundColor).not.toBe("#111");
  expect(warm.backgroundColor).not.toBe(WARM_ALABASTER_PALETTE.ink);
  expect(warm.textColor).toBe(WARM_ALABASTER_PALETTE.ink);

  const dark = mobileUserBubbleColors(TRUE_DARK_HARNESS_PALETTE);
  expect(dark.backgroundColor).toBe(TRUE_DARK_HARNESS_PALETTE.surfaceHover);
  expect(dark.textColor).toBe(TRUE_DARK_HARNESS_PALETTE.ink);

  const mdStyles = createMobileMarkdownStyles(WARM_ALABASTER_PALETTE);
  expect((mdStyles.root as { lineHeight?: number } | undefined)?.lineHeight).toBe(21);
});

test("W0-Mobile: iPhone 16 Pro chat renders assistant Markdown without raw ** markers", async () => {
  const app = await open(MOBILE_HARNESS, {
    width: 1100,
    height: 900,
    platform: "macos",
    host: { params: { mode: "shell" } },
  });
  await app.waitFor("id:mobile-chat-stream");
  // Harness loads seeded session messages; verify no assistant bubble leaks raw **bold** syntax
  const rendered = app.texts();
  for (const line of rendered) {
    expect(line.includes("**")).toBe(false);
  }
});
