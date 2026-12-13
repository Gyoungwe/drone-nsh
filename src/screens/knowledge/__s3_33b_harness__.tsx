import { effect, host, mount, signal, Text, View, windowSize } from "nsh";
import { createDroneApp } from "../../app";
import { applyDroneTheme, palette } from "../../theme";
import { isCompactWidth, PAGE } from "../../theme/page";
import { WorkbenchShell } from "../shell";
import { KnowledgeScreen } from "./KnowledgeScreen";

applyDroneTheme();

export function KnowledgeWikiProposalsHarness(props?: { defaultPreviewProposalId?: string }) {
  const params = (host.params ?? {}) as Record<string, unknown>;
  const conflictMode = Boolean(params.conflictMode);
  const previewErrorMode = Boolean(params.previewErrorMode);
  const previewWarningsMode = Boolean(params.previewWarningsMode);
  const xssDiffMode = Boolean(params.xssDiffMode);
  const defaultPreviewProposalId =
    props?.defaultPreviewProposalId ??
    (typeof params.defaultPreviewProposalId === "string"
      ? params.defaultPreviewProposalId
      : undefined);

  const app = createDroneApp({ kind: "mock", streamChunkDelayMs: 5 });
  const appClient = app.client();

  const lastWikiResolve = signal<string>("");
  const origPreview = appClient.knowledge.previewProposal;
  appClient.knowledge.previewProposal = async (id, projectCwd) => {
    if (previewErrorMode) {
      throw new Error("Simulated preview read failure");
    }
    const base = await origPreview(id, projectCwd);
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
