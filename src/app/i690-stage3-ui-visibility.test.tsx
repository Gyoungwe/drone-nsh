import { expect, open, test } from "nsh/test";
import type { ComputeJob, DroneClient, DroneEvent } from "../client";
import {
  mergeRefreshedComputeJobs,
  shouldRefreshComputeHostsForJob,
  upsertComputeJob,
} from "./live-compute-sync";
import {
  acceptMemoryGroomSuggestedEvent,
  isGroomSuggestionValidForProject,
} from "./memory-groom-suggestion";
import { openCitationsViewerFromLiterature } from "../screens/literature/citations-shortcut";
import {
  EMPTY_TURN_ROUTE_STATE,
  extractLatestTurnRouteFromMessages,
  extractTurnRouteFromSteps,
  formatDiagnosticSummary,
  mergeTurnRouteFromStageEvent,
} from "../screens/shell/inspector-route-context";
import { clearAllSidecarRecords } from "./sidecar-layout";
import { createWorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";

const HARNESS = "../../tests/harnesses/screens/stage3/__i690_stage3_test_harness__.tsx";

test("I690 Stage 3: openCitationsViewerFromLiterature opens sidecar & handles unavailable/no-project states gracefully", async () => {
  clearAllSidecarRecords();
  const registry = createWorkbenchWindowRegistry();
  const notices: Array<{ tone: string; message: string }> = [];

  // 1. Missing plugins API -> graceful warn notice
  const noPluginsClient = {} as DroneClient;
  const r1 = await openCitationsViewerFromLiterature({
    client: noPluginsClient,
    cwd: "/research/alpha",
    registry,
    onNotify: (n) => notices.push({ tone: n.tone, message: n.message }),
    zh: true,
  });
  expect(r1).toEqual({ ok: false, reason: "unavailable" });
  expect(notices[0]?.tone).toBe("warn");

  // 2. Empty cwd -> graceful warn notice
  let openCalls = 0;
  const mockClient = {
    plugins: {
      openSidecar: async (input: { pluginKey: string; viewId: string; cwd?: string }) => {
        openCalls += 1;
        return {
          instanceId: "sc-cit-99",
          pluginKey: input.pluginKey,
          viewId: input.viewId,
          panelKey: "sidecar:sc-cit-99",
          state: "running" as const,
          url: "http://127.0.0.1:43199/bootstrap",
          bootstrapTicket: "t-1",
          csrfToken: "c-1",
        };
      },
      stopSidecar: async () => {},
    },
  } as unknown as DroneClient;

  const r2 = await openCitationsViewerFromLiterature({
    client: mockClient,
    cwd: "   ",
    registry,
    onNotify: (n) => notices.push({ tone: n.tone, message: n.message }),
    zh: true,
  });
  expect(r2).toEqual({ ok: false, reason: "no-project" });
  expect(openCalls).toBe(0);

  // 3. Valid workspace -> opens citations sidecar once, second press focuses existing
  const r3 = await openCitationsViewerFromLiterature({
    client: mockClient,
    cwd: "/research/alpha",
    sessionId: "s-1",
    registry,
    zh: true,
  });
  expect(r3.ok).toBe(true);
  expect(openCalls).toBe(1);
  expect(registry.ownerOf("sidecar:sc-cit-99")).toBe("main");

  const r4 = await openCitationsViewerFromLiterature({
    client: mockClient,
    cwd: "/research/alpha",
    sessionId: "s-1",
    registry,
    zh: true,
  });
  expect(r4.ok).toBe(true);
  expect(openCalls).toBe(1);
  clearAllSidecarRecords();
});

test("I690 Stage 3: LiteratureScreen top-bar 引文核验视图 button opens citations sidecar", async () => {
  const app = await open(HARNESS, {
    width: 1120,
    height: 760,
    platform: "macos",
    host: { params: { scenario: "literature" } },
  });
  await app.waitFor("id:lit-citations-viewer-btn");
  expect(app.texts("id:lit-citations-viewer-btn").join(" ")).toContain("引文核验视图");
  await app.press("id:lit-citations-viewer-btn");
  await app.waitUntil(() =>
    app.texts("id:i690-lit-opened-log").join("").includes("builtin:literature:citations:/research/alpha"),
  );
  clearAllSidecarRecords();
});

test("I690 Stage 3: route diagnostic helpers extract & merge domains and unlocked skills per turn", () => {
  const initial = extractTurnRouteFromSteps([
    { id: "r1", kind: "jev", label: "任务分配", status: "done", domains: ["genomics", "literature-web"] },
    { id: "c1", kind: "tool", label: "alphagenome-model", status: "done", capability: { kind: "skill", name: "alphagenome-model", source: "genomics", count: 1 } },
  ], "m1");
  expect(initial.domains).toEqual(["genomics", "literature-web"]);
  expect(initial.unlockedSkills.map((s) => s.name)).toEqual(["alphagenome-model"]);

  const sameTurn = mergeTurnRouteFromStageEvent(initial, {
    type: "tool_stage",
    sessionId: "s1",
    messageId: "m1",
    stage: "展开能力",
    phase: "done",
    steps: [
      { id: "c2", kind: "tool", label: "clinvar", status: "done", capability: { kind: "skill", name: "clinvar-database", source: "genomics", count: 2 } },
    ],
  });
  expect(sameTurn.domains).toEqual(["genomics", "literature-web"]);
  expect(sameTurn.unlockedSkills.map((s) => s.name)).toEqual(["alphagenome-model", "clinvar-database"]);

  // Next turn resets stale route metadata cleanly
  const nextTurn = mergeTurnRouteFromStageEvent(sameTurn, {
    type: "tool_stage",
    sessionId: "s1",
    messageId: "m2",
    stage: "任务分配",
    phase: "done",
    steps: [
      { id: "r2", kind: "jev", label: "任务分配", status: "done", domains: ["proteomics"] },
    ],
  });
  expect(nextTurn.domains).toEqual(["proteomics"]);
  expect(nextTurn.unlockedSkills).toEqual([]);

  const fromHistory = extractLatestTurnRouteFromMessages([
    { id: "u1", role: "user", content: "hi", createdAt: 1 },
    {
      id: "a1",
      role: "assistant",
      content: "done",
      createdAt: 2,
      processSteps: [{ id: "r", kind: "jev", label: "任务分配", status: "done", domains: ["single-cell-omics"] }],
    },
  ]);
  expect(fromHistory.domains).toEqual(["single-cell-omics"]);
  expect(formatDiagnosticSummary({ domainCount: 2, skillCount: 1, toolCount: 0, contextCount: 3, errorCount: 0, zh: true })).toBe("2 能力域 · 1 技能 · 3 上下文");
  expect(EMPTY_TURN_ROUTE_STATE.domains).toEqual([]);
});

test("I690 Stage 3: InspectorLoadedContextCard shows collapsible routing & skills even when static AGENTS.md is empty", async () => {
  const app = await open(HARNESS, {
    width: 380,
    height: 640,
    platform: "macos",
    host: { params: { scenario: "routing" } },
  });
  await app.waitFor("id:i690-routing-host");
  await new Promise((r) => setTimeout(r, 30));
  expect(app.shows("id:inspector-loaded-context")).toBe(false);

  // Emit live turn route & unlocked skill event
  await app.press("id:emit-route-stage");
  await app.waitFor("id:inspector-loaded-context");
  expect(app.texts("id:inspector-loaded-context").join(" ")).toContain("路由与已加载能力");
  expect(app.texts("id:inspector-route-domains").join(" ")).toContain("单细胞");
  expect(app.texts("id:inspector-route-domains").join(" ")).toContain("文献");
  expect(app.texts("id:inspector-route-skills").join(" ")).toContain("alphagenome-model");
  expect(app.texts("id:inspector-loaded-context-summary").join(" ")).toContain("2 能力域 · 1 技能");

  // Collapse keeps summary visible, hides expanded body; expand restores body
  await app.press("id:inspector-loaded-context-toggle");
  await app.waitUntil(() => !app.shows("id:inspector-loaded-context-body"));
  expect(app.shows("id:inspector-loaded-context-summary")).toBe(true);

  await app.press("id:inspector-loaded-context-toggle");
  await app.waitFor("id:inspector-loaded-context-body");
});

test("I690 Stage 3: memory_groom_suggested strictly isolates projects & job_updated merges live lab tasks cleanly", () => {
  const sameEv: DroneEvent = {
    type: "memory_groom_suggested",
    projectCwd: "/research/alpha/",
    applicableCount: 5,
    suggestedAt: 1000,
  };
  const crossEv: DroneEvent = {
    type: "memory_groom_suggested",
    projectCwd: "/research/beta",
    applicableCount: 3,
    suggestedAt: 1000,
  };

  expect(acceptMemoryGroomSuggestedEvent(crossEv, "/research/alpha")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent(sameEv, "")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent(sameEv, undefined)).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, projectCwd: "/research/Alpha" }, "/research/alpha")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, projectCwd: "/research/alpha/sub" }, "/research/alpha")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, projectCwd: "/research/alpha-2" }, "/research/alpha")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, applicableCount: 0 }, "/research/alpha")).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, suggestedAt: Number.NaN }, "/research/alpha")).toBe(null);

  const accepted = acceptMemoryGroomSuggestedEvent(sameEv, "/research/alpha");
  expect(accepted).toEqual({ projectCwd: "/research/alpha/", applicableCount: 5, suggestedAt: 1000 });
  expect(isGroomSuggestionValidForProject(accepted, "/research/alpha")).toBe(true);
  expect(isGroomSuggestionValidForProject(accepted, "/research/beta")).toBe(false);

  const dismissed = new Map<string, number>([["/research/alpha", 1000]]);
  expect(acceptMemoryGroomSuggestedEvent(sameEv, "/research/alpha", dismissed)).toBe(null);
  expect(acceptMemoryGroomSuggestedEvent({ ...sameEv, suggestedAt: 1001 }, "/research/alpha", dismissed)?.applicableCount).toBe(5);

  // job_updated live lab task merge
  const liveJob: ComputeJob = {
    id: "lab-task-42",
    hostId: "slurm-gpu-01",
    name: "scRNA-seq Harmony integration",
    state: "running",
    progress: 0,
    elapsed: "12.4s",
    projectDir: "/research/alpha",
    sessionId: "sess-1",
  };
  const afterInsert = upsertComputeJob([], liveJob);
  expect(afterInsert).toHaveLength(1);
  expect(shouldRefreshComputeHostsForJob([], liveJob)).toBe(true);
  expect(shouldRefreshComputeHostsForJob([{ id: "slurm-gpu-01", label: "GPU-01", address: "h", scheduler: "slurm", online: true, cpuUsage: 10, memUsage: 20 }], liveJob)).toBe(false);

  const afterUpdate = upsertComputeJob(afterInsert, {
    id: "lab-task-42",
    hostId: "slurm-gpu-01",
    name: "scRNA-seq Harmony integration",
    state: "succeeded",
    progress: 1,
    elapsed: "48.2s",
    exitCode: 0,
  });
  expect(afterUpdate[0]?.state).toBe("succeeded");
  expect(afterUpdate[0]?.projectDir).toBe("/research/alpha");
  expect(afterUpdate[0]?.sessionId).toBe("sess-1");

  const mergedRefresh = mergeRefreshedComputeJobs([], [liveJob]);
  expect(mergedRefresh.map((j) => j.id)).toEqual(["lab-task-42"]);
});

