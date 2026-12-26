import { describe, expect, test } from "nsh/test";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import {
  DAILY_GROUP_KEY,
  DEFAULT_SIDEBAR_PROJECT_PREFS,
  groupSessionsByProject,
  hideProjectGroup,
  isDailyCwd,
  isProjectGroupExpanded,
  nextProjectSortMode,
  normalizeProjectCwd,
  parseSidebarProjectPrefs,
  projectDropIndex,
  reorderProjectKeys,
  restoreAllHiddenProjects,
  setProjectAlias,
  toggleCollapsedGroup,
} from "./sidebar-projects";
import {
  buildRegisteredProjectCwdSet,
  canonicalizeFilterCwd,
  isDefaultStandaloneSlidesCwd,
  isStandaloneSlideSession,
  syncStandaloneSlideSessionIds,
} from "./sidebar-session-filter";

const PROJECTS: readonly ProjectSpace[] = [
  {
    id: "proj-lung",
    name: "肺肠轴多组学",
    cwd: "/research/lung-gut-atlas/",
    trusted: true,
    sessionCount: 2,
    goals: [],
  },
  {
    id: "proj-virome",
    name: "宏病毒组分析",
    cwd: "/research/virome-pipeline",
    trusted: true,
    sessionCount: 1,
    goals: [],
  },
  {
    id: "proj-empty",
    name: "Alpha 新课题",
    cwd: "/research/alpha-study",
    trusted: false,
    sessionCount: 0,
    goals: [],
  },
  {
    id: "proj-archived",
    name: "已归档项目",
    cwd: "/research/old-project",
    trusted: false,
    sessionCount: 0,
    goals: [],
    archived: true,
  },
];

const SESSIONS: readonly SessionSummary[] = [
  {
    id: "s-daily",
    title: "日常笔记整理",
    cwd: "/Users/test/.drone-daily",
    botId: "bee",
    updatedAt: 100,
    messageCount: 2,
    running: false,
  },
  {
    id: "s-lung-1",
    title: "scVI 批次校正",
    cwd: "/research/lung-gut-atlas",
    botId: "beetle",
    updatedAt: 500,
    messageCount: 5,
    running: false,
  },
  {
    id: "s-lung-2",
    title: "图2B 标记基因",
    cwd: "/research/lung-gut-atlas/",
    botId: "bee",
    updatedAt: 300,
    messageCount: 3,
    running: false,
  },
  {
    id: "s-lung-running",
    title: "正在运行的聚类",
    cwd: "/research/lung-gut-atlas",
    botId: "beetle",
    updatedAt: 900,
    messageCount: 1,
    running: true,
  },
  {
    id: "s-virome-1",
    title: "CheckV 质量过滤",
    cwd: "/research/virome-pipeline",
    botId: "dragonfly",
    updatedAt: 700,
    messageCount: 4,
    running: false,
  },
  {
    id: "s-unregistered",
    title: "临时目录分析",
    cwd: "/research/beta-lab",
    botId: "ant",
    updatedAt: 400,
    messageCount: 1,
    running: false,
  },
  {
    id: "s-archived",
    title: "已归档会话",
    cwd: "/research/virome-pipeline",
    botId: "bee",
    updatedAt: 800,
    messageCount: 2,
    running: false,
    archived: true,
  },
];

