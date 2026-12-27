import { signal } from "nsh";
import { describe, expect, test } from "nsh/test";
import { createMemoryLifecycleClient, type MemoryActivityEntry, type MemoryConflictItem } from "../client/memory-lifecycle-client";
import type { DroneClient } from "../client/types";
import { createAppMemoryLifecycle } from "./use-app-memory-lifecycle";

describe("Item #650 W3-A memory-lifecycle-client & use-app-memory-lifecycle", () => {
  test("createMemoryLifecycleClient dispatches all 14 RPC methods and falls back cleanly in mock mode", async () => {
    const calls: string[] = [];
    const rpcApi = createMemoryLifecycleClient(async <T,>(method: string, args: unknown[]): Promise<T> => {
      calls.push(`${method}:${args.length}`);
      return {} as T;
    });

    await rpcApi.listCoreProfile({ projectCwd: "/p" });
    await rpcApi.upsertCoreProfile({ layer: "global", category: "style", text: "Arial 8pt", locked: true });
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
});
