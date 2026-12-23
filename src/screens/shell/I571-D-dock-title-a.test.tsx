import { expect, open, test } from "nsh/test";
import { accentSoft, getPaletteForPreset, resetThemeStateForTests } from "../../theme";
import {
  clearFocusedDockPanelKey,
  DOCK_TAB_MULTI_FONT_PT,
  DOCK_TAB_MULTI_HEIGHT,
  DOCK_TAB_RADIUS,
  DOCK_TAB_SINGLE_FONT_PT,
  DOCK_TAB_SINGLE_HEIGHT,
  effectiveDockTabCount,
  getFocusedDockPanelKey,
  isDockGroupFocused,
  resetDockPanelFocusForTests,
  resolveDockTabVariant,
  resolveDockTabVisual,
  setFocusedDockPanelKey,
  splitDefaultProjectPrefix,
} from "./dock-tab-appearance";

const APP = "../../../__app_harness__.tsx";

test("splitDefaultProjectPrefix dims only system-generated project default titles", () => {
  expect(splitDefaultProjectPrefix("婴幼儿血管瘤 · 新研究")).toEqual({
    full: "婴幼儿血管瘤 · 新研究",
    mutedPrefix: "婴幼儿血管瘤 · ",
    body: "新研究",
  });
  expect(splitDefaultProjectPrefix("Lung Atlas · New Study")).toEqual({
    full: "Lung Atlas · New Study",
    mutedPrefix: "Lung Atlas · ",
    body: "New Study",
  });
  expect(splitDefaultProjectPrefix("A · B · 新研究")).toEqual({
    full: "A · B · 新研究",
    mutedPrefix: "A · B · ",
    body: "新研究",
  });

  for (const untouched of [
    "肺结节 · 消融实验",
    "GEO 数据集核查 · v2",
    "分叉 · 新研究",
    "分叉 · 讨论",
    "Fork · New Study",
    "My Project · Custom Analysis",
    "新研究",
    "New Study",
    " · 新研究",
    "Swarm 看板",
  ]) {
    expect(splitDefaultProjectPrefix(untouched)).toEqual({
      full: untouched,
      mutedPrefix: null,
      body: untouched,
    });
  }
});

test("resolveDockTabVariant counts only non-terminal visible tabs in a group", () => {
  expect(effectiveDockTabCount([])).toBe(0);
  expect(effectiveDockTabCount(["stage"])).toBe(1);
  expect(effectiveDockTabCount(["stage", "terminal"])).toBe(1);
  expect(effectiveDockTabCount(["stage", "terminal:pane-1"])).toBe(1);
  expect(effectiveDockTabCount(["stage", "session:sess-1"])).toBe(2);
  expect(effectiveDockTabCount(["stage", "literature", "session:sess-1"])).toBe(3);

  expect(resolveDockTabVariant([])).toBe("dock-single");
  expect(resolveDockTabVariant(["stage"])).toBe("dock-single");
  expect(resolveDockTabVariant(["stage", "terminal"])).toBe("dock-single");
  expect(resolveDockTabVariant(["stage", "session:sess-1"])).toBe("dock-multi");
});

