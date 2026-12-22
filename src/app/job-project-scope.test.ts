import { describe, expect, test } from "nsh/test";
import { createMockFixtureDriver } from "../../tests/mocks";
import type { ComputeJob, ProjectSpace, SessionSummary } from "../client";
import {
  classifyJobScope,
  filterJobsForProject,
  filterSessionsForProject,
  matchesProjectScope,
  normalizeScopePath,
  partitionJobsByProject,
  resolveJobProjectDir,
  resolveJobProjectLabel,
} from "./job-project-scope";
import { createDroneApp } from "./use-drone-app";

const PROJ_A = "/research/lung-gut-atlas";
const PROJ_B = "/research/virome-pipeline";

const PROJECTS: readonly ProjectSpace[] = [
  { id: "p-a", name: "Lung Gut", cwd: PROJ_A, trusted: true, sessionCount: 1, goals: [] },
  { id: "p-b", name: "Virome", cwd: PROJ_B, trusted: true, sessionCount: 1, goals: [] },
];

const SESSIONS: readonly SessionSummary[] = [
  { id: "s-a", title: "A session", cwd: PROJ_A, botId: "bee", updatedAt: 100, messageCount: 2, running: false },
  { id: "s-b", title: "B session", cwd: PROJ_B, botId: "beetle", updatedAt: 200, messageCount: 1, running: false },
];

