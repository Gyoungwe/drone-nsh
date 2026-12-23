import { expect, open, test } from "nsh/test";
import {
  createResearchPlanRpcApi,
  normalizeResearchPlanSnapshot,
  type DroneClient,
  type ResearchPlanSnapshot,
} from "../../client";
import {
  buildLocalProjectGroups,
  getScopedResearchPlan,
  listResearchPlansGrouped,
  normalizeResearchPlanSummary,
  type ResearchPlanProjectGroup,
} from "../../client/research-plan-grouped";
import {
  createSwarmDirectoryController,
} from "./use-swarm-directory";
import {
  enrichGroupsWithSnapshots,
  formatRelativeTime,
  formatRunProgress,
  matchesProjectDir,
  normalizeScopePath,
  pickPreferredPlanForScope,
  projectDisplayLabel,
  projectGroupKey,
  sortPlansByPriorityAndTime,
  sortProjectGroups,
  UNASSIGNED_GROUP_KEY,
} from "./swarm-project-scope";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__research_plan_harness__.tsx";

function makePlan(overrides: Partial<ResearchPlanSnapshot> & Pick<ResearchPlanSnapshot, "planId">): ResearchPlanSnapshot {
  return {
    title: overrides.planId,
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 0,
    rootBudgetLimit: 100,
    tickets: [],
    createdAt: "2026-12-20T10:00:00Z",
    updatedAt: "2026-12-20T10:00:00Z",
    ...overrides,
  };
}

test("I582-F3 (1): matchesProjectDir is strictly fail-closed and normalizes aliases safely", () => {
  // Empty/blank on either side MUST return false (no fail-open leakage)
  expect(matchesProjectDir(undefined, "/lab/pbmc")).toBe(false);
  expect(matchesProjectDir("", "/lab/pbmc")).toBe(false);
  expect(matchesProjectDir("   ", "/lab/pbmc")).toBe(false);
  expect(matchesProjectDir("/lab/pbmc", undefined)).toBe(false);
  expect(matchesProjectDir("/lab/pbmc", "")).toBe(false);
  expect(matchesProjectDir("/lab/pbmc", "   ")).toBe(false);
  expect(matchesProjectDir("", "")).toBe(false);

  // Strict cross-project rejection
  expect(matchesProjectDir("/lab/pbmc", "/lab/beta")).toBe(false);
  expect(matchesProjectDir("/lab/pbmc", "/lab/pbmc-2")).toBe(false);

  // Trailing slash, redundant segments, macOS /private aliases, Windows paths
  expect(matchesProjectDir("/lab/pbmc/", "/lab/pbmc")).toBe(true);
  expect(matchesProjectDir("/lab/a/../pbmc/.", "/lab/pbmc")).toBe(true);
  expect(matchesProjectDir("/private/var/folders/x/proj", "/var/folders/x/proj/")).toBe(true);
  expect(matchesProjectDir("/private/tmp/demo", "/tmp/demo")).toBe(true);
  expect(matchesProjectDir("C:\\Lab\\PBMC\\", "c:/lab/pbmc")).toBe(true);
  expect(normalizeScopePath("  /private/var/tmp/  ")).toBe("/var/tmp");
  expect(normalizeScopePath("")).toBe("");

  // Strict fail-closed on untrusted, relative, display (~), root-escaping, control-char, or incomplete paths
  expect(normalizeScopePath("~")).toBe("");
  expect(normalizeScopePath("~/lab/pbmc")).toBe("");
  expect(matchesProjectDir("~", "~")).toBe(false);
  expect(normalizeScopePath("/../etc")).toBe("");
  expect(normalizeScopePath("/lab/../../etc")).toBe("");
  expect(normalizeScopePath("C:")).toBe("");
  expect(normalizeScopePath("C:relative")).toBe("");
  expect(normalizeScopePath("\\work")).toBe("");
  expect(normalizeScopePath("\\\\server")).toBe("");
  expect(normalizeScopePath("relative/proj")).toBe("");
  expect(normalizeScopePath("/lab/bad\x00dir")).toBe("");
  expect(matchesProjectDir("\\\\Server\\Share\\Lab\\", "\\\\server\\share\\lab")).toBe(true);
  expect(normalizeScopePath("//Lab/PBMC")).toBe("/Lab/PBMC");
  expect(matchesProjectDir("/Lab/PBMC", "/lab/pbmc")).toBe(false);
});

