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
});
