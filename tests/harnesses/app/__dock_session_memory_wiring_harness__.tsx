import { mount, signal, View } from "nsh";
import { createDockPanelRenderer, type DockPanelRendererDeps } from "../../../src/app/DockPanelRegistry";
import { createMemoryLifecycleWiring } from "../../../src/app/memory-lifecycle-wiring";
import { createAppMemoryLifecycle } from "../../../src/app/use-app-memory-lifecycle";
import type { DroneAppController } from "../../../src/app/use-drone-app";
import { createMemoryLifecycleClient, type MemoryActivityEntry } from "../../../src/client/memory-lifecycle-client";
import type { KnowledgeProposal } from "../../../src/client/types";
import { createMockFixtureDriver } from "../../mocks";

function DockSessionMemoryWiringHarness() {
  const client = createMockFixtureDriver();
  const activities: MemoryActivityEntry[] = [{
    v: 1, activityId: "act-dock-1", targetId: "mem-dock-1", sessionId: "sess-dock-1",
    createdAt: "2026-12-27T10:00:00Z", layer: "project", projectCwd: "/research/proj",
    riskTier: "L1_AUTO", origin: "auto_chat", action: "add",
    summary: "Dock 主路径自动记住偏好", affectedFiles: ["a.md"], archiveIds: [], revisionIds: [1], reversible: true,
  }];
  const k3Proposals: KnowledgeProposal[] = [{
    id: "kp-dock-k3", proposalHash: "h1", title: "K3 Note", targetPath: "Wiki/k3.md",
    summary: "rewrite", kind: "update", createdAt: "2026-12-27T10:00:00Z", status: "pending",
  }];

  const baseMock = createMemoryLifecycleClient(null);
  const lc = createAppMemoryLifecycle({
    getClient: () => client,
    getSessionId: () => "sess-dock-1",
    getProjectCwd: () => "/research/proj",
    apiOverride: { ...baseMock, listActivity: async () => activities },
  });
  void lc.refreshAll();

  const memoryWiring = createMemoryLifecycleWiring({
    lifecycle: lc,
    getClient: () => client,
    getKnowledgeProposals: () => k3Proposals,
    getReviewingChangeSet: () => false,
    setReviewingChangeSet: () => {},
    getRequestedTab: () => null,
    setRequestedTab: () => {},
    onOpenKnowledgeRoute: () => {},
    onOpenNoteInKnowledge: () => {},
  });

  const fakeApp = {
    client: signal(client),
    sessions: signal([{ id: "sess-dock-1", title: "Dock Session", cwd: "/research/proj", updatedAt: Date.now() }]),
    projects: signal([{ id: "p1", name: "Proj", cwd: "/research/proj", archived: false }]),
    activeCwd: signal("/research/proj"),
    displayCwd: (p: string) => p,
    focusedSessionId: signal("sess-dock-1"),
    activeSessionId: signal("sess-dock-1"),
    focusSession: () => {},
    openInspectorTab: () => {},
    hosts: signal([]),
    optimisticEntry: () => undefined,
    retryOptimisticSession: () => {},
    workspaceFiles: signal([]),
    activeBot: signal("bee"),
    models: signal([]),
    selectedModelId: signal(""),
    selectModel: () => {},
    forkFromMessage: async () => {},
    openAttachmentPreview: () => {},
    syncContextUsage: () => {},
    syncSessionTodos: () => {},
    memoryLifecycle: lc,
  } as unknown as DroneAppController;

  const fakeLinkage = { pendingQuote: signal(null) } as unknown as DockPanelRendererDeps["linkage"];
  const renderer = createDockPanelRenderer({
    app: fakeApp,
    linkage: fakeLinkage,
    memoryWiring,
    stageWidth: () => 960,
    literatureRevision: () => 0,
    pendingProposalsCount: () => 1,
    onRevealSession: () => {},
    onOpenNoteInKnowledge: () => {},
    onBumpLiteratureRevision: () => {},
  });

  return (
    <View testID="dock-session-memory-wiring-harness" style={{ flex: 1 }}>
      {renderer("session:sess-dock-1", { windowId: "main" })}
    </View>
  );
}

mount(() => <DockSessionMemoryWiringHarness />);