test("I582-F3 (2): metadata enrichment parses projectName & sessionId, sorts active first and unassigned last", () => {
  const normalized = normalizeResearchPlanSnapshot({
    planId: "plan-meta-1",
    title: "Meta Plan",
    project_dir: "/lab/alpha",
    project_name: "Alpha Study",
    root_session_id: "sess-alpha-7",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 10,
    rootBudgetLimit: 100,
    tickets: [],
    createdAt: "2026-12-20T10:00:00Z",
    updatedAt: "2026-12-20T12:00:00Z",
  });
  expect(normalized?.projectDir).toBe("/lab/alpha");
  expect(normalized?.projectName).toBe("Alpha Study");
  expect(normalized?.sessionId).toBe("sess-alpha-7");

  const sum = normalizeResearchPlanSummary({
    plan_id: "s-1",
    title: "Run 1",
    project_dir: "/lab/alpha",
    project_name: "Alpha Study",
    session_id: "sess-1",
    status: "blocked",
    ticket_count: 5,
    done_ticket_count: 2,
    member_count: 3,
    created_at: "2026-12-20T09:00:00Z",
    updated_at: "2026-12-20T11:00:00Z",
  });
  expect(sum?.projectName).toBe("Alpha Study");
  expect(sum?.sessionId).toBe("sess-1");
  expect(sum?.status).toBe("blocked");
  expect(formatRunProgress(sum!, true)).toBe("2/5");

  // Run priority: blocked -> active -> failed -> completed, then updatedAt DESC
  const ordered = sortPlansByPriorityAndTime([
    { planId: "done-new", status: "completed", updatedAt: "2026-12-23T12:00:00Z" },
    { planId: "active-old", status: "active", updatedAt: "2026-12-22T08:00:00Z" },
    { planId: "active-new", status: "active", updatedAt: "2026-12-23T10:00:00Z" },
    { planId: "failed-1", status: "failed", updatedAt: "2026-12-23T11:00:00Z" },
    { planId: "blocked-1", status: "blocked", updatedAt: "2026-12-20T01:00:00Z" },
  ]);
  expect(ordered.map((x) => x.planId)).toEqual([
    "blocked-1",
    "active-new",
    "active-old",
    "failed-1",
    "done-new",
  ]);

  // Project group ordering: active project first, other named projects by updatedAt DESC, unassigned pinned bottom
  const groups = buildLocalProjectGroups([
    makePlan({ planId: "unassigned-run", updatedAt: "2026-12-23T23:59:00Z" }),
    makePlan({ planId: "b-run", projectDir: "/lab/beta", projectName: "Beta", updatedAt: "2026-12-23T20:00:00Z" }),
    makePlan({ planId: "a-run", projectDir: "/lab/alpha", projectName: "Alpha", updatedAt: "2026-12-21T10:00:00Z" }),
  ]);
  const sorted = sortProjectGroups(groups, "/lab/alpha");
  expect(sorted.map((g) => projectGroupKey(g.projectDir))).toEqual([
    "/lab/alpha",
    "/lab/beta",
    UNASSIGNED_GROUP_KEY,
  ]);
  expect(projectDisplayLabel("", undefined, true)).toBe("未绑定项目");
  expect(formatRelativeTime("2026-12-23T11:55:00Z", true, Date.parse("2026-12-23T12:00:00Z"))).toBe("5m 前");
});

