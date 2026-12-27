import { signal } from "nsh";
import { describe, expect, test } from "nsh/test";
import { createMemoryLifecycleClient, type CoreProfileItem, type MemoryActivityEntry, type MemoryConflictItem } from "../client/memory-lifecycle-client";
import type { DroneClient } from "../client/types";
import { createMemoryLifecycleWiring } from "./memory-lifecycle-wiring";
import { createAppMemoryLifecycle, selectRefreshShardsForLedgerEvent } from "./use-app-memory-lifecycle";

describe("Item #650 W3-A memory-lifecycle-client & use-app-memory-lifecycle", () => {
  test("createMemoryLifecycleClient dispatches all 15 RPC methods and falls back cleanly in mock mode", async () => {
    const calls: string[] = [];
    const rpcApi = createMemoryLifecycleClient(async <T,>(method: string, args: unknown[]): Promise<T> => {
      calls.push(`${method}:${args.length}`);
      return {} as T;
    });

    await rpcApi.listCoreProfile({ projectCwd: "/p" });
    await rpcApi.upsertCoreProfile({ layer: "global", category: "style", text: "Arial 8pt", locked: true });
    await rpcApi.demoteCoreProfile({ id: "cp1", scope: "global", projectCwd: "/p" });
    await rpcApi.toggleLock({ id: "cp1", locked: true });
    await rpcApi.listActivity({ sessionId: "s1", limit: 10 });
    await rpcApi.undoActivity({ activityId: "a1" });
    await rpcApi.listArchive({ scope: "project" });
    await rpcApi.restoreArchive({ archiveId: "ar1" });
    await rpcApi.listConflicts({ projectCwd: "/p" });
    await rpcApi.resolveConflict({ conflictId: "c1", decision: "keep_existing" });
    await rpcApi.getPolicy();
    await rpcApi.setPolicy({ mode: "strict_approval" });
    await rpcApi.listProposalHistory({ projectCwd: "/p" });
    await rpcApi.undoProposal({ id: "kp1", expectedHash: "h1" });
    await rpcApi.resolveProposalBatch([{ id: "kp1", proposalHash: "h1", decision: "accept" }]);

    expect(calls).toEqual([
      "memory.listCoreProfile:1",
      "memory.upsertCoreProfile:1",
      "memory.demoteCoreProfile:1",
      "memory.toggleLock:1",
      "memory.listActivity:1",
      "memory.undoActivity:1",
      "memory.listArchive:1",
      "memory.restoreArchive:1",
      "memory.listConflicts:1",
      "memory.resolveConflict:1",
      "memory.getPolicy:0",
      "memory.setPolicy:1",
      "knowledge.listProposalHistory:1",
      "knowledge.undoProposal:1",
      "knowledge.resolveProposalBatch:1",
    ]);

    // Wire contract: resolveProposalBatch normalizes "accept" -> "approve" for Wave 2 backend
    let batchWirePayload: unknown = null;
    const wireApi = createMemoryLifecycleClient(async <T,>(_method: string, args: unknown[]): Promise<T> => {
      batchWirePayload = args[0];
      return { results: [] } as T;
    });
    await wireApi.resolveProposalBatch([
      { id: "kp1", proposalHash: "h1", decision: "accept" },
      { id: "kp2", proposalHash: "h2", decision: "reject" },
    ]);
    expect(batchWirePayload).toEqual([
      { id: "kp1", proposalHash: "h1", decision: "approve" },
      { id: "kp2", proposalHash: "h2", decision: "reject" },
    ]);

    // Mock fallback mode works without invokeRaw
    const mockApi = createMemoryLifecycleClient(null);
    const saved = await mockApi.upsertCoreProfile({ layer: "global", category: "compute", text: "10.2.151.153", locked: false });
    const snap = await mockApi.listCoreProfile();
    expect(snap.global.length).toBe(1);
    expect(snap.global[0]?.id).toBe(saved.id);
    const demoted = await mockApi.demoteCoreProfile({ id: saved.id, scope: "global" });
    expect(demoted.demoted).toBe(true);
    expect(demoted.id).toBe(saved.id);
    expect((await mockApi.listCoreProfile()).global.length).toBe(0);
    const pol = await mockApi.setPolicy({ mode: "strict_approval" });
    expect(pol.mode).toBe("strict_approval");
  });

  test("createAppMemoryLifecycle subscribes to memory_ledger_changed & knowledge_activity and handles CONFLICT undo", async () => {
    const listeners = new Set<(event: unknown) => void>();
    const fakeClient = {
      events: {
        subscribe: (fn: (event: unknown) => void) => {
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        },
      },
    } as unknown as DroneClient;

    const activityList: MemoryActivityEntry[] = [{
      v: 1, activityId: "act-1", createdAt: "2026-12-27T10:00:00Z", layer: "global",
      riskTier: "L1_AUTO", origin: "auto_chat", action: "add", summary: "Arial 8pt",
      affectedFiles: ["a.md"], archiveIds: [], revisionIds: [1], reversible: true,
    }];
    const conflictList: MemoryConflictItem[] = [{
      conflictId: "cf-1", kind: "locked_rule", scope: "global", createdAt: "2026-12-27T10:00:00Z",
      existingTitle: "Font", existingText: "Arial 8pt", candidateTitle: "Font", candidateText: "Times 10pt",
      reason: "locked", status: "pending",
    }];

    let failConflict = false;
    const baseMock = createMemoryLifecycleClient(null);
    const apiOverride = {
      ...baseMock,
      listActivity: async () => activityList,
      listConflicts: async () => conflictList,
      undoActivity: async () => {
        if (failConflict) throw Object.assign(new Error("Entry modified externally"), { code: "CONFLICT" });
        return { undone: true, restoredFiles: [], removedFiles: ["a.md"] };
      },
      undoProposal: async () => {
        if (failConflict) throw Object.assign(new Error("CONFLICT: hash mismatch"), { code: "CONFLICT" });
        return { undone: true, relPath: "Wiki/a.md" };
      },
    };

    const clientSig = signal<DroneClient | null>(fakeClient);
    const sessionSig = signal<string | null>("sess-1");
    const cwdSig = signal<string | null>("/research/proj");

    const lc = createAppMemoryLifecycle({
      getClient: () => clientSig(),
      getSessionId: () => sessionSig(),
      getProjectCwd: () => cwdSig(),
      apiOverride,
    });

    try {
      await lc.refreshAll();
      expect(lc.activities().length).toBe(1);
      expect(lc.conflicts().length).toBe(1);

      // Live memory_ledger_changed event updates ledgerVersion
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 7, scope: "global", deltaSummary: "+Arial 8pt" });
      }
      expect(lc.ledgerVersion()).toBe(7);

      // Live knowledge_activity event adds then removes on undo
      for (const fn of listeners) {
        fn({ type: "knowledge_activity", action: "create", proposalId: "kp-1", relPath: "Wiki/a.md", title: "Note A", tier: "K1", summary: "New note" });
      }
      expect(lc.recentKnowledgeActivities().length).toBe(1);

      // CONFLICT error on undoActivity returns structured conflict outcome
      failConflict = true;
      const conflictRes = await lc.undoActivity({ activityId: "act-1" });
      expect(conflictRes.ok).toBe(false);
      expect(conflictRes.conflict).toBe(true);

      const knowConflict = await lc.undoKnowledgeProposal("kp-1", "bad-hash");
      expect(knowConflict.ok).toBe(false);
      expect(knowConflict.conflict).toBe(true);

      // Successful resolveConflict removes item
      failConflict = false;
      const resolved = await lc.resolveConflict("cf-1", "keep_existing");
      expect(resolved).toBe(true);
      expect(lc.conflicts().length).toBe(0);
    } finally {
      lc.dispose();
    }
    expect(listeners.size).toBe(0);
  });

  test("guards against cross-project stale refresh overwrite, filters resolvedAt conflicts, and normalizes Wave 2 knowledge_activity events", async () => {
    const listeners = new Set<(event: unknown) => void>();
    const fakeClient = {
      events: {
        subscribe: (fn: (event: unknown) => void) => {
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        },
      },
    } as unknown as DroneClient;

    let resolveProjA!: (val: MemoryActivityEntry[]) => void;
    const projAPromise = new Promise<MemoryActivityEntry[]>((r) => { resolveProjA = r; });

    const baseMock = createMemoryLifecycleClient(null);
    const apiOverride = {
      ...baseMock,
      listActivity: async (input?: { projectCwd?: string }) => {
        if (input?.projectCwd === "/proj-a") return projAPromise;
        return [{
          v: 1 as const, activityId: "act-b", createdAt: "2026-12-27T10:00:00Z", layer: "project" as const,
          projectCwd: "/proj-b", riskTier: "L1_AUTO" as const, origin: "auto_chat" as const, action: "add" as const,
          summary: "Project B rule", affectedFiles: ["b.md"], archiveIds: [], revisionIds: [1], reversible: true,
        }];
      },
      listConflicts: async () => [
        { conflictId: "cf-open", createdAt: "2026-12-27T10:00:00Z", reason: "touches_locked_rule", existingText: "A", existingLocked: true, candidateText: "B" },
        { conflictId: "cf-done", createdAt: "2026-12-27T10:00:00Z", reason: "touches_locked_rule", existingText: "A", existingLocked: true, candidateText: "B", resolvedAt: "2026-12-27T10:05:00Z" },
      ],
    };

    const clientSig = signal<DroneClient | null>(fakeClient);
    const cwdSig = signal<string | null>("/proj-a");
    const lc = createAppMemoryLifecycle({ getClient: () => clientSig(), getProjectCwd: () => cwdSig(), apiOverride });

    try {
      // Emit Wave 2 k1_created event for /proj-a + foreign /proj-other (ignored)
      for (const fn of listeners) {
        fn({ type: "knowledge_activity", action: "k1_created", id: "kp-w2-1", relPath: "Wiki/w2.md", title: "Wave 2 Note", tier: "K1", projectCwd: "/proj-a" });
        fn({ type: "knowledge_activity", action: "k1_created", id: "kp-foreign", relPath: "Wiki/other.md", title: "Foreign", tier: "K1", projectCwd: "/proj-other" });
      }
      expect(lc.recentKnowledgeActivities().map((e) => e.proposalId)).toEqual(["kp-w2-1"]);
      expect(lc.recentKnowledgeActivities()[0]?.action).toBe("create");

      // Wave 2 reverted event with `id` removes it cleanly
      for (const fn of listeners) {
        fn({ type: "knowledge_activity", action: "reverted", id: "kp-w2-1", relPath: "Wiki/w2.md", tier: "K1", projectCwd: "/proj-a" });
      }
      expect(lc.recentKnowledgeActivities().length).toBe(0);

      // Re-add one for /proj-a, start slow /proj-a refresh, then switch to /proj-b
      for (const fn of listeners) {
        fn({ type: "knowledge_activity", action: "k2_appended", id: "kp-a2", relPath: "Wiki/a2.md", title: "A2", tier: "K2", projectCwd: "/proj-a" });
      }
      const slowA = lc.refreshActivity();
      cwdSig.set("/proj-b");
      await Promise.resolve();
      // Switching projects clears stale project A knowledge pills
      expect(lc.recentKnowledgeActivities().length).toBe(0);

      await lc.refreshAll();
      expect(lc.activities().map((a) => a.activityId)).toEqual(["act-b"]);
      expect(lc.conflicts().map((c) => c.conflictId)).toEqual(["cf-open"]);

      // Now resolve slow Project A response -> MUST NOT overwrite Project B state!
      resolveProjA([{
        v: 1, activityId: "act-stale-a", createdAt: "2026-12-27T09:00:00Z", layer: "project",
        projectCwd: "/proj-a", riskTier: "L1_AUTO", origin: "auto_chat", action: "add",
        summary: "Stale A", affectedFiles: ["a.md"], archiveIds: [], revisionIds: [1], reversible: true,
      }]);
      await slowA;
      expect(lc.activities().map((a) => a.activityId)).toEqual(["act-b"]);
    } finally {
      lc.dispose();
    }
  });

  test("demoteCoreProfile calls real RPC, refreshes core/memory/activity, propagates errors, and toggleLock matches targetId", async () => {
    let coreItems: CoreProfileItem[] = [
      { id: "cp-1", layer: "project", category: "compute", text: "Run on 10.2.151.153", locked: false, origin: "user_manual", projectCwd: "/research/proj", updatedAt: "2026-12-27T10:00:00Z" },
    ];
    let activityItems: MemoryActivityEntry[] = [
      {
        v: 1, activityId: "act-10", targetId: "cp-1", createdAt: "2026-12-27T10:00:00Z", layer: "core_profile",
        riskTier: "L1_AUTO", origin: "auto_chat", action: "promote_core", summary: "Promoted compute rule",
        affectedFiles: ["core-profile.md"], archiveIds: [], revisionIds: [1], reversible: true,
      },
    ];
    const demotePayloads: unknown[] = [];
    let shouldFail = false;
    let memoryUpsertCalled = false;
    let memoryRefreshCount = 0;

    const fakeClient = {
      memory: {
        upsert: async () => { memoryUpsertCalled = true; },
      },
    } as unknown as DroneClient;

    const baseMock = createMemoryLifecycleClient(null);
    const apiOverride = {
      ...baseMock,
      listCoreProfile: async () => ({ global: [], project: coreItems, maxTotal: 30 }),
      listActivity: async () => activityItems,
      demoteCoreProfile: async (input: { id: string; scope?: "global" | "project"; projectCwd?: string }) => {
        demotePayloads.push(input);
        if (shouldFail) throw new Error("DEMOTE_FAILED: locked rule");
        coreItems = coreItems.filter((i) => i.id !== input.id);
        activityItems = [
          {
            v: 1, activityId: "act-demote-1", targetId: input.id, createdAt: "2026-12-27T10:10:00Z",
            layer: "project", riskTier: "L1_AUTO", origin: "user_manual", action: "demote_core",
            summary: "Demoted cp-1", affectedFiles: ["user_demoted_cp-1.md"], archiveIds: [], revisionIds: [2], reversible: true,
          },
          ...activityItems,
        ];
        return { demoted: true as const, id: input.id, targetPath: "project/user_demoted_cp-1.md" };
      },
    };

    const lc = createAppMemoryLifecycle({ getClient: () => fakeClient, getProjectCwd: () => "/research/proj", apiOverride });
    const wiring = createMemoryLifecycleWiring({
      lifecycle: lc,
      getClient: () => fakeClient,
      getKnowledgeProposals: () => [],
      getReviewingChangeSet: () => false,
      setReviewingChangeSet: () => {},
      getRequestedTab: () => null,
      setRequestedTab: () => {},
      onOpenKnowledgeRoute: () => {},
      onOpenNoteInKnowledge: () => {},
      onRefreshMemory: () => { memoryRefreshCount += 1; },
    });

    try {
      await lc.refreshAll();
      expect(lc.coreProfile().project.length).toBe(1);

      // toggleLock by targetId updates matching activity entry optimistically
      const lockOk = await lc.toggleLock("cp-1", true);
      expect(lockOk).toBe(true);
      expect(lc.activities()[0]?.locked).toBe(true);

      // Success path: calls memory.demoteCoreProfile (not memory.upsert), refreshes core + activity + memory
      await wiring.knowledge.onDemoteCoreProfile(coreItems[0]!);
      expect(memoryUpsertCalled).toBe(false);
      expect(demotePayloads).toEqual([{ id: "cp-1", scope: "project", projectCwd: "/research/proj" }]);
      expect(lc.coreProfile().project.length).toBe(0);
      expect(lc.activities()[0]?.action).toBe("demote_core");
      expect(memoryRefreshCount).toBe(1);

      // Failure path: sets lastError and re-throws without swallowing or triggering memory refresh
      shouldFail = true;
      let caught: Error | null = null;
      try {
        await wiring.knowledge.onDemoteCoreProfile({
          id: "cp-locked", layer: "global", category: "style", text: "Arial 8pt", locked: true, updatedAt: "2026-12-27T10:00:00Z",
        });
      } catch (err) {
        caught = err as Error;
      }
      expect(caught?.message).toContain("DEMOTE_FAILED");
      expect(lc.lastError()).toContain("DEMOTE_FAILED");
      expect(memoryRefreshCount).toBe(1);
    } finally {
      lc.dispose();
    }
  });

  test("Stage 2A regressions: P0-3 archive restore preserves undefined projectCwd, P1-1 splits session vs timeline activity, P1-2 lock resists refresh rebound, P0-2 batch resolve notifies proposals", async () => {
    const listeners = new Set<(event: unknown) => void>();
    const fakeClient = {
      events: {
        subscribe: (fn: (event: unknown) => void) => {
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        },
      },
    } as unknown as DroneClient;

    const restorePayloads: unknown[] = [];
    const listActivityInputs: unknown[] = [];
    const sessionEntry: MemoryActivityEntry = {
      v: 1, activityId: "act-sess-1", targetId: "mem-1", sessionId: "sess-1", createdAt: "2026-12-27T10:00:00Z",
      layer: "project", projectCwd: "/projA", riskTier: "L1_AUTO", origin: "auto_chat", action: "add",
      summary: "Session auto rule", affectedFiles: ["a.md"], archiveIds: [], revisionIds: [1], reversible: true,
    };
    const sleepTidyEntry: MemoryActivityEntry = {
      v: 1, activityId: "act-sleep-1", undoGroupId: "grp-sleep-1", createdAt: "2026-12-27T03:00:00Z",
      layer: "global", riskTier: "L2_AUTO_ARCHIVE", origin: "sleep_tidy", action: "consolidate",
      summary: "Sleep tidy batch", affectedFiles: ["g.md"], archiveIds: [], revisionIds: [2], reversible: true,
    };

    const baseMock = createMemoryLifecycleClient(null);
    const apiOverride = {
      ...baseMock,
      listActivity: async (input?: { sessionId?: string; projectCwd?: string; limit?: number }) => {
        listActivityInputs.push(input);
        if (input?.sessionId) return [sessionEntry];
        return [sleepTidyEntry, sessionEntry];
      },
      restoreArchive: async (input: { archiveId: string; projectCwd?: string }) => {
        restorePayloads.push(input);
        return { id: "restored-1", scope: "global" as const, title: "Global rule", content: "c", updatedAt: Date.now() };
      },
      resolveProposalBatch: async () => ({
        results: [
          { id: "kp-1", ok: true, status: "applied" as const },
          { id: "kp-2", ok: true, status: "rejected" as const },
          { id: "kp-3", ok: false, status: "conflict" as const, code: "CONFLICT" },
        ],
      }),
    };

    const resolvedBatches: unknown[] = [];
    const lc = createAppMemoryLifecycle({
      getClient: () => fakeClient,
      getSessionId: () => "sess-1",
      getProjectCwd: () => "/projA",
      apiOverride,
    });
    const wiring = createMemoryLifecycleWiring({
      lifecycle: lc,
      getClient: () => fakeClient,
      getKnowledgeProposals: () => [],
      getReviewingChangeSet: () => false,
      setReviewingChangeSet: () => {},
      getRequestedTab: () => null,
      setRequestedTab: () => {},
      onOpenKnowledgeRoute: () => {},
      onOpenNoteInKnowledge: () => {},
      onKnowledgeProposalsResolved: (resolved) => { resolvedBatches.push(resolved); },
    });

    try {
      await lc.refreshAll();

      // P1-1: conversation gets session-scoped activities, memory timeline gets full global+project (no sessionId) including sleep_tidy
      expect(wiring.conversation.getMemoryActivities().map((a) => a.activityId)).toEqual(["act-sess-1"]);
      expect(wiring.knowledge.getActivities().map((a) => a.activityId)).toEqual(["act-sleep-1", "act-sess-1"]);
      expect(listActivityInputs.some((i) => (i as { sessionId?: string })?.sessionId === "sess-1")).toBe(true);
      expect(listActivityInputs.some((i) => (i as { sessionId?: string })?.sessionId === undefined)).toBe(true);

      // P0-3: restoring a global archive (projectCwd: undefined) while active project is /projA passes projectCwd: undefined
      await wiring.knowledge.onRestoreArchive("arc-global-1", undefined);
      expect(restorePayloads).toEqual([{ archiveId: "arc-global-1", projectCwd: undefined }]);

      // P1-2: locking an auto-captured memory does not rebound when memory_ledger_changed triggers refreshActivity() with undefined locked
      const lockedOk = await lc.toggleLock("mem-1", true);
      expect(lockedOk).toBe(true);
      expect(lc.activities()[0]?.locked).toBe(true);
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 9, scope: "project", deltaSummary: "lock mem-1" });
      }
      await lc.refreshActivity();
      expect(lc.activities()[0]?.locked).toBe(true);
      // Clicking again unlocks cleanly
      const unlockedOk = await lc.toggleLock("mem-1", false);
      expect(unlockedOk).toBe(true);
      await lc.refreshActivity();
      expect(lc.activities()[0]?.locked).toBe(false);

      // P0-2: batch resolve passes succeeded IDs and statuses to onKnowledgeProposalsResolved
      await wiring.knowledge.onResolveKnowledgeProposalBatch([
        { id: "kp-1", proposalHash: "h1", decision: "accept" },
        { id: "kp-2", proposalHash: "h2", decision: "reject" },
        { id: "kp-3", proposalHash: "h3", decision: "accept" },
      ]);
      expect(resolvedBatches).toEqual([
        [{ id: "kp-1", status: "applied" }, { id: "kp-2", status: "rejected" }],
      ]);

      // Policy wiring shares live policy state between Settings and SharedMemoryPane
      expect(wiring.knowledge.getMemoryPolicy()).toBe("auto_reversible");
      await wiring.knowledge.onChangeMemoryPolicy("strict_approval");
      expect(wiring.knowledge.getMemoryPolicy()).toBe("strict_approval");
    } finally {
      lc.dispose();
    }
  });

  test("Item #650 polish: debounces rapid memory_ledger_changed events (3->1) and runs targeted shard refreshes without timer leaks", async () => {
    expect(selectRefreshShardsForLedgerEvent({ reason: "toggle_lock", deltaSummary: "lock mem-1" })).toEqual(["core", "activity", "timeline"]);
    expect(selectRefreshShardsForLedgerEvent({ reason: "policy_changed", deltaSummary: "policy" })).toEqual(["policy"]);
    // Stage 3 P0-B: Chinese conflict/locked-rule summaries under scope=core_profile must refresh conflicts; demote/core_profile must refresh archive
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "检测到记忆冲突：图表字体" })).toEqual(["conflicts", "core", "activity", "timeline"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "触碰已加锁铁律：单细胞分析" })).toEqual(["conflicts", "core", "activity", "timeline"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "已降级核心画像：算力规则" })).toEqual(["core", "activity", "timeline", "archive"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "global", deltaSummary: "归档 2 条过期记忆" })).toEqual(["archive", "activity", "timeline"]);
    // Counterexample regressions: rule text mentioning "policy" or "lock " must not hijack conflict/core_profile routing
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "检测到记忆冲突：data sharing policy" })).toEqual(["conflicts", "core", "activity", "timeline"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "触碰已加锁铁律：lock file format" })).toEqual(["conflicts", "core", "activity", "timeline"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "已降级核心画像：retry policy" })).toEqual(["core", "activity", "timeline", "archive"]);
    expect(selectRefreshShardsForLedgerEvent({ scope: "core_profile", deltaSummary: "冲突已解决并归档旧规则" })).toEqual(["conflicts", "core", "activity", "timeline", "archive"]);

    const listeners = new Set<(event: unknown) => void>();
    const fakeClient = {
      events: {
        subscribe: (fn: (event: unknown) => void) => {
          listeners.add(fn);
          return () => { listeners.delete(fn); };
        },
      },
    } as unknown as DroneClient;

    const counts = { core: 0, activity: 0, archive: 0, conflicts: 0, policy: 0 };
    const baseMock = createMemoryLifecycleClient(null);
    const apiOverride = {
      ...baseMock,
      listCoreProfile: async () => { counts.core += 1; return baseMock.listCoreProfile(); },
      listActivity: async (input?: { sessionId?: string }) => { counts.activity += 1; return baseMock.listActivity(input); },
      listArchive: async () => { counts.archive += 1; return baseMock.listArchive(); },
      listConflicts: async () => { counts.conflicts += 1; return baseMock.listConflicts(); },
      getPolicy: async () => { counts.policy += 1; return baseMock.getPolicy(); },
    };

    const lc = createAppMemoryLifecycle({
      getClient: () => fakeClient,
      debounceMs: 40,
      apiOverride,
    });

    try {
      // 3 rapid toggle_lock events within debounce window -> coalesced into 1 targeted refresh (no archive/policy/conflicts)
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 1, scope: "project", reason: "toggle_lock", deltaSummary: "lock m1" });
        fn({ type: "memory_ledger_changed", version: 2, scope: "project", reason: "toggle_lock", deltaSummary: "lock m2" });
        fn({ type: "memory_ledger_changed", version: 3, scope: "project", reason: "toggle_lock", deltaSummary: "lock m3" });
      }
      expect(lc.ledgerVersion()).toBe(3);
      expect(counts.core).toBe(0);

      await new Promise((r) => setTimeout(r, 80));
      expect(counts.core).toBe(1);
      expect(counts.activity).toBe(2); // 1 session + 1 timeline
      expect(counts.archive).toBe(0);
      expect(counts.conflicts).toBe(0);
      expect(counts.policy).toBe(0);

      // policy_changed event only refreshes policy
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 4, scope: "global", reason: "policy_changed", deltaSummary: "policy strict_approval" });
      }
      await new Promise((r) => setTimeout(r, 80));
      expect(counts.policy).toBe(1);
      expect(counts.core).toBe(1);
      expect(counts.archive).toBe(0);

      // Live Chinese core_profile conflict & demote events refresh conflicts and archive shards
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 5, scope: "core_profile", deltaSummary: "触碰已加锁铁律：data policy" });
      }
      await new Promise((r) => setTimeout(r, 80));
      expect(counts.conflicts).toBe(1);
      expect(counts.core).toBe(2);

      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 6, scope: "core_profile", deltaSummary: "已降级核心画像：算力规则" });
      }
      await new Promise((r) => setTimeout(r, 80));
      expect(counts.archive).toBe(1);

      // demoteCoreProfile action directly refreshes archive as well
      await lc.demoteCoreProfile({ id: "cp-1", scope: "global" });
      expect(counts.archive).toBe(2);

      // Dispose cancels pending timer cleanly (no post-dispose calls)
      for (const fn of listeners) {
        fn({ type: "memory_ledger_changed", version: 7, scope: "global", deltaSummary: "auto_capture" });
      }
      lc.dispose();
      await new Promise((r) => setTimeout(r, 80));
      expect(counts.core).toBe(4);
      expect(counts.archive).toBe(2);
    } finally {
      lc.dispose();
    }
  });
});
