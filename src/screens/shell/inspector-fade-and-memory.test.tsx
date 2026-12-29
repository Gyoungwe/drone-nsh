import { expect, open, test } from "nsh/test";
import { resolveScrollFadeGradient, SCROLL_FADE_HEIGHT } from "../../primitives";
import { getPaletteForPreset, resetThemeStateForTests, setDroneThemePreset } from "../../theme";

const HARNESS = "../../../tests/harnesses/screens/shell/__i700_inspector_fade_memory_harness__.tsx";

test("#700 W2a: accounts.list() omits cwd so other-project grant shows 仅限其他项目 instead of 免密钥, with bottom fades and embedded TurnMemory", async () => {
  const app = await open(HARNESS, {
    width: 720,
    height: 760,
    platform: "macos",
    host: { params: { preset: "warm-alabaster" } },
  });

  await app.waitFor("id:inspector-loaded-science-packs");
  await app.waitFor("id:inspector-science-pack-builtin:literature");

  // Regression #1: accounts.list() must be invoked without `{ cwd }` so other-project grants are preserved
  expect(app.texts("id:accounts-list-calls").join("")).toBe("all");
  const packTexts = app.texts("id:inspector-loaded-science-packs").join(" ");
  expect(packTexts).toContain("文献检索与引文核验");
  expect(packTexts).toContain("仅限其他项目");
  expect(packTexts).not.toContain("免密钥");

  // Regression #2: Context section has no outer CardFrame box border or opaque fill
  const ctxStyle = app.viewStyle("id:inspector-context-panel") as Record<string, unknown> | null;
  expect(ctxStyle?.borderWidth ?? 0).toBe(0);
  expect(ctxStyle?.backgroundColor).not.toBe(getPaletteForPreset("warm-alabaster").surface);

  // Regression #3: Overview files scroll caps at 220px, renders 20px bottom fade mask with scrollbar clearance, and main viewport renders 28px bottom fade (top fade hidden at offset 0)
  const filesFrameLayout = app.layout("id:inspector-files-overview-scroll-frame")!;
  const filesFadeLayout = app.layout("id:inspector-files-overview-scroll-fade-bottom")!;
  expect(filesFrameLayout.height).toBeLessThanOrEqual(220);
  expect(filesFadeLayout.height).toBe(SCROLL_FADE_HEIGHT.listBottom);
  expect(filesFrameLayout.width - filesFadeLayout.width).toBeGreaterThanOrEqual(6);
  expect(app.viewStyle("id:inspector-files-overview-scroll-fade-bottom")?.opacity).toBe(1);

  const mainFadeBottomLayout = app.layout("id:inspector-main-scroll-fade-bottom")!;
  expect(mainFadeBottomLayout.height).toBe(SCROLL_FADE_HEIGHT.viewportBottom);
  expect(app.viewStyle("id:inspector-main-scroll-fade-bottom")?.opacity).toBe(1);
  expect(app.viewStyle("id:inspector-main-scroll-fade-top")?.opacity).toBe(0);

  // Regression #4: TurnMemory is unified inside right inspector (not white canvas box), single-line rows + scope MetaTag, zero redundant "记忆" sub-label
  await app.waitFor("id:turn-memory");
  const memStyle = app.viewStyle("id:turn-memory") as Record<string, unknown> | null;
  expect(memStyle?.backgroundColor).not.toBe(getPaletteForPreset("warm-alabaster").canvas);
  const memFrameLayout = app.layout("id:turn-memory-scroll-frame")!;
  expect(memFrameLayout.height).toBeLessThanOrEqual(180);
  expect(app.viewStyle("id:turn-memory-scroll-fade-bottom")?.opacity).toBe(1);
  expect(app.texts("id:turn-source-scope-memory-0").join("")).toBe("全局");
  expect(app.texts("id:turn-source-scope-memory-1").join("")).toBe("项目");
  expect(app.texts("id:turn-source-row-memory-0")).not.toContain("记忆");

  // Clicking a turn memory row opens original detail and back button restores the list
  await app.press("id:turn-source-row-memory-0");
  await app.waitFor("id:source-original");
  expect(app.texts("id:source-original").join("")).toContain("所有未测定的统计量必须显式保留占位符");
  await app.press("id:turn-memory-back-btn");
  await app.waitFor("id:turn-source-row-memory-0");

  // Regression #5: Files tab keeps full-height tree without Overview's 220px cap
  await app.press("id:inspector-tab-files");
  await app.waitFor("id:inspector-files-tab");
  expect(app.shows("id:inspector-files-overview-scroll")).toBe(false);
  expect(app.shows("id:inspector-tree-file-step_12_analysis.py")).toBe(true);
});

test("#700 W2a: Soft Light Glass preset adapts fade mask gradient to translucent glass chrome", async () => {
  try {
    setDroneThemePreset("light-glass", { persist: false });
    expect(resolveScrollFadeGradient("bottom", "chrome")).toBe(
      "linear-gradient(180deg, rgba(244, 243, 238, 0) 0%, rgba(244, 243, 238, 0.92) 100%)",
    );
  } finally {
    resetThemeStateForTests();
  }

  const app = await open(HARNESS, {
    width: 720,
    height: 760,
    platform: "macos",
    host: { params: { preset: "light-glass" } },
  });

  await app.waitFor("id:inspector-files-overview-scroll-fade-bottom");
  expect(app.layout("id:inspector-files-overview-scroll-fade-bottom")!.height).toBe(SCROLL_FADE_HEIGHT.listBottom);
  expect(app.viewStyle("id:inspector-files-overview-scroll-fade-bottom")?.opacity).toBe(1);
});