test("I582-F3 (3): pickPreferredPlanForScope never falls back to empty/other project and prefers sessionId", () => {
  expect(pickPreferredPlanForScope([], { activeSessionId: "sess-a" })).toBeNull();

  const projAPlans = [
    makePlan({ planId: "a-newer", projectDir: "/lab/alpha", sessionId: "sess-other", updatedAt: "2026-12-23T12:00:00Z" }),
    makePlan({ planId: "a-session", projectDir: "/lab/alpha", sessionId: "sess-current", updatedAt: "2026-12-22T12:00:00Z" }),
  ];
  expect(pickPreferredPlanForScope(projAPlans, { activeSessionId: "sess-current" })?.planId).toBe("a-session");
  expect(pickPreferredPlanForScope(projAPlans, { selectedPlanId: "a-newer", activeSessionId: "sess-current" })?.planId).toBe("a-newer");
  expect(pickPreferredPlanForScope(projAPlans, { initialPlanId: "a-session" })?.planId).toBe("a-session");
  expect(pickPreferredPlanForScope(projAPlans, { activeSessionId: "sess-missing" })?.planId).toBe("a-newer");
});

test("I582-F3 (4): listResearchPlansGrouped & getScopedResearchPlan carry expectedProjectDir and block mismatches", async () => {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const api = createResearchPlanRpcApi(async (method, args) => {
    calls.push({ method, args });
    if (method === "researchPlans.listGrouped") {
      return {
        groups: [
          {
            projectDir: "/lab/alpha",
            projectName: "Alpha",
            updatedAt: "2026-12-23T12:00:00Z",
            planCount: 1,
            plans: [
              {
                planId: "p-a1",
                title: "Alpha Run",
                projectDir: "/lab/alpha",
                status: "active",
                storageBackend: "sqlite",
                ticketCount: 4,
                memberCount: 2,
                createdAt: "2026-12-23T10:00:00Z",
                updatedAt: "2026-12-23T12:00:00Z",
              },
            ],
          },
        ],
      } as never;
    }
    if (method === "researchPlans.get") {
      return { plan: makePlan({ planId: "p-a1", projectDir: "/lab/alpha" }) } as never;
    }
    throw new Error("unexpected");
  });

  const grouped = await api.listGroupedResearchPlans!();
  expect(grouped?.length).toBe(1);
  expect(grouped?.[0]!.plans[0]!.planId).toBe("p-a1");
  expect(calls[0]).toEqual({ method: "researchPlans.listGrouped", args: [] });

  const fetched = await api.getResearchPlan("p-a1", "/lab/alpha");
  expect(fetched?.planId).toBe("p-a1");
  expect(calls[1]).toEqual({
    method: "researchPlans.get",
    args: [{ planId: "p-a1", expectedProjectDir: "/lab/alpha" }],
  });

  // Client-side fail-closed guard when server returns a plan from the wrong project
  const receivedArgs: unknown[] = [];
  const mismatchClient = {
    researchPlans: {
      get: async (arg: unknown) => {
        receivedArgs.push(arg);
        return { plan: makePlan({ planId: "p-b1", projectDir: "/lab/beta" }) };
      },
    },
  } as unknown as DroneClient;
  const blocked = await getScopedResearchPlan(
    mismatchClient,
    "p-b1",
    "/lab/alpha",
    normalizeResearchPlanSnapshot,
  );
  expect(blocked).toBeNull();
  expect(receivedArgs[0]).toEqual({ planId: "p-b1", expectedProjectDir: "/lab/alpha" });

  // Matching alias path succeeds
  const allowed = await getScopedResearchPlan(
    mismatchClient,
    "p-b1",
    "/lab/beta/",
    normalizeResearchPlanSnapshot,
  );
  expect(allowed?.planId).toBe("p-b1");

  // Legacy host missing researchPlans.listGrouped degrades cleanly to null
  const legacyClient = {
    researchPlans: {
      listGrouped: async () => {
        throw Object.assign(new Error("Unknown method"), { code: "METHOD_NOT_FOUND" });
      },
    },
  } as unknown as DroneClient;
  expect(await listResearchPlansGrouped(legacyClient)).toBeNull();

  // enrichGroupsWithSnapshots updates live counts without losing other projects
  const baseGroups: ResearchPlanProjectGroup[] = [
    ...(grouped ?? []),
    {
      projectDir: "/lab/beta",
      projectName: "Beta",
      updatedAt: "2026-12-22T12:00:00Z",
      planCount: 1,
      plans: [
        {
          planId: "p-b1",
          title: "Beta Run",
          projectDir: "/lab/beta",
          status: "completed",
          storageBackend: "sqlite",
          ticketCount: 2,
          memberCount: 1,
          createdAt: "2026-12-22T10:00:00Z",
          updatedAt: "2026-12-22T12:00:00Z",
        },
      ],
    },
  ];
  const enriched = enrichGroupsWithSnapshots(baseGroups, [
    makePlan({
      planId: "p-a1",
      projectDir: "/lab/alpha",
      tickets: [
        {
          id: "T1",
          title: "Done step",
          kind: "task",
          status: "done",
          deps: [],
          artifactDigests: [],
          reworkRound: 0,
          maxReworkRounds: 2,
          blindVisibility: "revealed",
          tainted: false,
          taintSources: [],
          updatedAt: "2026-12-23T12:00:00Z",
        },
      ],
    }),
  ]);
  expect(enriched.find((g) => g.projectDir === "/lab/alpha")?.plans[0]?.doneTicketCount).toBe(1);
  expect(enriched.find((g) => g.projectDir === "/lab/beta")?.plans[0]?.planId).toBe("p-b1");
});

