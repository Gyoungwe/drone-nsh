import { describe, expect, open, test } from "nsh/test";
import { resolveSlideStudioLayout } from "../slides/SlideStudioScreen";

const APP_HARNESS = "../../../__app_harness__.tsx";
const D2_HARNESS = "../../../tests/harnesses/screens/shell/__i640_d2_harness__.tsx";
const SLIDES_HARNESS = "../../../tests/harnesses/screens/slides/__slide_studio_harness__.tsx";

describe("Item #640 Wave D2 responsive shells, layout fixes, and 6-state contracts", () => {
  test("WorkbenchMediumShell at 768x1024 renders 52px SidebarIconRail without MobileTabBar or StatusBar", async () => {
    const app = await open(APP_HARNESS, {
      width: 768,
      height: 1024,
      platform: "macos",
    });

    await app.waitFor("id:workbench-medium-shell");
    await app.waitFor("id:workbench-medium-titlebar");
    await app.waitFor("id:workbench-medium-rail");
    await app.waitFor("id:sidebar-icon-rail");

    // Full-width macOS traffic-light drag strip keeps lights clear of the 52px rail & stage corner
    const titlebar = app.layout("id:workbench-medium-titlebar")!;
    const rail = app.layout("id:workbench-medium-rail")!;
    const stageCard = app.layout("id:workbench-medium-stage-card")!;
    expect(titlebar.width).toBeGreaterThanOrEqual(760);
    expect(titlebar.height).toBeGreaterThanOrEqual(28);
    expect(rail.y).toBeGreaterThanOrEqual(titlebar.y + titlebar.height);
    expect(Math.abs(stageCard.y - rail.y)).toBeLessThanOrEqual(1);
    expect(app.shows("id:sidebar-rail-titlebar")).toBe(false);

    // 52px permanent icon rail with direct route access (including slides, resources, settings)
    expect(Math.round(rail.width)).toBe(52);
    expect(app.shows("id:sidebar-nav-slides")).toBe(true);
    expect(app.shows("id:sidebar-nav-resources")).toBe(true);
    expect(app.shows("id:sidebar-system-settings")).toBe(true);

    // Must NOT degrade to mobile bottom tab bar or show desktop status bar
    expect(app.shows("id:mobile-tab-bar")).toBe(false);
    expect(app.shows("id:workbench-status-bar")).toBe(false);

    // Sessions sheet slides out on demand without squeezing the stage
    await app.press("id:topbar-toggle-sidebar");
    await app.waitFor("id:medium-sessions-sheet");
  });

  test("HomeLaunchCards stacks vertically in compact mode with zero horizontal overflow at 390pt", async () => {
    const app = await open(D2_HARNESS, {
      width: 390,
      height: 844,
      platform: "macos",
      host: { params: { mode: "home-cards", compact: true } },
    });

    await app.waitFor("id:home-launch-cards");
    await app.waitFor("id:home-resume-sess-1");
    await app.waitFor("id:home-card-knowledge");
    await app.waitFor("id:home-card-literature");

    const c1 = app.layout("id:home-resume-sess-1")!;
    const c2 = app.layout("id:home-card-knowledge")!;
    const c3 = app.layout("id:home-card-literature")!;

    expect(c2.y).toBeGreaterThan(c1.y + c1.height - 2);
    expect(c3.y).toBeGreaterThan(c2.y + c2.height - 2);
    expect(c1.x + c1.width).toBeLessThanOrEqual(390);
    expect(c2.x + c2.width).toBeLessThanOrEqual(390);
    expect(c3.x + c3.width).toBeLessThanOrEqual(390);
  });

  test("SlideStudioScreen at stageWidth=800 enters expanded top-filmstrip + side-by-side canvas|chat layout", async () => {
    expect(resolveSlideStudioLayout(1280)).toBe("large");
    expect(resolveSlideStudioLayout(1080)).toBe("large");
    expect(resolveSlideStudioLayout(800)).toBe("expanded");
    expect(resolveSlideStudioLayout(720)).toBe("expanded");
    expect(resolveSlideStudioLayout(719)).toBe("compact");

    const app = await open(SLIDES_HARNESS, {
      width: 800,
      height: 760,
      platform: "macos",
      host: { params: { mode: "stage", language: "zh", stageWidth: 800 } },
    });

    await app.waitFor("id:slide-deck-open-deck-proj");
    await app.press("id:slide-deck-open-deck-proj");
    await app.waitFor("id:slide-studio-workbench");
    await app.waitFor("id:slide-studio-expanded-split");
    await app.waitFor("id:slide-thumbnail-rail");
    await app.waitFor("id:slide-studio-chat-pane");

    const rail = app.layout("id:slide-thumbnail-rail")!;
    const split = app.layout("id:slide-studio-expanded-split")!;
    const chat = app.layout("id:slide-studio-chat-pane")!;

    // Compact horizontal filmstrip must preserve explicit height (>= 88px) and render all slide thumbnails
    expect(rail.height).toBeGreaterThanOrEqual(88);
    await app.waitFor("id:slide-thumb-1");
    await app.waitFor("id:slide-thumb-2");
    expect(app.layout("id:slide-thumb-1")!.height).toBeGreaterThan(50);
    expect(app.layout("id:slide-thumb-2")!.height).toBeGreaterThan(50);

    // Top filmstrip sits above the split band, and chat sits on the right side of the split band
    expect(rail.y + rail.height).toBeLessThanOrEqual(split.y + 4);
    expect(chat.x).toBeGreaterThan(300);
    expect(chat.x + chat.width).toBeLessThanOrEqual(802);
  });

  test("SquadronScheduleScreen forwards stageWidth to ResearchPlanPanel for narrow-mode tree collapse (<840)", async () => {
    const app = await open(D2_HARNESS, {
      width: 816,
      height: 820,
      platform: "macos",
      host: { params: { mode: "squadron-plan", stageWidth: 816 } },
    });

    await app.waitFor("id:squadron-research-plan-panel");
    await app.waitFor("id:swarm-directory-dropdown");
    const dropdown = app.layout("id:swarm-directory-dropdown")!;
    // In narrow mode (< WINDOW_BREAKPOINTS.expandedMin = 840, e.g. 1080x760 laptop stageWidth ~816),
    // directory tree collapses to a full-width top dropdown instead of a 236px left sidebar
    expect(dropdown.width).toBeGreaterThan(500);
    expect(app.shows("id:swarm-directory-tree-collapsed")).toBe(false);
  });

  test("P1-1: Desktop compact (<600pt) mounts WorkbenchCompactShell with home/squadron/slides/resources/settings and CommandPalette reachable", async () => {
    const app = await open(APP_HARNESS, {
      width: 390,
      height: 844,
      platform: "macos",
    });

    await app.waitFor("id:workbench-compact-shell");
    expect(app.shows("id:drone-mobile-shell")).toBe(false);
    await app.waitFor("id:screen-home");

    // Open compact drawer -> all primary routes + settings + command palette must be reachable
    const visitRoute = async (navId: string, screenId: string) => {
      await app.press("id:topbar-toggle-sidebar");
      await app.waitFor("id:mobile-sessions-sheet");
      await app.waitFor(`id:${navId}`);
      await app.press(`id:${navId}`);
      await app.waitUntil(() => !app.shows("id:mobile-sessions-sheet"));
      await app.waitFor(`id:${screenId}`);
    };

    await visitRoute("sidebar-nav-squadron", "screen-squadron");
    await visitRoute("sidebar-nav-slides", "screen-slides");
    await visitRoute("sidebar-nav-resources", "screen-resources");
    await visitRoute("sidebar-nav-settings", "screen-settings");
    await visitRoute("sidebar-nav-home", "screen-home");

    // CommandPalette remains mounted and openable in <600pt compact shell
    await app.press("id:topbar-toggle-sidebar");
    await app.waitFor("id:mobile-sessions-sheet");
    await app.press("id:sidebar-cmdk");
    await app.waitFor("id:global-command-palette");
  });

  test("P2-1: WorkbenchMediumShell enforces dual-drawer mutual exclusion, resets across 600<->840 breakpoint, and hides Inspector toggle on home", async () => {
    const app = await open(D2_HARNESS, {
      width: 768,
      height: 1024,
      platform: "macos",
      host: { params: { mode: "medium-shell" } },
    });

    await app.waitFor("id:workbench-medium-shell");
    // 1. On home route, Inspector toggle button must be hidden
    expect(app.shows("id:topbar-toggle-inspector")).toBe(false);

    // Switch to active conversation with messages -> Inspector toggle appears
    await app.host.send("set_route", "conversation");
    await app.waitFor("id:topbar-toggle-inspector");

    // 2. Dual-drawer mutual exclusion: opening inspector closes sessions sheet, and vice versa
    await app.press("id:topbar-toggle-sidebar");
    await app.waitFor("id:medium-sessions-sheet");
    expect(app.shows("id:medium-inspector-sheet")).toBe(false);

    await app.host.send("trigger_command", "inspector");
    await app.waitFor("id:medium-inspector-sheet");
    await app.waitUntil(() => !app.shows("id:medium-sessions-sheet"));

    await app.host.send("trigger_command", "sidebar");
    await app.waitFor("id:medium-sessions-sheet");
    await app.waitUntil(() => !app.shows("id:medium-inspector-sheet"));

    // 3. Crossing 600<->840 breakpoint into desktop and back to medium clears stale drawer state
    await app.host.send("set_viewport_mode", "desktop");
    await app.waitFor("id:workbench-split-group");
    await app.host.send("set_viewport_mode", "medium");
    await app.waitFor("id:workbench-medium-shell");
    expect(app.shows("id:medium-sessions-sheet")).toBe(false);
    expect(app.shows("id:medium-inspector-sheet")).toBe(false);
  });
});
