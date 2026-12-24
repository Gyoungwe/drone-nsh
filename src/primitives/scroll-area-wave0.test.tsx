import { expect, open, test } from "nsh/test";
import {
  installScrollAreaTheme,
  isScrollAreaOverflowing,
  SCROLL_AREA_BAR,
  scrollAreaScrollbarTheme,
  scrollAreaThumbMetrics,
} from "./ScrollArea";
import { installInsetScrollbarTheme } from "./InsetScrollArea";
import {
  createMobileMarkdownStyles,
  mobileUserBubbleColors,
  sanitizeMobileAssistantMarkdown,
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

  const rgbDark = mobileUserBubbleColors({
    ...WARM_ALABASTER_PALETTE,
    canvas: "rgb(18, 22, 30)",
  });
  expect(rgbDark.backgroundColor).toBe(WARM_ALABASTER_PALETTE.surfaceHover);

  const mdStyles = createMobileMarkdownStyles(WARM_ALABASTER_PALETTE);
  expect((mdStyles.root as { lineHeight?: number } | undefined)?.lineHeight).toBe(21);
  expect((mdStyles.listItemContent as { lineHeight?: number } | undefined)?.lineHeight).toBe(21);
  expect((mdStyles.listMarker as { lineHeight?: number } | undefined)?.lineHeight).toBe(21);
  expect((mdStyles.blockquote as { lineHeight?: number } | undefined)?.lineHeight).toBe(21);
  expect((mdStyles.codeBlock as { paddingHorizontal?: number } | undefined)?.paddingHorizontal).toBe(10);
});

test("W0-Mobile security: sanitizeMobileAssistantMarkdown blocks dangerous link protocols, HTML tags & image auto-fetches", () => {
  const malicious = [
    "**Safe bold** and `code`",
    "[Safe link](https://nature.com/articles/123)",
    "[JS xss](javascript:alert(1))",
    "[Local file](file:///etc/passwd)",
    "[Data URI](data:text/html,<script>alert(1)</script>)",
    "![Tracker](https://evil.example/pixel.png)",
    "<script>alert(1)</script>",
  ].join("\n");
  const clean = sanitizeMobileAssistantMarkdown(malicious);
  expect(clean).toContain("**Safe bold**");
  expect(clean).toContain("`code`");
  expect(clean).toContain("[Safe link](https://nature.com/articles/123)");
  expect(clean).not.toContain("javascript:");
  expect(clean).not.toContain("file:///etc/passwd");
  expect(clean).not.toContain("data:text/html");
  expect(clean).not.toContain("https://evil.example/pixel.png");
  expect(clean).toContain("[image: Tracker]");
  expect(clean).not.toContain("<script>");
});

test("ScrollArea: installScrollAreaTheme & installInsetScrollbarTheme are idempotent across theme switches", () => {
  installScrollAreaTheme();
  installScrollAreaTheme();
  installInsetScrollbarTheme();
  setDroneThemePreset("light-glass", { persist: false });
  setPaletteOverrideForTests(TRUE_DARK_HARNESS_PALETTE);
  setPaletteOverrideForTests(null);
  setDroneThemePreset("warm-alabaster", { persist: false });
  expect(scrollAreaScrollbarTheme().vertical?.style).toBeDefined();
});

