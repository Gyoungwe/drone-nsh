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
import { mapServerRecentAccepted } from "./memory-inspector-sync";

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
});