test("Scheme A visual tokens keep single titles borderless, multi tabs warm and flat, and honor focus/presets", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    resetThemeStateForTests(preset, 14);
    const p = getPaletteForPreset(preset);

    // Single tab: borderless, transparent rest, subtle hover, 28px, 12.5pt
    const singleFocused = resolveDockTabVisual({
      variant: "dock-single",
      selected: true,
      hovered: false,
      groupFocused: true,
      accent: false,
      closable: false,
      hasIcon: false,
    });
    expect(singleFocused.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
    expect(singleFocused.borderRadius).toBe(DOCK_TAB_RADIUS);
    expect(singleFocused.borderWidth).toBe(0);
    expect(singleFocused.borderColor).toBe("transparent");
    expect(singleFocused.backgroundColor).toBe("transparent");
    expect(singleFocused.fontSize).toBe(DOCK_TAB_SINGLE_FONT_PT);
    expect(singleFocused.fontWeight).toBe("600");
    expect(singleFocused.inkColor).toBe(p.ink);
    expect(singleFocused.mutedPrefixColor).toBe(p.inkMuted);
    expect(singleFocused.symmetricLeadingSpacer).toBe(false);

    // Single closable title without icon reserves symmetric leading spacer to keep text centered
    const singleClosableTextOnly = resolveDockTabVisual({
      variant: "dock-single",
      selected: true,
      hovered: true,
      groupFocused: true,
      accent: false,
      closable: true,
      hasIcon: false,
    });
    expect(singleClosableTextOnly.backgroundColor).toBe(p.paperTint);
    expect(singleClosableTextOnly.symmetricLeadingSpacer).toBe(true);
    expect(singleClosableTextOnly.paddingLeft).toBe(singleClosableTextOnly.paddingRight);

    // Single closable function page with icon uses icon slot instead of extra spacer
    const singleClosableIcon = resolveDockTabVisual({
      variant: "dock-single",
      selected: true,
      hovered: false,
      groupFocused: true,
      accent: true,
      closable: true,
      hasIcon: true,
    });
    expect(singleClosableIcon.symmetricLeadingSpacer).toBe(false);
    expect(singleClosableIcon.iconSize).toBe(13);

    // Unfocused single split softens weight one step and lowers contrast
    const singleUnfocused = resolveDockTabVisual({
      variant: "dock-single",
      selected: true,
      hovered: false,
      groupFocused: false,
      accent: false,
      closable: false,
      hasIcon: false,
    });
    expect(singleUnfocused.fontWeight).toBe("500");
    expect(singleUnfocused.inkColor).toBe(p.inkMuted);
    expect(singleUnfocused.mutedPrefixColor).toBe(p.inkSubtle);

    // Multi tab: 26px, 12pt, zero hard border, warm fill for selected, transparent for inactive
    const multiActiveNeutral = resolveDockTabVisual({
      variant: "dock-multi",
      selected: true,
      hovered: false,
      groupFocused: true,
      accent: false,
      closable: true,
      hasIcon: false,
    });
    expect(multiActiveNeutral.height).toBe(DOCK_TAB_MULTI_HEIGHT);
    expect(multiActiveNeutral.fontSize).toBe(DOCK_TAB_MULTI_FONT_PT);
    expect(multiActiveNeutral.borderWidth).toBe(0);
    expect(multiActiveNeutral.backgroundColor).toBe(p.surfaceSubtle);
    expect(multiActiveNeutral.inkColor).toBe(p.ink);
    expect(multiActiveNeutral.fontWeight).toBe("600");

    const multiActiveAccent = resolveDockTabVisual({
      variant: "dock-multi",
      selected: true,
      hovered: false,
      groupFocused: true,
      accent: true,
      closable: true,
      hasIcon: true,
    });
    expect(multiActiveAccent.backgroundColor).toBe(accentSoft(preset));
    expect(multiActiveAccent.inkColor).toBe(p.primary);

    const multiActiveUnfocused = resolveDockTabVisual({
      variant: "dock-multi",
      selected: true,
      hovered: false,
      groupFocused: false,
      accent: true,
      closable: true,
      hasIcon: true,
    });
    expect(multiActiveUnfocused.backgroundColor).toBe(p.paperTint);
    expect(multiActiveUnfocused.inkColor).toBe(p.inkMuted);
    expect(multiActiveUnfocused.fontWeight).toBe("500");

    const multiInactiveRest = resolveDockTabVisual({
      variant: "dock-multi",
      selected: false,
      hovered: false,
      groupFocused: true,
      accent: false,
      closable: true,
      hasIcon: false,
    });
    expect(multiInactiveRest.backgroundColor).toBe("transparent");
    expect(multiInactiveRest.inkColor).toBe(p.inkMuted);
    expect(multiInactiveRest.fontWeight).toBe("400");

    const multiInactiveHover = resolveDockTabVisual({
      variant: "dock-multi",
      selected: false,
      hovered: true,
      groupFocused: true,
      accent: false,
      closable: true,
      hasIcon: false,
    });
    expect(multiInactiveHover.backgroundColor).toBe(p.paperTint);
    expect(multiInactiveHover.inkColor).toBe(p.ink);
  }

  // Scales with global font size preference
  resetThemeStateForTests("warm-alabaster", 16);
  const scaled = resolveDockTabVisual({
    variant: "dock-single",
    selected: true,
    hovered: false,
    groupFocused: true,
    accent: false,
    closable: false,
    hasIcon: false,
  });
  expect(scaled.fontSize).toBeGreaterThan(DOCK_TAB_SINGLE_FONT_PT);
  resetThemeStateForTests();
});

