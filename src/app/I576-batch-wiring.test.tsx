import { describe, expect, test } from "nsh/test";
import { signal } from "nsh";
import type { ChatMessage, DroneClient, MemoryProposal, RecentAcceptedMemory } from "../client";
import type { DeliveredArtifact } from "../client/protocol.generated";
import { StreamDeltaBatcher } from "../screens/conversation/stream-buffer";
import { createTurnActions } from "../screens/conversation/conversation-turn-actions";
import { createConversationState } from "../screens/conversation/conversation-state";
import { createMockFixtureDriver } from "../../tests/mocks";
import {
  publishSessionRecentArtifacts,
  resetSessionRecentArtifacts,
  sessionRecentArtifactsFor,
} from "./i576-inspector-wiring";
import { createMemoryInspectorSync, mapServerRecentAccepted } from "./memory-inspector-sync";
import { mergeSessionMessages } from "./session-message-lru";
import { computeTurnDeliverablesByMessageId } from "../screens/conversation/turn-deliverables";

describe("I576 batch thin wirings", () => {
  test("forwards stream_delta.deliverables through StreamDeltaBatcher onto assistant message tail", () => {
    const client = createMockFixtureDriver();
    const props = { sessionId: "s-deliv", client, active: true };
    const state = createConversationState(props);
    const turn = createTurnActions(props, state);

    const artifact: DeliveredArtifact = {
      path: "reports/03_课题设计.md",
      kind: "report",
      title: "课题设计方案",
      source: "deliver_files",
      exists: true,
      primary: true,
    };

    const batcher = new StreamDeltaBatcher({
      flushIntervalMs: 50,
      onFlush: (flushed) => turn.applyFlushedBatch(flushed),
    });

    batcher.push({
      sessionId: "s-deliv",
      messageId: "m-a1",
      delta: "已完成课题设计文档。",
    });
    batcher.push({
      sessionId: "s-deliv",
      messageId: "m-a1",
      delta: "",
      deliverables: [artifact],
      done: true,
    });
    batcher.dispose();

    const rows = state.messages();
    expect(rows.length).toBe(1);
    expect(rows[0]!.id).toBe("m-a1");
    expect(rows[0]!.deliverables?.length).toBe(1);
    expect(rows[0]!.deliverables![0]!.path).toBe("reports/03_课题设计.md");
  });

  test("publishes and reads deduplicated session recentArtifacts reactively", () => {
    resetSessionRecentArtifacts();
    const messages: ChatMessage[] = [
      { id: "u1", role: "user", content: "生成报告", createdAt: 1 },
      {
        id: "a1",
        role: "assistant",
        content: "已生成",
        createdAt: 2,
        deliverables: [
          { path: "reports/03_课题设计.md", title: "课题设计", kind: "report", source: "deliver_files", exists: true, primary: true },
          { path: "figures/umap.png", title: "UMAP", kind: "figure", source: "deliver_files", exists: true, primary: true },
        ],
      },
    ];
    publishSessionRecentArtifacts("sess-pub-1", messages, "/proj/lung");
    const entries = sessionRecentArtifactsFor("sess-pub-1", undefined, "/proj/lung");
    expect(entries.length).toBe(2);
    expect(entries[0]!.name).toBe("03_课题设计.md");
    expect(sessionRecentArtifactsFor("sess-other")).toEqual([]);
    resetSessionRecentArtifacts();
  });

  test("maps host RecentAcceptedMemory records preserving layer/session/project isolation", () => {
    const serverRows: RecentAcceptedMemory[] = [
      {
        id: "rec-1",
        title: "优先采用 scVI 去批次",
        layer: "project",
        file: ".drone/memory/methods.md",
        projectCwd: "/proj/lung",
        sessionId: "sess-A",
        source: "proposal",
        acceptedAt: 1700000100,
      },
      {
        id: "rec-2",
        title: "所有图注使用中文",
        layer: "global",
        sessionId: "sess-A",
        source: "proposal",
        acceptedAt: 1700000200,
      },
    ];
    const mapped = mapServerRecentAccepted(serverRows);
    expect(mapped.length).toBe(2);
    expect(mapped[0]!.scope).toBe("project");
    expect(mapped[0]!.sessionId).toBe("sess-A");
    expect(mapped[0]!.projectCwd).toBe("/proj/lung");
    expect(mapped[1]!.scope).toBe("global");
    expect(mapped[1]!.updatedAt).toBe(1700000200);
  });

  test("wires expectedSessionId through resolveMemoryProposal options", async () => {
    const calls: Array<{ id: string; action: string; opts: unknown }> = [];
    const mockProposal: MemoryProposal = {
      id: "mp-1",
      title: "Use Harmony",
      summary: "Prefer Harmony for quick baseline",
      suggestedScope: "project",
      sourcePath: "sess-A",
      sourceSessionId: "sess-A",
      sourceProjectCwd: "/proj/lung",
      status: "pending",
    };
    const fakeClient = {
      ...createMockFixtureDriver(),
      memory: {
        list: async () => [],
        upsert: async (x: any) => ({ ...x, id: "m1", updatedAt: 1 }),
        remove: async () => {},
        listProposals: async () => [mockProposal],
        resolveProposal: async (id: string, action: string, opts: unknown) => {
          calls.push({ id, action, opts });
          return { id: "m-created", scope: "project", title: "Use Harmony", content: "Prefer Harmony", projectCwd: "/proj/lung", updatedAt: 2 };
        },
      },
    } as unknown as DroneClient;

    const { createAppKnowledgeInspector } = await import("./use-app-knowledge-inspector");
    const proposals = signal<MemoryProposal[]>([mockProposal]);
    const state: any = {
      client: signal(fakeClient),
      memoryProposals: proposals,
      memoryItems: signal([]),
      knowledgeProposals: signal([]),
      proposalError: signal(null),
      activeCwd: signal("/proj/lung"),
      memoryRevision: signal(0),
      route: signal("conversation"),
      previewArtifact: signal(null),
      customInspector: signal(null),
      inspectorOpen: signal(true),
      botDocClosingBlocked: () => false,
    };
    const sync: any = { bumpMemoryProposalsSeq: () => {} };
    const inspector = createAppKnowledgeInspector(state, sync);

    // Cross-session attempt must be blocked before RPC
    const blocked = await inspector.resolveMemoryProposal("mp-1", "accept_project", { expectedSessionId: "sess-B" });
    expect(blocked).toBe(false);
    expect(calls.length).toBe(0);

    // Matching session succeeds and forwards expectedSessionId to host RPC
    const ok = await inspector.resolveMemoryProposal("mp-1", "accept_project", { expectedSessionId: "sess-A" });
    expect(ok).toBe(true);
    expect(calls.length).toBe(1);
    expect((calls[0]!.opts as { expectedSessionId?: string }).expectedSessionId).toBe("sess-A");
    expect(inspector.getSessionAcceptedIds("sess-A")).toContain("m-created");
  });

  test("guards memory-inspector-sync against late listRecentAccepted overwrite and cross-session error leaks", async () => {
    let resolveSlowA!: (rows: RecentAcceptedMemory[]) => void;
    let rejectProposalA!: (err: Error) => void;
    const fakeClient = {
      ...createMockFixtureDriver(),
      memory: {
        list: async () => [],
        upsert: async (x: any) => ({ ...x, id: "m1", updatedAt: 1 }),
        remove: async () => {},
        listProposals: async () => [],
        listRecentAccepted: () => new Promise<RecentAcceptedMemory[]>((res) => { resolveSlowA = res; }),
        resolveProposal: () => new Promise((_, rej) => { rejectProposalA = rej; }),
      },
    } as unknown as DroneClient;

    const state: any = {
      client: signal(fakeClient),
      connectionState: signal("connected"),
      activeSessionId: signal<string | null>("sess-A"),
      focusedSessionId: signal<string | null>("sess-A"),
      activeCwd: signal("/proj/lung"),
      route: signal("conversation"),
      memoryRevision: signal(0),
      memoryProposals: signal<MemoryProposal[]>([
        { id: "mp-late", title: "T", summary: "S", suggestedScope: "project", sourcePath: "sess-A", sourceSessionId: "sess-A", sourceProjectCwd: "/proj/lung", status: "pending" },
      ]),
      memoryItems: signal([]),
      knowledgeProposals: signal([]),
      proposalError: signal<string | null>(null),
      previewArtifact: signal(null),
      customInspector: signal(null),
      inspectorOpen: signal(true),
      botDocClosingBlocked: () => false,
    };
    const sync: any = { refreshMemoryProposals: () => Promise.resolve(), bumpMemoryProposalsSeq: () => {} };
    const { createAppKnowledgeInspector } = await import("./use-app-knowledge-inspector");
    const inspector = createAppKnowledgeInspector(state, sync);
    const memSync = createMemoryInspectorSync({
      state,
      sync,
      getSessionAcceptedIds: inspector.getSessionAcceptedIds,
      resolveMemoryProposal: inspector.resolveMemoryProposal,
    });

    // Switch away to no-session while sess-A's listRecentAccepted is still in flight
    state.focusedSessionId.set(null);
    state.activeSessionId.set(null);
    resolveSlowA([{ id: "rec-stale", title: "Stale A", layer: "project", projectCwd: "/proj/lung", sessionId: "sess-A", source: "proposal", acceptedAt: 1 }]);
    await new Promise((r) => setTimeout(r, 10));
    expect(memSync.recentAcceptedMemories()).toEqual([]);

    // Start proposal resolve in sess-A, switch to sess-B, then reject -> must not leak error into sess-B
    state.focusedSessionId.set("sess-A");
    state.activeSessionId.set("sess-A");
    const pendingResolve = inspector.resolveMemoryProposal("mp-late", "accept_project", { expectedSessionId: "sess-A" });
    state.focusedSessionId.set("sess-B");
    state.activeSessionId.set("sess-B");
    rejectProposalA(new Error("permission denied"));
    expect(await pendingResolve).toBe(false);
    expect(state.proposalError()).toBeNull();
  });

  test("preserves live streaming deliverables in mergeSessionMessages and hardens turn-deliverables path safety & primary promotion", () => {
    const liveArt: DeliveredArtifact = { path: "reports/live.md", title: "Live", kind: "report", source: "deliver_files", exists: true, primary: true };
    const merged = mergeSessionMessages(
      [{ id: "a1", role: "assistant", content: "streaming...", createdAt: 1, deliverables: [liveArt] }],
      [{ id: "a1", role: "assistant", content: "stream", createdAt: 1 }],
      "a1",
    );
    expect(merged[0]!.deliverables?.map((d) => d.path)).toEqual(["reports/live.md"]);

    const byId = computeTurnDeliverablesByMessageId(
      [
        { id: "u1", role: "user", content: "go", createdAt: 1 },
        {
          id: "a1",
          role: "assistant",
          content: "step 1",
          createdAt: 2,
          deliverables: [
            { path: "/proj/../../../etc/passwd.txt", title: "bad", source: "deliver_files", exists: true },
            { path: "\\\\evil.com\\share\\leak.md", title: "unc", source: "deliver_files", exists: true },
            { path: "reports/final.md", title: "final.md", kind: "document", source: "deliver_files", exists: true },
          ],
        },
        {
          id: "a2",
          role: "assistant",
          content: "done",
          createdAt: 3,
          deliverables: [
            { path: "reports/final.md", title: "final.md", kind: "document", source: "deliver_files", exists: true, primary: true },
          ],
        },
      ],
      "/proj",
    );
    const tail = byId.get("a2")!;
    expect(tail.map((x) => x.path)).toEqual(["reports/final.md"]);
    expect(tail[0]!.primary).toBe(true);
  });

  test("blocks late session proposal errors leaking to knowledge route and stale refreshMemoryProposals during disconnect", async () => {
    let rejectPropA!: (err: Error) => void;
    const listResolvers: Array<(rows: MemoryProposal[]) => void> = [];
    const fakeClient = {
      ...createMockFixtureDriver(),
      memory: {
        list: async () => [],
        upsert: async (x: any) => ({ ...x, id: "m1", updatedAt: 1 }),
        remove: async () => {},
        listProposals: () => new Promise<MemoryProposal[]>((res) => { listResolvers.push(res); }),
        listRecentAccepted: async () => [],
        resolveProposal: () => new Promise((_, rej) => { rejectPropA = rej; }),
      },
    } as unknown as DroneClient;

    const state: any = {
      defaultConfig: { kind: "custom", client: fakeClient },
      client: signal(fakeClient),
      connectionState: signal("connected"),
      backendIssue: signal(null),
      trustRequests: signal([]),
      route: signal("conversation"),
      sessions: signal([]),
      projects: signal([]),
      hosts: signal([]),
      jobs: signal([]),
      activeSessionId: signal<string | null>("sess-A"),
      focusedSessionId: signal<string | null>("sess-A"),
      activeCwd: signal("/proj-A"),
      memoryRevision: signal(0),
      memoryProposals: signal<MemoryProposal[]>([
        { id: "mp-k", title: "T", summary: "S", suggestedScope: "project", sourcePath: "sess-A", sourceSessionId: "sess-A", sourceProjectCwd: "/proj-A", status: "pending" },
      ]),
      memoryItems: signal([]),
      knowledgeProposals: signal([]),
      proposalError: signal<string | null>(null),
      previewArtifact: signal(null),
      customInspector: signal(null),
      inspectorOpen: signal(true),
      botDocClosingBlocked: () => false,
      getAssistanceRevision: () => 0,
    };
    const { createAppClientSync } = await import("./use-app-client-sync");
    const { createAppKnowledgeInspector } = await import("./use-app-knowledge-inspector");
    const sync = createAppClientSync(state);
    const inspector = createAppKnowledgeInspector(state, sync);
    createMemoryInspectorSync({
      state,
      sync,
      getSessionAcceptedIds: inspector.getSessionAcceptedIds,
      resolveMemoryProposal: inspector.resolveMemoryProposal,
    });
    try {
      // 2.1: Switch to knowledge route (focusedSessionId=null, activeSessionId still "sess-A") before reject -> must NOT leak error
      const pending = inspector.resolveMemoryProposal("mp-k", "accept_project", { expectedSessionId: "sess-A" });
      state.route.set("knowledge");
      state.focusedSessionId.set(null);
      rejectPropA(new Error("permission denied"));
      expect(await pending).toBe(false);
      expect(state.proposalError()).toBeNull();

      // 2.2: Start refreshMemoryProposals in sess-A/proj-A, disconnect, switch to sess-B/proj-B, reconnect -> stale A response discarded
      state.route.set("conversation");
      state.activeSessionId.set("sess-A");
      state.focusedSessionId.set("sess-A");
      state.memoryProposals.set([]);
      const slowRefresh = sync.refreshMemoryProposals(fakeClient);
      const resolveSlowPropsA = listResolvers[listResolvers.length - 1]!;
      state.connectionState.set("disconnected");
      state.activeSessionId.set("sess-B");
      state.focusedSessionId.set("sess-B");
      state.activeCwd.set("/proj-B");
      state.connectionState.set("connected");
      resolveSlowPropsA([
        { id: "mp-stale-A", title: "Stale A", summary: "S", suggestedScope: "project", sourcePath: "sess-A", sourceSessionId: "sess-A", sourceProjectCwd: "/proj-A", status: "pending" },
      ]);
      await slowRefresh;
      expect(state.memoryProposals()).toEqual([]);

      // Also verify direct disconnected check even without seq bump
      const slowRefresh2 = sync.refreshMemoryProposals(fakeClient);
      const resolveSlowProps2 = listResolvers[listResolvers.length - 1]!;
      state.connectionState.set("disconnected");
      resolveSlowProps2([
        { id: "mp-stale-disconn", title: "Stale", summary: "S", suggestedScope: "project", sourcePath: "sess-B", sourceSessionId: "sess-B", sourceProjectCwd: "/proj-B", status: "pending" },
      ]);
      await slowRefresh2;
      expect(state.memoryProposals()).toEqual([]);
      for (const res of listResolvers) res([]);
    } finally {
      sync.dispose();
    }
  });
});