describe("job-project-scope pure isolation", () => {
  test("platform-aware normalization preserves POSIX case, folds Windows/UNC, and rejects traversal/invalid/display paths", () => {
    // POSIX preserves case, collapses duplicate slashes, resolves intra-root dot segments
    expect(normalizeScopePath(" /Research/Lung-Gut-Atlas/// ")).toBe("/Research/Lung-Gut-Atlas");
    expect(normalizeScopePath("/research//lung-gut-atlas/./sub/")).toBe("/research/lung-gut-atlas/sub");
    expect(normalizeScopePath("/research/lung-gut-atlas/../virome-pipeline")).toBe("/research/virome-pipeline");
    expect(normalizeScopePath("/WORK")).not.toBe(normalizeScopePath("/work"));
    // Windows drive & UNC fold case and unify separators
    expect(normalizeScopePath("C:\\Research\\Atlas\\")).toBe("c:/research/atlas");
    expect(normalizeScopePath("\\\\Server\\Share\\Atlas\\")).toBe("//server/share/atlas");
    // Reject bare drive, relative drive, malformed leading backslashes, root-escaping .., control chars, and ~/display paths
    expect(normalizeScopePath("C:")).toBe("");
    expect(normalizeScopePath("C:relative")).toBe("");
    expect(normalizeScopePath("\\work")).toBe("");
    expect(normalizeScopePath("\\\\work")).toBe("");
    expect(normalizeScopePath("/../work")).toBe("");
    expect(normalizeScopePath("~/Documents/Drone/Projects/Atlas/")).toBe("");
    expect(normalizeScopePath("~/x")).toBe("");
    expect(normalizeScopePath("~/../escape")).toBe("");
    expect(normalizeScopePath("~")).toBe("");
    expect(normalizeScopePath("relative/path")).toBe("");
    expect(normalizeScopePath("./scripts")).toBe("");
    expect(normalizeScopePath("/research/bad\0path")).toBe("");
    expect(normalizeScopePath("/research/bad\x01path")).toBe("");
    expect(normalizeScopePath("/research/bad\x7fpath")).toBe("");
    // Directory containment respects POSIX case and rejects traversal/prefix tricks
    expect(matchesProjectScope(`${PROJ_A}/scripts/run`, `${PROJ_A}/`)).toBe(true);
    expect(matchesProjectScope(`${PROJ_A.toUpperCase()}/scripts/run`, `${PROJ_A}/`)).toBe(false);
    expect(matchesProjectScope(`${PROJ_A}-copy`, PROJ_A)).toBe(false);
    expect(matchesProjectScope(`${PROJ_A}/../virome-pipeline`, PROJ_A)).toBe(false);
    expect(matchesProjectScope(`${PROJ_A}/../virome-pipeline`, PROJ_B)).toBe(true);
    expect(matchesProjectScope("scripts/run", "scripts")).toBe(false);
    expect(matchesProjectScope("/scratch/remote", PROJ_A)).toBe(false);
  });

  test("separates /work and /work/child project identities (no parent/child merging)", () => {
    const parentProj: ProjectSpace = { id: "p-parent", name: "Work", cwd: "/work", trusted: true, sessionCount: 0, goals: [] };
    const childProj: ProjectSpace = { id: "p-child", name: "Child", cwd: "/work/child", trusted: true, sessionCount: 0, goals: [] };
    const nestedProjects = [parentProj, childProj];
    const childExplicit: ComputeJob = {
      id: "j-child-explicit", hostId: "hpc", projectDir: "/work/child", name: "child", state: "running", progress: 0.5, elapsed: "1m",
    };
    const childLocal: ComputeJob = {
      id: "j-child-local", hostId: "local", cwd: "/work/child/sub", name: "child-local", state: "running", progress: 0.5, elapsed: "1m",
    };
    const upperPosix: ComputeJob = {
      id: "j-upper", hostId: "hpc", projectDir: "/WORK", name: "upper", state: "running", progress: 0.5, elapsed: "1m",
    };
    expect(classifyJobScope(childExplicit, "/work", [], nestedProjects)).toBe("other");
    expect(classifyJobScope(childExplicit, "/work/child", [], nestedProjects)).toBe("current");
    expect(classifyJobScope(childLocal, "/work", [], nestedProjects)).toBe("other");
    expect(classifyJobScope(childLocal, "/work/child", [], nestedProjects)).toBe("current");
    expect(classifyJobScope(upperPosix, "/work", [], nestedProjects)).toBe("other");
  });

  test("resolves job ownership by priority: projectDir > sessionId > local cwd > unscoped (fail-closed)", () => {
    const explicitWins: ComputeJob = {
      id: "j1",
      hostId: "hpc",
      projectDir: `${PROJ_A}/`,
      sessionId: "s-b", // must lose to explicit projectDir
      cwd: "/scratch/remote/dir",
      name: "explicit",
      state: "running",
      progress: 0.5,
      elapsed: "1m",
    };
    expect(resolveJobProjectDir(explicitWins, SESSIONS, PROJECTS)).toBe(`${PROJ_A}/`);
    expect(classifyJobScope(explicitWins, PROJ_A, SESSIONS, PROJECTS)).toBe("current");
    expect(classifyJobScope(explicitWins, PROJ_B, SESSIONS, PROJECTS)).toBe("other");

    const viaSession: ComputeJob = {
      id: "j2",
      hostId: "hpc",
      sessionId: "s-b",
      cwd: "/scratch/remote/b",
      name: "via-session",
      state: "succeeded",
      progress: 1,
      elapsed: "2m",
    };
    expect(resolveJobProjectDir(viaSession, SESSIONS, PROJECTS)).toBe(PROJ_B);
    expect(classifyJobScope(viaSession, PROJ_B, SESSIONS, PROJECTS)).toBe("current");
    expect(classifyJobScope(viaSession, PROJ_A, SESSIONS, PROJECTS)).toBe("other");

    const localCwd: ComputeJob = {
      id: "j3",
      hostId: "local",
      cwd: `${PROJ_A}/sub`,
      name: "local-job",
      state: "running",
      progress: 0.2,
      elapsed: "10s",
    };
    expect(resolveJobProjectDir(localCwd, SESSIONS, PROJECTS)).toBe(PROJ_A);
    expect(classifyJobScope(localCwd, PROJ_A, SESSIONS, PROJECTS)).toBe("current");

    // Remote host cwd without projectDir or sessionId MUST NOT accidentally match even if string equals!
    const remoteSamePath: ComputeJob = {
      id: "j4",
      hostId: "hpc-slurm",
      cwd: PROJ_A,
      name: "remote-unscoped",
      state: "failed",
      progress: 0.1,
      elapsed: "3s",
    };
    expect(resolveJobProjectDir(remoteSamePath, SESSIONS, PROJECTS)).toBeNull();
    expect(classifyJobScope(remoteSamePath, PROJ_A, SESSIONS, PROJECTS)).toBe("unscoped");

    const part = partitionJobsByProject([explicitWins, viaSession, localCwd, remoteSamePath], PROJ_A, SESSIONS, PROJECTS);
    expect(part.current.map((j) => j.id)).toEqual(["j1", "j3"]);
    expect(part.other.map((j) => j.id)).toEqual(["j2"]);
    expect(part.unscoped.map((j) => j.id)).toEqual(["j4"]);

    // Empty activeCwd is strictly fail-closed in filterJobsForProject
    expect(filterJobsForProject([explicitWins, localCwd], "", SESSIONS, PROJECTS)).toEqual([]);
    expect(resolveJobProjectLabel(explicitWins, SESSIONS, PROJECTS)).toBe("Lung Gut");
    expect(resolveJobProjectLabel(remoteSamePath, SESSIONS, PROJECTS)).toBeNull();

    // Unresolved sessionId on local host MUST fail-closed (never fall through to local cwd!)
    const unresolvedLocalSession: ComputeJob = {
      id: "j5",
      hostId: "local",
      sessionId: "s-archived-other",
      cwd: PROJ_A,
      name: "local-orphaned-session",
      state: "running",
      progress: 0.4,
      elapsed: "20s",
    };
    expect(resolveJobProjectDir(unresolvedLocalSession, SESSIONS, PROJECTS)).toBeNull();
    expect(classifyJobScope(unresolvedLocalSession, PROJ_A, SESSIONS, PROJECTS)).toBe("unscoped");

    // Non-local hostId variants MUST NEVER match hostId === "local"
    const upperLocalHost: ComputeJob = {
      id: "j6",
      hostId: "LOCAL",
      cwd: PROJ_A,
      name: "upper-local",
      state: "running",
      progress: 0.1,
      elapsed: "5s",
    };
    expect(resolveJobProjectDir(upperLocalHost, SESSIONS, PROJECTS)).toBeNull();
    expect(classifyJobScope(upperLocalHost, PROJ_A, SESSIONS, PROJECTS)).toBe("unscoped");

    // Explicit projectDir pointing to another project or invalid relative string NEVER falls back to sessionId/cwd
    const otherExplicit: ComputeJob = {
      id: "j7",
      hostId: "local",
      projectDir: PROJ_B,
      sessionId: "s-a",
      cwd: PROJ_A,
      name: "explicit-other",
      state: "succeeded",
      progress: 1,
      elapsed: "1m",
    };
    expect(classifyJobScope(otherExplicit, PROJ_A, SESSIONS, PROJECTS)).toBe("other");
    const relativeExplicit: ComputeJob = {
      id: "j8",
      hostId: "local",
      projectDir: "relative/dir",
      sessionId: "s-a",
      cwd: PROJ_A,
      name: "relative-explicit",
      state: "succeeded",
      progress: 1,
      elapsed: "1m",
    };
    expect(classifyJobScope(relativeExplicit, PROJ_A, SESSIONS, PROJECTS)).toBe("unscoped");
  });

  test("filterSessionsForProject isolates sessions per project", () => {
    expect(filterSessionsForProject(SESSIONS, PROJ_A, PROJECTS).map((s) => s.id)).toEqual(["s-a"]);
    expect(filterSessionsForProject(SESSIONS, PROJ_B, PROJECTS).map((s) => s.id)).toEqual(["s-b"]);
    expect(filterSessionsForProject(SESSIONS, "", PROJECTS).map((s) => s.id)).toEqual(["s-a", "s-b"]);
  });
});