test("I690 Stage 3: MemoryGroomSuggestionBanner blocks cross-project leaks, opens MemoryGroomModal, and clears on project switch", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 680,
    platform: "macos",
    host: { params: { scenario: "groom" } },
  });
  await app.waitFor("id:i690-groom-host");

  // Cross-project event is ignored
  await app.press("id:emit-groom-other");
  await new Promise((r) => setTimeout(r, 30));
  expect(app.shows("id:memory-groom-suggestion-banner")).toBe(false);

  // Same-project event renders banner with exact count and opens MemoryGroomModal
  await app.press("id:emit-groom-same");
  await app.waitFor("id:memory-groom-suggestion-banner");
  expect(app.texts("id:memory-groom-suggestion-text").join(" ")).toContain("4");

  await app.press("id:memory-groom-open-modal-btn");
  await app.waitFor("id:memory-groom-modal");
  await app.press("id:groom-close-btn");
  await app.waitUntil(() => !app.shows("id:memory-groom-modal"));

  // Switching project clears active banner immediately
  await app.press("id:switch-project-beta");
  await app.waitUntil(() => !app.shows("id:memory-groom-suggestion-banner"));
});

test("I690 Stage 3: UntrustedWorkspaceBanner trusts in 1 click, auto-hides immediately, and supports dismiss", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 480,
    platform: "macos",
    host: { params: { scenario: "untrusted" } },
  });
  await app.waitFor("id:untrusted-workspace-banner");
  expect(app.texts("id:untrusted-workspace-message").join(" ")).toContain("尚未信任");
  expect(app.texts("id:untrusted-workspace-trust-btn").join(" ")).toContain("信任此工作区");

  // 1-click trust calls ops.updateProject(id, { trusted: true }) and auto-hides immediately
  await app.press("id:untrusted-workspace-trust-btn");
  await app.waitUntil(() => !app.shows("id:untrusted-workspace-banner"));
  expect(app.texts("id:i690-trust-calls").join("")).toBe("proj-u1:true");

  // Switching to another untrusted project shows the banner again; dismiss hides it
  await app.press("id:switch-to-u2");
  await app.waitFor("id:untrusted-workspace-banner");
  await app.press("id:untrusted-workspace-dismiss-btn");
  await app.waitUntil(() => !app.shows("id:untrusted-workspace-banner"));
});

