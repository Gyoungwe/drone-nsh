import { createMockFixtureDriver, type BreakUiDatasetMode } from "../../../mocks";
import { effect, host, mount, signal, View } from "nsh";
import { createDroneClient, type KnowledgeProposal, type MemoryProposal, type ModelInfo, type ProjectSpace, type SessionSummary } from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { V2Button } from "../../../../src/primitives";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { MobileAppShell } from "../../../../src/screens/mobile/MobileAppShell";
import { MobilePreviewModal } from "../../../../src/screens/mobile/MobilePreviewModal";

applyDroneTheme();
setLanguage("zh");

function MobileIphone16ProHarness() {
  const mode = (host.params?.mode as "shell" | "preview" | undefined) ?? "shell";
  const withHiddenEntries = Boolean(host.params?.withHiddenEntries);
  const datasetMode = host.params?.dataset as BreakUiDatasetMode | undefined;
  const rawClient = createMockFixtureDriver({ streamChunkDelayMs: 5, datasetMode });
  const client = withHiddenEntries
    ? {
        ...rawClient,
        workspace: {
          ...rawClient.workspace,
          async listFiles(cwd: string, subPath?: string) {
            const base = await rawClient.workspace.listFiles(cwd, subPath);
            if (!subPath) {
              return [
                ...base,
                { path: `${cwd}/.git`, name: ".git", kind: "dir" as const },
                { path: `${cwd}/node_modules`, name: "node_modules", kind: "dir" as const },
                { path: `${cwd}/.DS_Store`, name: ".DS_Store", kind: "file" as const, size: 4096 },
              ];
            }
            return base;
          },
        },
        knowledge: {
          ...rawClient.knowledge,
          async tree() {
            const base = await rawClient.knowledge.tree();
            return [
              ...base,
              {
                id: "kn-obsidian",
                path: ".obsidian",
                title: ".obsidian",
                kind: "folder" as const,
                children: [
                  {
                    id: "kn-obsidian-app",
                    path: ".obsidian/app.json",
                    title: "app.json",
                    kind: "note" as const,
                  },
                ],
              },
              {
                id: "kn-trash",
                path: ".trash",
                title: ".trash",
                kind: "folder" as const,
                children: [],
              },
            ];
          },
        },
      }
    : rawClient;

  const sessions = signal<SessionSummary[]>([]);
  const projects = signal<ProjectSpace[]>([]);
  const models = signal<ModelInfo[]>([]);
  const activeSessionId = signal<string | null>(null);
  const activeCwd = signal<string>("/research/lung-gut-atlas");
  const selectedModelId = signal<string>("anthropic/claude-opus-4-6");
  const memoryProposals = signal<MemoryProposal[]>([]);
  const knowledgeProposals = signal<KnowledgeProposal[]>([]);
  const previewOpen = signal(false);

  effect(() => {
    void client.connect().then(async () => {
      const [sessList, projList, modelList, memProps, knowProps] = await Promise.all([
        client.sessions.list(),
        client.ops.listProjects(),
        client.settings.listModels(),
        client.memory ? client.memory.listProposals() : Promise.resolve([]),
        client.knowledge.listProposals(),
      ]);
      sessions.set(sessList);
      projects.set(projList);
      models.set(modelList);
      memoryProposals.set(memProps);
      knowledgeProposals.set(knowProps);
      const first = sessList.find((s) => !s.archived) ?? null;
      if (first) {
        activeSessionId.set(first.id);
        activeCwd.set(first.cwd);
      }
    });
    return () => client.disconnect();
  });

  const handleSelectSession = (sid: string) => {
    activeSessionId.set(sid);
    const found = sessions().find((s) => s.id === sid);
    if (found) activeCwd.set(found.cwd);
  };

  const handleNewSession = async (cwd?: string) => {
    const targetCwd = cwd ?? activeCwd();
    const created = await client.sessions.create({ cwd: targetCwd });
    sessions.update((prev) => [created, ...prev]);
    activeSessionId.set(created.id);
    activeCwd.set(created.cwd);
    return created;
  };

  const handleResolveMemoryProposal = async (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
  ) => {
    if (client.memory) {
      await client.memory.resolveProposal(id, action, activeCwd());
    }
    memoryProposals.update((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, status: action === "dismiss" ? "dismissed" : "accepted" }
          : p,
      ),
    );
  };

  const handleResolveKnowledgeProposal = async (
    id: string,
    decision: "accept" | "reject",
  ) => {
    await client.knowledge.resolveProposal(id, decision);
    knowledgeProposals.update((prev) =>
      prev.map((p) =>
        p.id === id
          ? { ...p, status: decision === "accept" ? "applied" : "rejected" }
          : p,
      ),
    );
  };

  if (mode === "preview") {
    return (
      <View
        testID="mobile-preview-harness"
        style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas, padding: 24 }}
      >
        <V2Button
          testID="open-iphone16pro-preview"
          variant="primary"
          size="md"
          onPress={() => previewOpen.set(true)}
        >
          打开 iPhone 16 Pro 手机端预览 (393×852)
        </V2Button>
        <MobilePreviewModal
          open={previewOpen()}
          onClose={() => previewOpen.set(false)}
          client={client}
          sessions={sessions()}
          projects={projects()}
          activeSessionId={activeSessionId()}
          activeCwd={activeCwd()}
          models={models()}
          selectedModelId={selectedModelId()}
          memoryProposals={memoryProposals()}
          knowledgeProposals={knowledgeProposals()}
          onSelectSession={handleSelectSession}
          onNewSession={() => handleNewSession()}
          onNewSessionInProject={(cwd) => handleNewSession(cwd)}
          onSelectModel={(ref) => selectedModelId.set(ref)}
          onResolveMemoryProposal={handleResolveMemoryProposal}
          onResolveKnowledgeProposal={handleResolveKnowledgeProposal}
        />
      </View>
    );
  }

  return (
    <MobileAppShell
      testID="mobile-app-shell"
      client={client}
      sessions={sessions()}
      projects={projects()}
      activeSessionId={activeSessionId()}
      activeCwd={activeCwd()}
      models={models()}
      selectedModelId={selectedModelId()}
      memoryProposals={memoryProposals()}
      knowledgeProposals={knowledgeProposals()}
      onSelectSession={handleSelectSession}
      onNewSession={() => handleNewSession()}
      onNewSessionInProject={(cwd) => handleNewSession(cwd)}
      onSelectModel={(ref) => selectedModelId.set(ref)}
      onResolveMemoryProposal={handleResolveMemoryProposal}
      onResolveKnowledgeProposal={handleResolveKnowledgeProposal}
    />
  );
}

mount(() => <MobileIphone16ProHarness />);