describe("mock driver project filtering compatibility", () => {
  test("filters sessions, jobs, and guards getJobLog by projectDir", async () => {
    const driver = createMockFixtureDriver();
    await driver.connect();
    try {
      const jobsA = await driver.ops.listJobs({ projectDir: PROJ_A });
      expect(jobsA.some((j) => j.id === "job-4821")).toBe(true);
      expect(jobsA.some((j) => j.id === "job-4819")).toBe(false);

      const jobsB = await driver.ops.listJobs({ projectDir: PROJ_B });
      expect(jobsB.some((j) => j.id === "job-4819")).toBe(true);
      expect(jobsB.some((j) => j.id === "job-4821")).toBe(false);

      expect(await driver.ops.getJobLog("job-4821", { projectDir: PROJ_A })).toContain("Epoch");
      await expect(driver.ops.getJobLog("job-4821", { projectDir: PROJ_B })).rejects.toThrow();
      await expect(driver.ops.getJobLog("job-4821", { projectDir: `${PROJ_A}/../virome-pipeline` })).rejects.toThrow();
      await expect(driver.ops.getJobLog("job-4821", { projectDir: "relative/dir" })).rejects.toThrow();
      // getJobResult enforces projectDir scope guard too
      await expect(driver.ops.getJobResult("job-4821", { projectDir: PROJ_B })).rejects.toThrow(/does not belong/);

      const sessA = await driver.sessions.list({ cwd: PROJ_A });
      expect(sessA.length).toBeGreaterThan(0);
      expect(sessA.every((s) => matchesProjectScope(s.cwd, PROJ_A))).toBe(true);
    } finally {
      driver.disconnect();
    }
  });
});

