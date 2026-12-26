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
    await app.waitFor("id:workbench-medium-rail");
    await app.waitFor("id:sidebar-icon-rail");

    // 52px permanent icon rail with direct route access (including slides, resources, settings)
    const rail = app.layout("id:workbench-medium-rail");
    expect(rail).toBeDefined();
    expect(Math.round(rail!.width)).toBe(52);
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

    // Top filmstrip sits above the split band, and chat sits on the right side of the split band
    expect(rail.y + rail.height).toBeLessThanOrEqual(split.y + 4);
    expect(chat.x).toBeGreaterThan(300);
    expect(chat.x + chat.width).toBeLessThanOrEqual(802);
  });

  test("SquadronScheduleScreen forwards stageWidth to ResearchPlanPanel for narrow-mode tree collapse", async () => {
    const app = await open(D2_HARNESS, {
      width: 680,
      height: 820,
      platform: "macos",
      host: { params: { mode: "squadron-plan", stageWidth: 680 } },
    });

    await app.waitFor("id:squadron-research-plan-panel");
    await app.waitFor("id:swarm-directory-dropdown");
    const dropdown = app.layout("id:swarm-directory-dropdown")!;
    // In narrow mode (< 780), directory tree collapses to a full-width top dropdown instead of a 236px left sidebar
    expect(dropdown.width).toBeGreaterThan(500);
    expect(app.shows("id:swarm-directory-tree-collapsed")).toBe(false);
  });
});
