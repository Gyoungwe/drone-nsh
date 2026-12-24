import { expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import { projectActionLabel, setGroupsCollapsed } from "./ProjectActionsMenu";
import { DEFAULT_SIDEBAR_PROJECT_PREFS, parseSidebarProjectPrefs } from "./sidebar-projects";

const launch = () => open("../../../tests/harnesses/screens/shell/__test_harness.tsx", {
  width: 1280, height: 820, platform: "macos",
  host: { params: { viewportMode: "desktop", richSidebarProjects: true } },
});
const trigger = "id:sidebar-project-sort";
const newProjectBtn = "id:sidebar-new-project";
const menu = "id:sidebar-project-actions";
const action = (key: string) => "id:sidebar-project-action-" + key;

test("only visible keys change, including after preferences round-trip", () => {
  const prefs = {
    ...DEFAULT_SIDEBAR_PROJECT_PREFS,
    hidden: { "/hidden": 1 },
    collapsedCwds: ["/hidden", "/other", "/a"],
    manualOrder: ["/b", "/a"],
  };
  const collapsed = setGroupsCollapsed(prefs, ["/a", "/b"], true);
  expect(parseSidebarProjectPrefs(JSON.stringify(collapsed))).toEqual({
    ...prefs,
    collapsedCwds: ["/hidden", "/other", "/a", "/b"],
  });
  expect(setGroupsCollapsed(collapsed, ["/a", "/b"], false)).toEqual({
    ...prefs,
    collapsedCwds: ["/hidden", "/other"],
  });
});

test("project labels follow language", () => {
  setLanguage("en");
  try {
    expect(projectActionLabel("new")).toBe("New project");
    expect(projectActionLabel("recent")).toBe("Recent activity");
    expect(projectActionLabel("name")).toBe("Name");
    expect(projectActionLabel("count")).toBe("Session count");
    expect(projectActionLabel("manual")).toBe("Manual");
    expect(projectActionLabel("expand")).toBe("Expand all projects");
    expect(projectActionLabel("collapse")).toBe("Collapse all projects");
  } finally {
    setLanguage("zh");
  }
  expect(projectActionLabel("recent")).toBe("最近活跃");
  expect(projectActionLabel("name")).toBe("按名称");
  expect(projectActionLabel("count")).toBe("按会话数");
  expect(projectActionLabel("manual")).toBe("手动排序");
  expect(projectActionLabel("expand")).toBe("展开全部项目");
  expect(projectActionLabel("collapse")).toBe("折叠全部项目");
});

test("replaces text ellipsis with sliders icon, preserves + button, and anchors 216px menu top-right", async () => {
  const app = await launch();
  expect(app.shows(trigger)).toBe(true);
  expect(app.shows(newProjectBtn)).toBe(true);
  expect(app.shows("id:ui-icon-sliders")).toBe(true);
  expect(app.texts()).not.toContain("···");
  expect(app.accessibility(trigger)?.label).toContain("最近活跃");

  await app.press(trigger);
  expect(app.shows(menu)).toBe(true);
  expect(app.texts()).toContain("排序方式");
  expect(app.texts()).toContain("支持拖拽调整");

  const triggerBox = app.layout(trigger)!;
  const menuBox = app.layout(menu)!;
  // Inner menu content sits inside 5px popup padding + 1px hairline border on both sides (~204px inner / ~216px outer).
  expect(menuBox.width).toBeGreaterThanOrEqual(198);
  expect(menuBox.width).toBeLessThanOrEqual(216);
  // Top-right anchoring (align="end"): menu's right edge aligns with trigger's right edge (within popup padding + border + viewport-edge clamp).
  expect(Math.abs((menuBox.x + menuBox.width) - (triggerBox.x + triggerBox.width))).toBeLessThanOrEqual(16);
  // Menu opens below the trigger in normal viewport.
  expect(menuBox.y).toBeGreaterThanOrEqual(triggerBox.y + triggerBox.height);

  await app.keyboard.press("escape");
  await app.press(newProjectBtn);
  expect(app.texts()).toContain("route:projects");
});

test("direct sort selection, check mark, a11y label and creation", async () => {
  const app = await launch();
  await app.press(trigger);
  expect(app.shows(menu)).toBe(true);
  expect(app.shows("id:sidebar-project-check-recent")).toBe(true);
  for (const mode of ["manual", "name", "recent", "count"] as const) {
    await app.press(action(mode));
    expect(app.accessibility(trigger)?.label).toContain(projectActionLabel(mode));
    await app.press(trigger);
    expect(app.shows("id:sidebar-project-check-" + mode)).toBe(true);
    expect(app.accessibility(action(mode))?.selected).toBe(true);
  }
  await app.press(action("new"));
  expect(app.texts()).toContain("route:projects");
});

test("keyboard wraps, supports home/end, activates and restores trigger focus on dismiss", async () => {
  const app = await launch();
  await app.press(trigger);
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(false);

  await app.press(trigger);
  await app.keyboard.press("end");
  await app.keyboard.press("up");
  await app.keyboard.press("enter");
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(true);

  await app.press(trigger);
  await app.keyboard.press("down");
  await app.keyboard.press("down");
  await app.keyboard.press("enter");
  await app.press(trigger);
  expect(app.shows("id:sidebar-project-check-name")).toBe(true);

  await app.keyboard.press("escape");
  expect(app.accessibility(trigger)?.expanded).toBe(false);
  await app.keyboard.press("enter");
  expect(app.shows(menu)).toBe(true);

  await app.press("id:sidebar-nav-home");
  expect(app.accessibility(trigger)?.expanded).toBe(false);
});

test("bulk collapse and expand reach visible groups", async () => {
  const app = await launch();
  for (const key of ["collapse", "expand"]) {
    await app.press(trigger);
    await app.press(action(key));
    expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(key === "expand");
    expect(app.shows("id:sidebar-session-sess-virome-1")).toBe(key === "expand");
  }
});

test("search permits explicit collapse and preserves unmatched preferences", async () => {
  const app = await launch();
  await app.type("id:sidebar-session-search", "宏病毒");
  expect(app.shows("id:sidebar-session-sess-virome-1")).toBe(true);
  await app.press(trigger);
  await app.press(action("collapse"));
  expect(app.shows("id:sidebar-session-sess-virome-1")).toBe(false);
  await app.clear("id:sidebar-session-search");
  expect(app.shows("id:sidebar-session-sess-virome-1")).toBe(false);
  expect(app.shows("id:sidebar-session-sess-lung-1")).toBe(true);
});