describe("DroneApp project switch detaches session and blocks cross-project fallback", () => {
  test("selectProjectCwd & openProjectSpace clear activeSessionId, todos, job-log without snapping activeCwd back", async () => {
    const mock = createMockFixtureDriver();
    const app = createDroneApp({ kind: "custom", client: mock });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const allSessions = app.sessions();
      const sessA = allSessions.find((s) => matchesProjectScope(s.cwd, PROJ_A))!;
      expect(sessA).toBeDefined();

      // Open project A's session and inspect project A's job log
      app.openSession(sessA.id);
      app.todos.set([{ id: "t1", label: "step A", done: false }]);
      app.openJobLogInspector(
        { id: "job-4821", hostId: "host-hpc-01", projectDir: PROJ_A, name: "jobA", state: "running", progress: 0.5, elapsed: "1m" },
        "log from A",
      );
      expect(app.activeSessionId()).toBe(sessA.id);
      expect(app.focusedSessionId()).toBe(sessA.id);
      expect(app.customInspector()?.kind).toBe("job-log");

      // Switch to project B -> MUST detach session A, clear todos, close project A's job log, keep activeCwd at B
      app.selectProjectCwd(PROJ_B);
      await Promise.resolve();
      expect(app.activeCwd()).toBe(PROJ_B);
      expect(app.activeSessionId()).toBeNull();
      expect(app.focusedSessionId()).toBeNull();
      expect(app.todos()).toEqual([]);
      expect(app.customInspector()).toBeNull();

      // openConversation without activeSessionId MUST land on home, never auto-open session A or B
      app.openConversation();
      expect(app.route()).toBe("home");
      expect(app.activeSessionId()).toBeNull();

      // openProjectSpace on project A while session B is open MUST detach session B and stay on projects
      const sessB = app.sessions().find((s) => matchesProjectScope(s.cwd, PROJ_B))!;
      if (sessB) {
        app.openSession(sessB.id);
        expect(app.activeSessionId()).toBe(sessB.id);
      }
      app.openProjectSpace(PROJ_A);
      await Promise.resolve();
      expect(app.route()).toBe("projects");
      expect(app.activeCwd()).toBe(PROJ_A);
      expect(app.activeSessionId()).toBeNull();
      expect(app.focusedSessionId()).toBeNull();

      // Archiving active session clears activeSessionId to null instead of opening another project's session
      app.openSession(sessA.id);
      await app.archiveSession(sessA.id);
      expect(app.activeSessionId()).toBeNull();
      expect(app.route()).toBe("home");

      // Cross-project openSession clears previous project's previewArtifact & job-log inspector
      if (sessB) {
        app.selectProjectCwd(PROJ_A);
        app.openJobLogInspector(
          { id: "job-4821", hostId: "host-hpc-01", projectDir: PROJ_A, name: "jobA", state: "running", progress: 0.5, elapsed: "1m" },
          "log from A",
        );
        app.previewArtifact.set({ id: "file:a.R", title: "a.R", path: `${PROJ_A}/a.R`, loading: false, error: null });
        app.openSession(sessB.id);
        expect(app.activeCwd()).toBe(PROJ_B);
        expect(app.activeSessionId()).toBe(sessB.id);
        expect(app.customInspector()).toBeNull();
        expect(app.previewArtifact()).toBeNull();

        // inspectJobById refuses cross-project job while in project B
        app.inspectJobById("job-4821");
        await new Promise((r) => setTimeout(r, 10));
        expect(app.customInspector()).toBeNull();

        // inspectJobById also fails closed when activeCwd is empty
        app.selectProjectCwd("");
        app.inspectJobById("job-4821");
        await new Promise((r) => setTimeout(r, 10));
        expect(app.customInspector()).toBeNull();

        // Sidebar direct createNewSessionInProject(PROJ_B) cleans up Project A preview & job-log BEFORE overwriting activeCwd
        app.openSession(sessA.id);
        app.openJobLogInspector(
          { id: "job-4821", hostId: "host-hpc-01", projectDir: PROJ_A, name: "jobA", state: "running", progress: 0.5, elapsed: "1m" },
          "log from A",
        );
        app.previewArtifact.set({ id: "file:a.R", title: "a.R", path: `${PROJ_A}/a.R`, loading: false, error: null });
        await app.createNewSessionInProject(PROJ_B);
        expect(app.activeCwd()).toBe(PROJ_B);
        expect(app.customInspector()).toBeNull();
        expect(app.previewArtifact()).toBeNull();

        // moveSessionToProject cleans cross-project inspector when still active, and respects mid-flight switch to another session
        app.openSession(sessA.id);
        app.openJobLogInspector(
          { id: "job-4821", hostId: "host-hpc-01", projectDir: PROJ_A, name: "jobA", state: "running", progress: 0.5, elapsed: "1m" },
          "log from A",
        );
        app.previewArtifact.set({ id: "file:move.R", title: "move.R", path: `${PROJ_A}/move.R`, loading: false, error: null });
        const curClient = app.client();
        let resolveMove!: (val: { sessionId: string; cwd: string }) => void;
        curClient.sessions.moveToProject = () => new Promise((resolve) => { resolveMove = resolve; });
        const movePromise = app.moveSessionToProject(sessA.id, PROJ_B);
        // User switches to sessB while move is in flight -> MUST NOT be overwritten when move resolves!
        app.openSession(sessB.id);
        resolveMove({ sessionId: sessA.id, cwd: PROJ_B });
        await movePromise;
        expect(app.activeSessionId()).toBe(sessB.id);
      }
    } finally {
      app.dispose();
    }
  });
});