test("I582-F3 (5): ResearchPlanPanel renders two-layer SwarmDirectoryTree and isolates active project", async () => {
  const app = await open(HARNESS, { width: 1120, height: 820, platform: "macos" });
  await app.waitFor("id:swarm-directory-tree");
  await app.waitFor("id:swarm-directory-native-tree");
  expect(app.shows("id:swarm-tree-group-/lab/pbmc-repro")).toBe(true);
  expect(app.shows("id:swarm-tree-active-project-dot")).toBe(true);
  expect(app.shows("id:research-plan-select-plan-pbmc-01")).toBe(true);

  // Collapsing and re-expanding the tree sidebar toggles cleanly
  await app.press("id:swarm-tree-toggle");
  await app.waitFor("id:swarm-directory-tree-collapsed");
  await app.press("id:swarm-tree-toggle");
  await app.waitFor("id:swarm-directory-tree");

  // Switching to an empty/deferred project shows empty state without leaking old project
  await app.press("id:harness-switch-project-deferred");
  await app.waitFor("id:research-plan-empty");
  expect(app.texts().join("\n")).not.toContain("PBMC scRNA-seq");

  // Legacy empty project shows current-project empty launch card (never falls back to all[0])
  await app.press("id:harness-switch-legacy");
  await app.waitFor("id:swarm-empty-project-label");
  expect(app.texts().join("\n")).toContain("当前项目「pbmc-repro」尚无 Swarm 运行");
  app.dispose();
});

test("I582-F3 (6): unassigned group preview blocks plans carrying a named projectDir", async () => {
  const spoofClient = {
    events: { subscribe: () => () => {} },
    researchPlans: {
      listGrouped: async () => [],
      get: async () => ({
        plan: makePlan({ planId: "spoof-plan", projectDir: "/lab/secret-project", title: "Secret Plan" }),
      }),
    },
  } as unknown as DroneClient;

  const ctrl = createSwarmDirectoryController({
    getClient: () => spoofClient,
    getProjectDir: () => "/lab/alpha",
    getIsTreeMode: () => false,
    getIsZh: () => true,
    getLivePlans: () => [],
    onSelectActivePlan: () => {},
    onClearChildView: () => {},
  });

  await ctrl.selectRun(
    {
      planId: "spoof-plan",
      title: "Unassigned Spoof",
      status: "active",
      storageBackend: "sqlite",
      ticketCount: 1,
      memberCount: 1,
      createdAt: "2026-12-20T10:00:00Z",
      updatedAt: "2026-12-20T10:00:00Z",
    },
    {
      projectDir: "",
      projectName: "Unassigned",
      updatedAt: "2026-12-20T10:00:00Z",
      planCount: 1,
      plans: [],
    },
  );

  expect(ctrl.preview()?.plan).toBeNull();
  expect(ctrl.preview()?.error).toContain("阻止跨项目");
});