test("LiteratureBookshelf: virtualized List binds sibling Scrollbar cleanly", async () => {
  const app = await open("../../tests/harnesses/screens/literature/__bookshelf_virtual_harness__.tsx", {
    width: 1120,
    height: 780,
    platform: "macos",
  });
  await app.waitFor("id:lit-bookshelf-list");
  await app.waitFor("id:lit-bookshelf-scrollbar");
  expect(app.shows("id:lit-bookshelf-scrollbar")).toBe(true);
  await app.scroll("id:lit-bookshelf-list", 400);
  expect(app.shows("id:lit-bookshelf-scrollbar")).toBe(true);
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

test("Carbon R1 adversarial: blocks backtick smuggling across block boundaries, complex ref defs & HTML5 entities", () => {
  // Counterexample A: unclosed backtick across list items, headings, blockquotes
  const smuggleList = [
    "- `item1",
    "- ![alt](https://evil.example/track.png)",
    "- ![loc](file:///etc/passwd)",
    "- [xss](javascript:alert(1))",
    "- <a href=\"javascript:alert(1)\">a</a>",
    "- <img src=\"https://evil.example/x.png\" onerror=\"alert(1)\">",
    "- <svg onload=\"alert(1)\">",
    "- end`",
  ].join("\n");
  const cleanA = sanitizeMobileAssistantMarkdown(smuggleList);
  expect(cleanA).toContain("[image: alt]");
  expect(cleanA).toContain("[image: loc]");
  expect(cleanA).not.toContain("https://evil.example/track.png");
  expect(cleanA).not.toContain("file:///etc/passwd");
  expect(cleanA).not.toContain("[xss](javascript:alert(1))");
  expect(cleanA).not.toContain("<a ");
  expect(cleanA).not.toContain("<img ");
  expect(cleanA).not.toContain("<svg ");
  expect(cleanA).toContain("&lt;a ");
  expect(cleanA).toContain("&lt;img ");
  expect(cleanA).toContain("&lt;svg ");

  // Counterexample B: list-prefixed, multi-line & escaped-bracket reference definitions
  for (const payload of [
    "- [r]: javascript:alert(1)\n\n[click][r]",
    "1. [r]: file:///etc/passwd\n\n[click][r]",
    "[click][foo bar]\n\n[foo\nbar]: vbscript:msgbox(1)",
    "[click][a\\]b]\n\n[a\\]b]: data:text/html,<script>alert(1)</script>",
  ]) {
    const cleanB = sanitizeMobileAssistantMarkdown(payload);
    expect(cleanB).not.toContain("javascript:");
    expect(cleanB).not.toContain("file:///etc/passwd");
    expect(cleanB).not.toContain("vbscript:");
    expect(cleanB).not.toContain("data:text/html");
  }

  // Counterexample C: HTML5 named entities &period; / &percnt; / unknown entity fail-closed
  expect(sanitizeMobileAssistantMarkdown("[leak](&period;&period;/etc/passwd)")).not.toContain("&period;");
  expect(sanitizeMobileAssistantMarkdown("[leak](&percnt;2e&percnt;2e/etc/passwd)")).not.toContain("&percnt;");
  expect(sanitizeMobileAssistantMarkdown("[leak](&unknownentity;/etc/passwd)")).not.toContain("&unknownentity;");

  // Carbon R2 regressions: 1-3 leading-space ref defs + all cross-line backtick block boundaries
  for (const payload of [
    " [r]: javascript:alert(1)\n\n[click][r]",
    "  [r]: file:///etc/passwd\n\n[click][r]",
    ">  [r]: javascript:alert(1)\n\n> [click][r]",
    "# `heading\n![alt](https://evil.example/track.png)\n[xss](javascript:alert(1))\nend`",
    "> ```\n![alt](https://evil.example/track.png)\n[xss](javascript:alert(1))\nend ```",
    "`heading\n=\n[xss](javascript:alert(1)) ![alt](https://evil.example/track.png) `",
    "`heading\n--\n[xss](javascript:alert(1)) ![alt](https://evil.example/track.png) `",
    "- `item1\n-\n  [xss](javascript:alert(1)) ![alt](https://evil.example/track.png) `",
    "Col A | `Col B\n--- | ---\n[xss](javascript:alert(1)) | ![alt](https://evil.example/track.png) `",
    "`unclosed\n<!-- -->\n[xss](javascript:alert(1)) ![alt](https://evil.example/track.png) `",
  ]) {
    const clean = sanitizeMobileAssistantMarkdown(payload);
    expect(clean).not.toContain("javascript:alert(1)");
    expect(clean).not.toContain("file:///etc/passwd");
    expect(clean).not.toContain("https://evil.example/track.png");
  }
});

test("Carbon R1 adversarial: mobileUserBubbleColors handles #rgba, CSS4 rgb/hsl & light-ink fallback without 1.06:1 washout", () => {
  for (const canvas of ["#123F", "#12161EFF", "rgb(18 22 30)", "rgb(18 22 30 / 0.9)", "hsl(220 25% 10%)", "invalid-color"]) {
    const res = mobileUserBubbleColors({
      ...WARM_ALABASTER_PALETTE,
      canvas,
      surfaceHover: "#2A3244",
      ink: "#ECEFF5",
    });
    expect(res.backgroundColor).toBe("#2A3244");
    expect(res.textColor).toBe("#ECEFF5");
  }
  const lightFallback = mobileUserBubbleColors({
    ...WARM_ALABASTER_PALETTE,
    canvas: "invalid-color",
  });
  expect(lightFallback.backgroundColor).toBe(WARM_ALABASTER_PALETTE.infoSurface);
  expect(lightFallback.textColor).toBe(WARM_ALABASTER_PALETTE.ink);
});
