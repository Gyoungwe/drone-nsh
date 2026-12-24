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
  const withRichToolMessage = Boolean(host.params?.withRichToolMessage);
  const failFirstGetSession = host.params?.failFirstGetSession as string | undefined;
  const datasetMode = host.params?.dataset as BreakUiDatasetMode | undefined;
  const rawClient = createMockFixtureDriver({ streamChunkDelayMs: 5, datasetMode });
  let failedOnce = false;
  const client = {
    ...rawClient,
    sessions: {
      ...rawClient.sessions,
      async get(sid: string) {
        if (failFirstGetSession && sid === failFirstGetSession && !failedOnce) {
          failedOnce = true;
          throw new Error("Simulated network timeout");
        }
        const detail = await rawClient.sessions.get(sid);
        if (withRichToolMessage && sid === "sess-virome-02") {
          return {
            ...detail,
            messages: [
              {
                id: "m-tool-user",
                role: "user" as const,
                content: "运行 CheckV 质量评估",
                createdAt: 1_765_490_000_000,
              },
              {
                id: "m-tool-only",
                role: "assistant" as const,
                content: "",
                createdAt: 1_765_490_001_000,
                processSteps: [
                  { id: "ps-checkv", kind: "tool" as const, label: "运行 CheckV (contigs.fa)", status: "done" as const },
                ],
              },
            ],
          };
        }
        return detail;
      },
    },
    ...(withHiddenEntries
      ? {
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
      : {}),
  };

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

  const desktopSelectCalls = signal(0);
  const desktopNewCalls = signal(0);

  const handleSelectSession = (sid: string) => {
    desktopSelectCalls.update((n) => n + 1);
    activeSessionId.set(sid);
    const found = sessions().find((s) => s.id === sid);
    if (found) activeCwd.set(found.cwd);
  };

  const handleNewSession = async (cwd?: string) => {
    desktopNewCalls.update((n) => n + 1);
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
        style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas, padding: 24, gap: 8 }}
      >
        <View testID="desktop-state-probe" style={{ flexDirection: "row", gap: 8 }}>
          <V2Button
            testID="open-iphone16pro-preview"
            variant="primary"
            size="md"
            onPress={() => previewOpen.set(true)}
          >
            {`打开预览|desktop:${activeSessionId() ?? "none"}|sel:${desktopSelectCalls()}|new:${desktopNewCalls()}`}
          </V2Button>
          <V2Button
            testID="desktop-rename-virome"
            variant="secondary"
            size="sm"
            onPress={() =>
              sessions.update((prev) =>
                prev.map((s) =>
                  s.id === "sess-virome-02" ? { ...s, title: "桌面重命名后的病毒组会话" } : s,
                ),
              )
            }
          >
            重命名桌面会话
          </V2Button>
        </View>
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
