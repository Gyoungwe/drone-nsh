import { mockAppConfig } from "../../../mocks";
import { effect, host, mount, signal, Text, View, windowSize } from "nsh";
import { createDroneApp } from "../../../../src/app";
import { createMemoryLifecycleWiring } from "../../../../src/app/memory-lifecycle-wiring";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { isCompactWidth, PAGE } from "../../../../src/theme/page";
import { WorkbenchShell } from "../../../../src/screens/shell";
import { KnowledgeScreen } from "../../../../src/screens/knowledge/KnowledgeScreen";

applyDroneTheme();

export function KnowledgeWikiProposalsHarness(props?: { defaultPreviewProposalId?: string }) {
  const params = (host.params ?? {}) as Record<string, unknown>;
  const conflictMode = Boolean(params.conflictMode);
  const conflictRecoverMode = Boolean(params.conflictRecoverMode);
  const frontmatterDiffMode = Boolean(params.frontmatterDiffMode);
  const previewErrorMode = Boolean(params.previewErrorMode);
  const previewWarningsMode = Boolean(params.previewWarningsMode);
  const xssDiffMode = Boolean(params.xssDiffMode);
  const defaultPreviewProposalId =
    props?.defaultPreviewProposalId ??
    (typeof params.defaultPreviewProposalId === "string"
      ? params.defaultPreviewProposalId
      : undefined);

  const app = createDroneApp(mockAppConfig({ streamChunkDelayMs: 5  }));
  const appClient = app.client();

  const lastWikiResolve = signal<string>("");
  let previewCount = 0;
  let resolveConflictOnce = conflictRecoverMode;
  const origPreview = appClient.knowledge.previewProposal;
  appClient.knowledge.previewProposal = async (id, projectCwd) => {
    previewCount += 1;
    if (previewErrorMode) {
      throw new Error("Simulated preview read failure");
    }
    const base = await origPreview(id, projectCwd);
    if (conflictRecoverMode && previewCount >= 2) {
      return {
        ...base,
        proposalHash: "sha256:refreshed-hash-v2",
        diffPreview: `${base.diffPreview}\n+# refreshed diff v2`,
      };
    }
    if (frontmatterDiffMode) {
      return {
        ...base,
        diffPreview: [
          "--- a/protocols/scvi-integration.md",
          "+++ b/protocols/scvi-integration.md",
          "@@ -1,4 +1,3 @@",
          "----",
          " title: scVI",
          "+++added-plus-line",
          "----",
        ].join("\n"),
      };
    }
    if (previewWarningsMode) {
      return {
        ...base,
        warnings: ["目标笔记在提案生成后已有外部编辑，请仔细核对差异"],
      };
    }
    if (xssDiffMode) {
      return {
        ...base,
        diffPreview: `${base.diffPreview}\n+<script>alert("xss")</script>`,
      };
    }
    return base;
  };

  const origResolve = appClient.knowledge.resolveProposal;
  appClient.knowledge.resolveProposal = async (id, decision, options) => {
    lastWikiResolve.set(
      `wiki:${id}:${decision}:${options?.proposalHash ?? "NONE"}:${options?.projectCwd ?? "NONE"}`,
    );
    if (conflictMode) {
      throw Object.assign(new Error("Proposal hash mismatch"), { code: "CONFLICT" });
    }
    if (resolveConflictOnce) {
      resolveConflictOnce = false;
      throw Object.assign(new Error("Proposal hash mismatch"), { code: "CONFLICT" });
    }
    if (conflictRecoverMode && options?.proposalHash === "sha256:refreshed-hash-v2") {
      return origResolve(id, decision, { projectCwd: options?.projectCwd });
    }
    return origResolve(id, decision, options);
  };

  app.setRoute("knowledge");

  const inspectorWidth = signal<number>(PAGE.inspector);
  const knowledgeRailForced = signal(false);
  const pendingCount = () =>
    app.memoryProposals().filter((p) => p.status === "pending").length +
    app.knowledgeProposals().filter((p) => p.status === "pending").length;

  let prevPending = 0;
  effect(() => {
    const count = pendingCount();
    if (prevPending > 0 && count === 0) {
      knowledgeRailForced.set(false);
    }
    prevPending = count;
  });

  const computedStageWidth = () => {
    const w = windowSize().width;
    if (isCompactWidth(w)) return w;
    return Math.max(0, w - (app.sidebarOpen() ? PAGE.sidebar : 0) - inspectorWidth());
  };

  const memoryWiring = createMemoryLifecycleWiring({
    lifecycle: app.memoryLifecycle,
    getClient: app.client,
    getKnowledgeProposals: app.knowledgeProposals,
    getReviewingChangeSet: app.knowledgeChangeSetOpen,
    setReviewingChangeSet: (open) => app.knowledgeChangeSetOpen.set(open),
    getRequestedTab: app.knowledgeRequestedTab,
    setRequestedTab: (tab) => app.knowledgeRequestedTab.set(tab),
    onOpenKnowledgeRoute: () => app.setRoute("knowledge"),
    onOpenNoteInKnowledge: (p) => app.knowledgeFocusPath.set(p),
    onPreviewKnowledgeProposal: app.previewKnowledgeProposal,
    onResolveKnowledgeProposal: app.resolveKnowledgeProposal,
    onRefreshMemory: () => app.memoryRevision.update((n) => n + 1),
    onRefreshKnowledge: () => app.knowledgeRevision.update((n) => n + 1),
  });

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <If when={lastWikiResolve().length > 0}>
        <Text testID="harness-wiki-resolve-call">{lastWikiResolve()}</Text>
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
        knowledgeProposals={app.knowledgeProposals()}
        knowledgeHistory={app.memoryLifecycle.knowledgeHistory()}
        onOpenChangeSetView={memoryWiring.openKnowledgeChangeSets}
        onUndoKnowledgeProposal={memoryWiring.onUndoKnowledgeProposal}
        defaultPreviewProposalId={defaultPreviewProposalId}
        onPreviewKnowledgeProposal={app.previewKnowledgeProposal}
        onResolveKnowledgeProposal={app.resolveKnowledgeProposal}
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
          client={appClient}
          stageWidth={computedStageWidth()}
          pendingCount={pendingCount()}
          onShowPending={() => {
            knowledgeRailForced.set(true);
            app.inspectorOpen.set(true);
          }}
          lifecycle={memoryWiring.knowledge}
          memoryRevision={app.memoryRevision()}
          knowledgeRevision={app.knowledgeRevision()}
          knowledgeFocusPath={app.knowledgeFocusPath()}
        />
      </WorkbenchShell>
    </View>
  );
}

mount(KnowledgeWikiProposalsHarness);
export default KnowledgeWikiProposalsHarness;
