import { host, mount, signal, Text, View, windowSize } from "nsh";
import { createMockFixtureDriver, type DroneClient } from "../../client";
import { createDroneApp } from "../../app";
import { applyDroneTheme, palette } from "../../theme";
import { isCompactWidth, PAGE } from "../../theme/page";
import { WorkbenchShell } from "../shell";
import { KnowledgeScreen } from "./KnowledgeScreen";

applyDroneTheme();

function KnowledgeS326bHarness() {
  const params = (host.params ?? {}) as Record<string, unknown>;
  const failProposal = Boolean(params.failProposal);
  const startNoVault = Boolean(params.startNoVault);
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
    if (relPath === "protocols/scvi-integration.md") {
      return {
        backlinks: [
          {
            id: "kn-il17",
            path: "findings/il17-axis-markers.md",
            title: "IL17A+ 黏膜迁移亚群标志基因",
            kind: "note",
          },
        ],
        related: [
          {
            id: "kn-pseudobulk",
            path: "protocols/pseudobulk-deseq2.md",
            title: "拟批量差异表达核查清单",
            kind: "note",
          },
        ],
      };
    }
    return baseRelations ? baseRelations(relPath) : { backlinks: [], related: [] };
  };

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
  const app = createDroneApp({ kind: "mock", streamChunkDelayMs: 5 });
  // Swap client methods on app's mock client for proposal error & resolution testing
  const appClient = app.client();
  if (appClient.memory) {
    const origResolve = appClient.memory.resolveProposal;
    appClient.memory.resolveProposal = async (id, action, options) => {
      if (failProposal) {
        throw new Error("Simulated proposal write failure");
      }
      const cwd = typeof options === "string" ? options : (options?.projectCwd ?? "");
      lastResolveCall.set(`resolve:${id}:${action}:${cwd}`);
      return origResolve(id, action, options);
    };
  }
  app.setRoute("knowledge");

  const inspectorWidth = signal<number>(PAGE.inspector);
  const knowledgeRailForced = signal(false);
  const pendingCount = () => app.memoryProposals().filter((p) => p.status === "pending").length;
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