describe("sidebar-projects pure logic", () => {
  test("normalizes cwd and detects daily workspace paths", () => {
    expect(normalizeProjectCwd("/research/lung-gut-atlas///")).toBe("/research/lung-gut-atlas");
    expect(normalizeProjectCwd("/")).toBe("/");
    expect(normalizeProjectCwd("  ")).toBe("");
    expect(isDailyCwd("")).toBe(true);
    expect(isDailyCwd("/Users/test/.drone-daily")).toBe(true);
    expect(isDailyCwd("/tmp/nsh-123")).toBe(true);
    expect(isDailyCwd("/research/lung-gut-atlas")).toBe(false);
  });

  test("groups sessions by normalized cwd, pins Daily Space first, includes empty registered projects and unregistered dirs, excludes running/archived", () => {
    const res = groupSessionsByProject(SESSIONS, PROJECTS, DEFAULT_SIDEBAR_PROJECT_PREFS, {
      locale: "zh-CN",
      dailyLabel: "日常空间",
    });

    expect(res.hiddenCount).toBe(0);
    // Daily space is always first despite lower updatedAt
    expect(res.groups[0]?.key).toBe(DAILY_GROUP_KEY);
    expect(res.groups[0]?.daily).toBe(true);
    expect(res.groups[0]?.label).toBe("日常空间");
    expect(res.groups[0]?.sessions.map((s) => s.id)).toEqual(["s-daily"]);

    // Remaining groups sorted by recent activity: virome (700) -> lung (500) -> beta-lab (400) -> alpha-study (0)
    const projectKeys = res.groups.slice(1).map((g) => g.key);
    expect(projectKeys).toEqual([
      "/research/virome-pipeline",
      "/research/lung-gut-atlas",
      "/research/beta-lab",
      "/research/alpha-study",
    ]);

    // Lung group merges trailing slash cwd and excludes running session
    const lung = res.groups.find((g) => g.key === "/research/lung-gut-atlas")!;
    expect(lung.label).toBe("肺肠轴多组学");
    expect(lung.projectId).toBe("proj-lung");
    expect(lung.sessions.map((s) => s.id)).toEqual(["s-lung-1", "s-lung-2"]);

    // Unregistered dir uses pathTail
    const adhoc = res.groups.find((g) => g.key === "/research/beta-lab")!;
    expect(adhoc.label).toBe("beta-lab");
    expect(adhoc.projectId).toBeUndefined();

    // Archived project & archived sessions are excluded
    expect(res.groups.some((g) => g.key === "/research/old-project")).toBe(false);
    const virome = res.groups.find((g) => g.key === "/research/virome-pipeline")!;
    expect(virome.sessions.map((s) => s.id)).toEqual(["s-virome-1"]);
  });

  test("supports recent, name, and count sorting while keeping Daily Space pinned first", () => {
    expect(nextProjectSortMode("recent")).toBe("name");
    expect(nextProjectSortMode("name")).toBe("count");
    expect(nextProjectSortMode("count")).toBe("manual");
    expect(nextProjectSortMode("manual")).toBe("recent");

    const byName = groupSessionsByProject(
      SESSIONS,
      PROJECTS,
      { ...DEFAULT_SIDEBAR_PROJECT_PREFS, sort: "name" },
      { locale: "en-US" },
    );
    expect(byName.groups[0]?.daily).toBe(true);
    expect(byName.groups[1]?.label).toBe("Alpha 新课题");
    expect(byName.groups[2]?.label).toBe("beta-lab");

    const byCount = groupSessionsByProject(
      SESSIONS,
      PROJECTS,
      { ...DEFAULT_SIDEBAR_PROJECT_PREFS, sort: "count" },
      { locale: "zh-CN" },
    );
    expect(byCount.groups[0]?.daily).toBe(true);
    // lung has 2 sessions -> first non-daily
    expect(byCount.groups[1]?.key).toBe("/research/lung-gut-atlas");
    // virome (1, updatedAt 700) before beta-lab (1, updatedAt 400) before alpha-study (0)
    expect(byCount.groups[2]?.key).toBe("/research/virome-pipeline");
    expect(byCount.groups[3]?.key).toBe("/research/beta-lab");
    expect(byCount.groups[4]?.key).toBe("/research/alpha-study");
  });

  test("hides projects until newer session activity arrives, and restores via restoreAllHiddenProjects", () => {
    const hiddenPrefs = hideProjectGroup(DEFAULT_SIDEBAR_PROJECT_PREFS, "/research/virome-pipeline", 700);
    const hiddenRes = groupSessionsByProject(SESSIONS, PROJECTS, hiddenPrefs);
    expect(hiddenRes.hiddenCount).toBe(1);
    expect(hiddenRes.groups.some((g) => g.key === "/research/virome-pipeline")).toBe(false);

    // Newer session activity (updatedAt: 750 > hiddenAt: 700) auto-restores the project
    const withNewerActivity: SessionSummary[] = [
      ...SESSIONS,
      {
        id: "s-virome-new",
        title: "新病毒注释",
        cwd: "/research/virome-pipeline",
        botId: "dragonfly",
        updatedAt: 750,
        messageCount: 1,
        running: false,
      },
    ];
    const autoRestored = groupSessionsByProject(withNewerActivity, PROJECTS, hiddenPrefs);
    expect(autoRestored.hiddenCount).toBe(0);
    expect(autoRestored.groups.some((g) => g.key === "/research/virome-pipeline")).toBe(true);

    // Restoring all hidden projects brings it back even without new activity
    const restoredPrefs = restoreAllHiddenProjects(hiddenPrefs);
    const restoredRes = groupSessionsByProject(SESSIONS, PROJECTS, restoredPrefs);
    expect(restoredRes.hiddenCount).toBe(0);
    expect(restoredRes.groups.some((g) => g.key === "/research/virome-pipeline")).toBe(true);
  });

  test("search query matches hidden projects and auto-expands collapsed groups", () => {
    let prefs = hideProjectGroup(DEFAULT_SIDEBAR_PROJECT_PREFS, "/research/virome-pipeline", 999);
    prefs = toggleCollapsedGroup(prefs, "/research/lung-gut-atlas");
    prefs = setProjectAlias(prefs, "/research/beta-lab", "自定义别名项目");

    const searched = groupSessionsByProject(SESSIONS, PROJECTS, prefs, { query: "CheckV" });
    expect(searched.groups.map((g) => g.key)).toEqual(["/research/virome-pipeline"]);
    expect(searched.groups[0]?.sessions.map((s) => s.id)).toEqual(["s-virome-1"]);

    // Search auto-expands collapsed groups
    const lungRes = groupSessionsByProject(SESSIONS, PROJECTS, prefs, { query: "scVI" });
    expect(lungRes.groups.length).toBe(1);
    expect(
      isProjectGroupExpanded(lungRes.groups[0]!, prefs, { activeSessionId: null, hasQuery: true }),
    ).toBe(true);

    // Without search, collapsed group stays collapsed unless activeSessionId is inside it
    const normalRes = groupSessionsByProject(SESSIONS, PROJECTS, prefs);
    const lungGroup = normalRes.groups.find((g) => g.key === "/research/lung-gut-atlas")!;
    expect(
      isProjectGroupExpanded(lungGroup, prefs, { activeSessionId: null, hasQuery: false }),
    ).toBe(false);
    expect(
      isProjectGroupExpanded(lungGroup, prefs, { activeSessionId: "s-lung-2", hasQuery: false }),
    ).toBe(true);

    // Alias overrides display label
    const aliased = normalRes.groups.find((g) => g.key === "/research/beta-lab")!;
    expect(aliased.label).toBe("自定义别名项目");
  });

  test("parseSidebarProjectPrefs defensively validates persisted JSON", () => {
    expect(parseSidebarProjectPrefs(null)).toEqual(DEFAULT_SIDEBAR_PROJECT_PREFS);
    expect(parseSidebarProjectPrefs("{invalid-json")).toEqual(DEFAULT_SIDEBAR_PROJECT_PREFS);
    expect(
      parseSidebarProjectPrefs(
        JSON.stringify({
          sort: "count",
          collapsedCwds: ["/a/", "__daily__", 42],
          aliases: { "/a/": "My A", "/b": "   " },
          hidden: { "/c/": 12345, "/d": "bad" },
        }),
      ),
    ).toEqual({
      sort: "count",
      collapsedCwds: ["/a", DAILY_GROUP_KEY],
      aliases: { "/a": "My A" },
      hidden: { "/c": 12345 },
    });
  });

  test("manual drag order: reorder keys, persist through prefs and apply to groups", () => {
    const rows = [
      { key: DAILY_GROUP_KEY, y: 0, height: 28 },
      { key: "/research/lung-gut-atlas", y: 30, height: 120 },
      { key: "/research/virome-pipeline", y: 152, height: 28 },
      { key: "/research/alpha-study", y: 182, height: 28 },
    ];
    // Drag alpha (last) up between Daily and lung: pointer above lung's midpoint.
    expect(projectDropIndex(rows, "/research/alpha-study", 50)).toBe(1);
    const keys = rows.map((r) => r.key);
    const next = reorderProjectKeys(keys, "/research/alpha-study", 1);
    expect(next).toEqual([DAILY_GROUP_KEY, "/research/alpha-study", "/research/lung-gut-atlas", "/research/virome-pipeline"]);
    // Drag to the very bottom.
    expect(reorderProjectKeys(keys, DAILY_GROUP_KEY, projectDropIndex(rows, DAILY_GROUP_KEY, 400))).toEqual([
      "/research/lung-gut-atlas", "/research/virome-pipeline", "/research/alpha-study", DAILY_GROUP_KEY,
    ]);

    const prefs = parseSidebarProjectPrefs(JSON.stringify({ sort: "manual", manualOrder: next }));
    expect(prefs.sort).toBe("manual");
    expect(prefs.manualOrder).toEqual(next);
    const res = groupSessionsByProject(SESSIONS, PROJECTS, prefs, { locale: "en-US" });
    expect(res.groups.map((g) => g.key).slice(0, 3)).toEqual([DAILY_GROUP_KEY, "/research/alpha-study", "/research/lung-gut-atlas"]);
  });

  test("excludes standalone Slide Studio sessions while preserving project-bound slide sessions and research projects", () => {
    expect(isDefaultStandaloneSlidesCwd("/Users/alice/Documents/Drone/Slides")).toBe(true);
    expect(isDefaultStandaloneSlidesCwd("/Users/alice/Documents/Drone/Slides/my-deck")).toBe(true);
    expect(isDefaultStandaloneSlidesCwd("C:\\Users\\alice\\Documents\\Drone\\Slides\\talk-1")).toBe(true);
    expect(isDefaultStandaloneSlidesCwd("/research/lung-gut-atlas")).toBe(false);

    const mixedSessions: readonly SessionSummary[] = [
      ...SESSIONS,
      {
        id: "s-slide-default",
        title: "独立答辩演示",
        cwd: "/Users/alice/Documents/Drone/Slides/thesis-defense",
        botId: "bee",
        updatedAt: 950,
        messageCount: 3,
        running: false,
      },
      {
        id: "s-slide-custom",
        title: "自定义目录独立演示",
        cwd: "/Users/alice/Desktop/custom-deck",
        botId: "bee",
        updatedAt: 960,
        messageCount: 2,
        running: false,
      },
      {
        id: "s-slide-project-bound",
        title: "肺肠轴中期汇报 PPT",
        cwd: "/research/lung-gut-atlas",
        botId: "beetle",
        updatedAt: 970,
        messageCount: 4,
        running: false,
      },
    ];

    try {
      syncStandaloneSlideSessionIds(["s-slide-custom"]);
      const res = groupSessionsByProject(mixedSessions, PROJECTS, DEFAULT_SIDEBAR_PROJECT_PREFS);
      const allSessionIds = res.groups.flatMap((g) => g.sessions.map((s) => s.id));
      const allGroupKeys = res.groups.map((g) => g.key);

      // Both standalone slide sessions (default Slides root & custom dir matched by deck sessionId) are excluded
      expect(allSessionIds).not.toContain("s-slide-default");
      expect(allSessionIds).not.toContain("s-slide-custom");
      expect(allGroupKeys).not.toContain("/Users/alice/Documents/Drone/Slides/thesis-defense");
      expect(allGroupKeys).not.toContain("/Users/alice/Desktop/custom-deck");

      // Project-bound slide session remains inside its registered research project group
      const lungGroup = res.groups.find((g) => g.key === "/research/lung-gut-atlas")!;
      expect(lungGroup.sessions.map((s) => s.id)).toContain("s-slide-project-bound");
      expect(lungGroup.sessions.map((s) => s.id)).toContain("s-lung-1");

      // Explicitly registered ProjectSpace under Documents/Drone/Slides is NOT filtered out by rule 2
      const registeredSlidesProj: ProjectSpace = {
        id: "proj-slides-reg",
        name: "Registered Slides Project",
        cwd: "/Users/alice/Documents/Drone/Slides/thesis-defense",
        trusted: true,
        sessionCount: 1,
        goals: [],
      };
      const withReg = groupSessionsByProject(
        mixedSessions,
        [...PROJECTS, registeredSlidesProj],
        DEFAULT_SIDEBAR_PROJECT_PREFS,
      );
      expect(withReg.groups.some((g) => g.key === "/Users/alice/Documents/Drone/Slides/thesis-defense")).toBe(true);
    } finally {
      syncStandaloneSlideSessionIds([]);
    }
  });

  test("normalizes Windows backslashes, mixed slashes, and drive/path case in standalone slide filter", () => {
    expect(canonicalizeFilterCwd("C:\\Users\\Alice\\Documents\\Drone\\Slides\\Talk-1\\")).toBe(
      "c:/users/alice/documents/drone/slides/talk-1",
    );
    expect(canonicalizeFilterCwd("c:/Users/Alice\\Documents/Drone\\Slides/Talk-1/")).toBe(
      "c:/users/alice/documents/drone/slides/talk-1",
    );

    const winRegisteredProj: ProjectSpace = {
      id: "proj-win-slides",
      name: "Win Slides Project",
      cwd: "C:\\Users\\Alice\\Documents\\Drone\\Slides\\RegisteredDeck\\",
      trusted: true,
      sessionCount: 1,
      goals: [],
    };
    const regSet = buildRegisteredProjectCwdSet([winRegisteredProj]);

    // Session with mixed slashes and different case matches registered Windows ProjectSpace -> NOT excluded
    expect(
      isStandaloneSlideSession(
        { id: "s-win-reg", cwd: "c:/users/alice\\Documents/Drone/Slides/registereddeck/" },
        regSet,
      ),
    ).toBe(false);
    // Also works when caller passes raw un-normalized registered CWD strings (as in sidebar-projects.ts)
    expect(
      isStandaloneSlideSession(
        { id: "s-win-reg-raw", cwd: "c:/users/alice/documents/drone/slides/registereddeck" },
        new Set(["C:\\Users\\Alice\\Documents\\Drone\\Slides\\RegisteredDeck"]),
      ),
    ).toBe(false);

    // Unregistered Windows standalone slide path with mixed slashes -> excluded
    expect(
      isStandaloneSlideSession(
        { id: "s-win-standalone", cwd: "C:\\Users\\Alice/Documents\\Drone/Slides\\OtherTalk" },
        regSet,
      ),
    ).toBe(true);
  });
});