test("I690 Stage 3 security: UntrustedWorkspaceBanner fails closed without RPC, rejects unverified trust, and isolates cross-project races", async () => {
  // 1. Missing ops.updateProject must NEVER forge trusted:true locally
  const noRpc = await open(HARNESS, {
    width: 960,
    height: 480,
    platform: "macos",
    host: { params: { scenario: "untrusted-no-rpc" } },
  });
  await noRpc.waitFor("id:untrusted-workspace-banner");
  await noRpc.press("id:untrusted-workspace-trust-btn");
  await noRpc.waitUntil(() => noRpc.texts("id:untrusted-workspace-message").join(" ").includes("未能保存"));
  expect(noRpc.shows("id:untrusted-workspace-banner")).toBe(true);
  expect(noRpc.texts("id:i690-trust-callbacks").join("")).toBe("0");

  // 2. In-flight trust on u1 blocks double-click, does not lock u2, does not leak u1 error onto u2, and rejects trusted:false response
  const race = await open(HARNESS, {
    width: 960,
    height: 480,
    platform: "macos",
    host: { params: { scenario: "untrusted-rejected-race" } },
  });
  await race.waitFor("id:untrusted-workspace-banner");
  await race.press("id:untrusted-workspace-trust-btn");
  // V2Button swaps its busy label text to BusySpinner + accessibilityLabel after BUSY_DELAY_MS (150ms),
  // so accept either the pre-spinner text or the spinning accessibilityLabel under loaded CI runners.
  await race.waitUntil(
    () =>
      race.texts("id:untrusted-workspace-trust-btn").join(" ").includes("正在信任") ||
      race.shows("label:正在信任…"),
  );
  // Button is immediately disabled while in flight so rapid double-clicks cannot duplicate RPC
  await expect(race.press("id:untrusted-workspace-trust-btn")).rejects.toThrow();
  expect(race.texts("id:i690-trust-calls").join("")).toBe("proj-u1:true");

  // Switch to u2 while u1 is still pending -> u2 button must remain ready (not stuck on "正在信任…")
  await race.press("id:switch-to-u2");
  await race.waitUntil(() => race.texts("id:untrusted-workspace-trust-btn").join(" ").includes("信任此工作区"));

  // Late failure of u1 must NOT pollute u2's message
  await race.press("id:fail-u1");
  await new Promise((r) => setTimeout(r, 30));
  expect(race.texts("id:untrusted-workspace-message").join(" ")).toContain("尚未信任");

  // Backend returning trusted:false for u2 must fail closed and show error instead of hiding banner
  await race.press("id:untrusted-workspace-trust-btn");
  await race.waitUntil(() => race.texts("id:untrusted-workspace-message").join(" ").includes("未能保存"));
  expect(race.shows("id:untrusted-workspace-banner")).toBe(true);
  expect(race.texts("id:i690-trust-callbacks").join("")).toBe("0");
});
