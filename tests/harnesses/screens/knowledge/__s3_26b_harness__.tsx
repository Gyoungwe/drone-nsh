import { mockAppConfig } from "../../../mocks";
import { createMockFixtureDriver } from "../../../mocks";
import { effect, host, mount, signal, Text, View, windowSize } from "nsh";
import { type DroneClient } from "../../../../src/client";
import { createDroneApp } from "../../../../src/app";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { isCompactWidth, PAGE } from "../../../../src/theme/page";
import { WorkbenchShell } from "../../../../src/screens/shell";
import { KnowledgeScreen } from "../../../../src/screens/knowledge/KnowledgeScreen";

applyDroneTheme();

function KnowledgeS326bHarness() {
  const params = (host.params ?? {}) as Record<string, unknown>;
  const failProposal = Boolean(params.failProposal);
  const startNoVault = Boolean(params.startNoVault);
  const raceRelations = Boolean(params.raceRelations);
  const failPickPrivate = Boolean(params.failPickPrivate);
  const duplicateMemoryIds = Boolean(params.duplicateMemoryIds);
  const defaultWorkspaceMode = Boolean(params.defaultWorkspaceMode);
  const forceNarrowStage = typeof params.stageWidth === "number" ? params.stageWidth : undefined;

  const client: DroneClient = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  // Add a wikilink from il17-axis-markers -> scvi-integration and headings to scvi-integration
  // so outline, backlinks, and related notes are all testable.
  const baseRead = client.knowledge.read;
  client.knowledge.read = async (path) => {
    const doc = await baseRead(path);
    if (path === "protocols/scvi-integration.md") {
      return {
        ...doc,
        content: [
          "# scVI 跨组织整合标准参数",
          "",
          "## 参数配置",
          "- 隐空间维度：`n_latent = 30`",
          "- 基因分布假设：`gene_likelihood = 'nb'`",
          "",
          "## 质量门槛",
          "- 目标指标：`iLISI >= 2.1`，`cLISI <= 1.08`",
          "- 关联结论：[[findings/il17-axis-markers|IL17A 迁移亚群]]",
        ].join("\n"),
      };
    }
    return doc;
  };

  const baseRelations = client.knowledge.relations;
  client.knowledge.relations = async (relPath) => {
    if (raceRelations) {
      if (relPath === "protocols/scvi-integration.md") {
        await new Promise((r) => setTimeout(r, 120));
        return {
          path: relPath,
          backlinks: [{ path: "findings/stale-a.md", title: "STALE_BACKLINK_FROM_A", tags: [] }],
          related: [],
        };
      }
      if (relPath === "protocols/pseudobulk-deseq2.md") {
        await new Promise((r) => setTimeout(r, 10));
        return {
          path: relPath,
          backlinks: [{ path: "findings/fresh-b.md", title: "FRESH_BACKLINK_FOR_B", tags: [] }],
          related: [],
        };
      }
    }
    if (relPath === "protocols/scvi-integration.md") {
      return {
        path: relPath,
        backlinks: [
          {
            path: "findings/il17-axis-markers.md",
            title: "IL17A+ 黏膜迁移亚群标志基因",
            tags: ["IL17A"],
          },
        ],
        related: [
          {
            path: "protocols/pseudobulk-deseq2.md",
            title: "拟批量差异表达核查清单",
            tags: ["DESeq2"],
            sharedTags: ["scRNA-seq"],
          },
        ],
      };
    }
    return baseRelations ? baseRelations(relPath) : { backlinks: [], related: [] };
  };

  const fallbackPickCalled = signal(false);
  if (failPickPrivate) {
    client.knowledge.pickVaultFolder = async () => {
      throw Object.assign(new Error("Pi agent storage is private"), { code: "PRIVATE_PATH" });
    };
    client.workspace.pickProjectFolder = async () => {
      fallbackPickCalled.set(true);
      return "/should/not/be/called";
    };
  }

  if (duplicateMemoryIds && client.memory) {
    client.memory.list = async (scope, projectCwd) => {
      if (scope === "global") {
        return [{ id: "file:global:MEMORY.md", scope: "global", title: "Global Rule", content: "G", updatedAt: 1 }];
      }
      if (projectCwd === "/research/lung-gut-atlas") {
        return [
          {
            id: "file:project:MEMORY.md",
            scope: "project",
            projectCwd,
            title: "Project 1 Shared Ref ID",
            content: "P1 body",
            updatedAt: 2,
          },
        ];
      }
      if (projectCwd === "/research/virome-pipeline") {
        return [
          {
            id: "file:project:MEMORY.md",
            scope: "project",
            projectCwd,
            title: "Project 2 Shared Ref ID",
            content: "P2 body",
            updatedAt: 3,
          },
        ];
      }
      return [];
    };
  }

  if (startNoVault) {
    client.knowledge.listVaults = async () => [];
    client.knowledge.tree = async () => [];
  }

  const lastTidyCall = signal<string>("");
  const baseRunTidy = client.knowledge.runTidy;
  client.knowledge.runTidy = async (vaultPath, options) => {
    lastTidyCall.set(`tidy:${options?.mode ?? "auto-fix"}`);
    return baseRunTidy(vaultPath, options);
  };

  const lastRemoveCall = signal<string>("");
  const lastResolveCall = signal<string>("");
  if (client.memory) {
    const baseRemove = client.memory.remove;
    client.memory.remove = async (id, projectCwd) => {
      lastRemoveCall.set(`remove:${id}:${projectCwd ?? ""}`);
      return baseRemove(id, projectCwd);
    };
    const baseResolve = client.memory.resolveProposal;
    client.memory.resolveProposal = async (id, action, options) => {
      if (failProposal) {
        throw new Error("Simulated proposal write failure");
      }
      const cwd = typeof options === "string" ? options : (options?.projectCwd ?? "");
      lastResolveCall.set(`resolve:${id}:${action}:${cwd}`);
      return baseResolve(id, action, options);
    };
  }

  // Use createDroneApp with our instrumented client via mock driver override?
  // Instead, test WorkbenchShell + KnowledgeScreen wired identically to DroneApp!
  const app = createDroneApp(mockAppConfig({ streamChunkDelayMs: 5  }));
  // Swap client methods on app's mock client for proposal error & resolution testing
  const appClient = app.client();
  if (defaultWorkspaceMode) {
    appClient.ops.listProjects = async () => [];
    app.projects.set([]);
    app.activeCwd.set("");
  }
  if (appClient.memory) {
    const origResolve = appClient.memory.resolveProposal;
    appClient.memory.resolveProposal = async (id, action, options) => {
      if (failProposal) {
        throw new Error("Simulated proposal write failure");
      }
      const cwd =
        typeof options === "string"
          ? options
          : options?.projectCwd === undefined
            ? "UNDEFINED"
            : options.projectCwd;
      lastResolveCall.set(`resolve:${id}:${action}:${cwd}`);
      return origResolve(id, action, options);
    };
  }
  app.setRoute("knowledge");

  const inspectorWidth = signal<number>(PAGE.inspector);
  const knowledgeRailForced = signal(false);
  const pendingCount = () => app.memoryProposals().filter((p) => p.status === "pending").length;
  let prevPending = 0;
  effect(() => {
    const count = pendingCount();
    if (prevPending > 0 && count === 0) {
      knowledgeRailForced.set(false);
    }
    prevPending = count;
  });
  const computedStageWidth = () => {
    if (forceNarrowStage !== undefined) return forceNarrowStage;
    const w = windowSize().width;
    if (isCompactWidth(w)) return w;
    return Math.max(0, w - (app.sidebarOpen() ? PAGE.sidebar : 0) - inspectorWidth());
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={lastTidyCall().length > 0}>
        <Text testID="harness-tidy-call">{lastTidyCall()}</Text>
      </If>
      <If when={lastRemoveCall().length > 0}>
        <Text testID="harness-remove-call">{lastRemoveCall()}</Text>
      </If>
      <If when={lastResolveCall().length > 0}>
        <Text testID="harness-resolve-call">{lastResolveCall()}</Text>
      </If>
      <If when={fallbackPickCalled()}>
        <Text testID="harness-fallback-pick-called">FALLBACK_CALLED</Text>
      </If>
      <WorkbenchShell
        route="knowledge"
        onRouteChange={app.setRoute}
        sessions={app.sessions()}
        activeSessionId={app.activeSessionId()}
        onNewSession={() => void app.createNewSession()}
        onSelectSession={app.openSession}
        onArchiveSession={(id) => void app.archiveSession(id)}
        onInspectorWidthChange={(w) => inspectorWidth.set(w)}
        memoryProposals={app.memoryProposals()}
        onResolveMemoryProposal={app.resolveMemoryProposal}
        proposalError={app.proposalError()}
        onClearProposalError={app.clearProposalError}
        projects={app.projects()}
        activeProjectCwd={app.activeCwd()}
        sidebarOpen={app.sidebarOpen()}
        onSidebarOpenChange={(open) => app.sidebarOpen.set(open)}
        inspectorOpen={
          app.inspectorOpen() &&
          (pendingCount() > 0 || knowledgeRailForced() || Boolean(app.proposalError()))
        }
        onInspectorOpenChange={(open) => {
          app.inspectorOpen.set(open);
          knowledgeRailForced.set(open);
        }}
      >
        <KnowledgeScreen
          client={client}
          stageWidth={computedStageWidth()}
          pendingCount={pendingCount()}
          onShowPending={() => {
            knowledgeRailForced.set(true);
            app.inspectorOpen.set(true);
          }}
          memoryRevision={app.memoryRevision()}
        />
      </WorkbenchShell>
    </View>
  );
}

mount(KnowledgeS326bHarness);
export default KnowledgeS326bHarness;