test("split-group focus tracker keeps lone panes focused, groups siblings together, and resets on clear", () => {
  resetDockPanelFocusForTests();
  expect(getFocusedDockPanelKey()).toBeNull();
  expect(isDockGroupFocused(["stage"])).toBe(true);
  expect(isDockGroupFocused(["stage"], false)).toBe(false);
  expect(isDockGroupFocused(["squadron"], true)).toBe(true);

  setFocusedDockPanelKey("squadron");
  expect(isDockGroupFocused(["stage"])).toBe(false);
  expect(isDockGroupFocused(["squadron"])).toBe(true);

  // Focusing any tab inside a multi-tab group keeps the entire group focused
  setFocusedDockPanelKey("session:s1");
  expect(isDockGroupFocused(["stage", "session:s1"])).toBe(true);
  expect(isDockGroupFocused(["squadron"])).toBe(false);

  // Clearing a non-matching panel keeps focus unchanged; clearing matching resets to null
  clearFocusedDockPanelKey("squadron");
  expect(getFocusedDockPanelKey()).toBe("session:s1");
  clearFocusedDockPanelKey("session:s1");
  expect(getFocusedDockPanelKey()).toBeNull();
  expect(isDockGroupFocused(["squadron"])).toBe(true);
});

test("desktop workbench renders 28pt borderless single title, 26pt multi tabs on stack, and preserves split centering", async () => {
  resetDockPanelFocusForTests();
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.waitFor("id:dock-tab-stage");
  await app.wait(60);

  // Single-tab state: 28pt height and strictly centered in center column
  const center = app.layout("id:workbench-center-panel")!;
  const singleStage = app.layout("id:dock-tab-stage")!;
  expect(singleStage.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  expect(Math.abs((singleStage.x + singleStage.width / 2) - (center.x + center.width / 2))).toBeLessThanOrEqual(2);

  // Split with squadron: both panes remain single-tab 28pt titles centered in their cards
  await app.rightClick("id:dock-tab-stage");
  await app.waitFor("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.press("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.waitFor("id:dock-tab-squadron");
  await app.wait(80);
  expect(app.layout("id:dock-tab-stage")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  expect(app.layout("id:dock-tab-squadron")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);

  // Dismiss mock approval banner if visible so the context menu isn't covered
  for (let i = 0; i < 3 && app.shows("id:review-later"); i++) await app.press("id:review-later");

  // Stacking a session tab beside stage transitions that group to 26pt multi-tab pills with divider
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:dock-tab-session:sess-lung-gut-01");
  for (let i = 0; i < 3 && app.shows("id:review-later"); i++) await app.press("id:review-later");
  await app.wait(60);
  expect(app.layout("id:dock-tab-stage")!.height).toBe(DOCK_TAB_MULTI_HEIGHT);
  expect(app.layout("id:dock-tab-session:sess-lung-gut-01")!.height).toBe(DOCK_TAB_MULTI_HEIGHT);
  expect(app.shows("id:dock-tab-session:sess-lung-gut-01-divider")).toBe(true);
  // The separate split pane still holding a single tab remains 28pt
  expect(app.layout("id:dock-tab-squadron")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);

  // Closing the session tab returns stage back to 28pt single title mode
  await app.rightClick("id:dock-tab-session:sess-lung-gut-01");
  await app.waitFor("id:dock-tab-menu-session:sess-lung-gut-01-item-close-panel");
  await app.press("id:dock-tab-menu-session:sess-lung-gut-01-item-close-panel");
  await app.waitUntil(() => !app.shows("id:dock-tab-session:sess-lung-gut-01"));
  await app.wait(60);
  expect(app.layout("id:dock-tab-stage")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);

  // Split-group focus transitions stay layout-stable (zero width/height jump between focused and softened states)
  setFocusedDockPanelKey("squadron");
  await app.wait(40);
  expect(app.layout("id:dock-tab-stage")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  expect(app.layout("id:dock-tab-squadron")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  setFocusedDockPanelKey("stage");
  await app.wait(40);
  expect(app.layout("id:dock-tab-stage")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  expect(app.layout("id:dock-tab-squadron")!.height).toBe(DOCK_TAB_SINGLE_HEIGHT);
  resetDockPanelFocusForTests();
});
