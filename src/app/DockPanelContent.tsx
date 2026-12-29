import { effect, View, type JSX } from "nsh";
import { HomeScreen } from "../screens/home";
import { KnowledgeScreen } from "../screens/knowledge";
import { LiteratureScreen } from "../screens/literature";
import { SquadronScheduleScreen } from "../screens/ops";
import { ProjectsScreen } from "../screens/projects";
import { ResearchPlanPanel } from "../screens/research-plan";
import { ExtensionsSettingsScreen, ResourceLibraryScreen, resourceLibraryTab, resourceTabForSettingsTab } from "../screens/settings";
import type { ParsedPanelKey } from "../screens/shell/panel-registry";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { EmbeddedTerminalPanel } from "../screens/terminal/EmbeddedTerminalPanel";
import { surfaceProps } from "../theme";
import { pathBasename as pathTail } from "../lib/format";
import { renderWiredArtifactPreviewSlot } from "./i576-inspector-wiring";
import type { DockPanelRendererDeps } from "./DockPanelRegistry";
import { isSameProjectScope } from "./job-project-scope";
import { launchPluginPrompt } from "./plugin-launch";
import { resolveSessionProjectCwd } from "./session-workspace-focus";
import { openSidecarInDock } from "./sidecar-layout";

/** Full-bleed artifact preview (`artifact:<path>`): editor, table + plot, Markdown, PDF, image, SVG. */
function DockArtifactPanel(props: { readonly deps: DockPanelRendererDeps; readonly path: string }) {
  const { app, linkage } = props.deps;
  const matches = () => {
    const current = app.previewArtifact();
    return current !== null && (current.path === props.path || current.path.endsWith(`/${props.path}`));
  };
  let requested = false;
  effect(() => {
    if (matches() || requested) return;
    requested = true;
    app.openFilePreview({ name: pathTail(props.path), path: props.path, kind: "file" });
  });
  return (
    <View testID={`dock-artifact-${props.path}`} style={{ flex: 1, minHeight: 0 }}>
      <If when={matches()}>
        {() => renderWiredArtifactPreviewSlot({ app, linkage })}
      </If>
    </View>
  );
}

/**
 * Live content for every non-session first-class panel (Item #544): home launchpad, Swarm board,
 * literature, knowledge, artifacts, terminals, projects, squadron and settings. Each one is the
 * real screen, so it can split, stack, resize or tear out exactly like a conversation.
 */
export function DockRegistryPanelContent(props: {
  readonly deps: DockPanelRendererDeps;
  readonly panelKey: string;
  readonly parsed: ParsedPanelKey;
  /** Window hosting the panel (`"main"` draws terminal strips in its DockArea tab bar). */
  readonly windowId?: string;
}): JSX.Element {
  const { deps } = props;
  const { app, linkage } = deps;
  const width = () => Math.max(420, Math.round(deps.stageWidth() * 0.5));
  const frame = (child: JSX.Element) => (
    <View testID={`dock-live-${props.panelKey}`} style={{ ...surfaceProps("stage"), flex: 1, minWidth: 0, minHeight: 0 }}>
      {child}
    </View>
  );

  switch (props.parsed.kind) {
    case "home":
      return frame(
        <HomeScreen
          client={app.client()}
          testID="dock-screen-home"
          active={true}
          literatureRevision={deps.literatureRevision()}
          project={app.activeProject()?.name}
          projects={app.projects()}
          selectedProjectId={app.activeProject()?.id ?? null}
          onSelectProject={app.selectHomeProject}
          workspaceFiles={app.workspaceFiles()}
          selectedBot={app.activeBot()}
          onSelectBot={(botId) => app.activeBot.set(botId)}
          models={app.models()}
          selectedModelId={app.selectedModelId()}
          onSelectModel={app.selectModel}
          onSubmitPrompt={app.submitFromHome}
          recentSessions={app.sessions()}
          onOpenSession={deps.onRevealSession}
          pendingProposalsCount={deps.pendingProposalsCount()}
          submitting={app.submittingHome()}
        />,
      );
    case "swarm":
      return frame(
        <View style={{ flex: 1, minHeight: 0, padding: 10 }}>
          <ResearchPlanPanel
            testID={`dock-swarm-${props.panelKey}`}
            client={app.client()}
            projectDir={app.activeCwd()}
            initialPlanId={props.parsed.arg}
            onOpenChildSession={(childId) => deps.onRevealSession(childId)}
            onLaunchSwarm={deps.onLaunchSwarm}
          />
        </View>,
      );
    case "literature":
      return frame(
        <LiteratureScreen
          testID={`dock-screen-${props.panelKey}`}
          active={true}
          onCatalogChanged={deps.onBumpLiteratureRevision}
          stageWidth={width()}
          client={app.client()}
          onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
          onOpenInKnowledge={deps.onOpenNoteInKnowledge}
          onNotify={linkage.handleLiteratureNotify}
          projectCwd={app.activeCwd()}
          sessionId={app.activeSessionId()}
        />,
      );
    case "knowledge":
      return frame(
        <KnowledgeScreen
          testID={`dock-screen-${props.panelKey}`}
          active={true}
          stageWidth={width()}
          pendingCount={deps.pendingProposalsCount()}
          client={app.client()}
          memoryRevision={app.memoryRevision()}
          knowledgeRevision={app.knowledgeRevision()}
          knowledgeFocusPath={props.parsed.arg ?? app.knowledgeFocusPath()}
          onOpenInConversation={app.citeKnowledgeInConversation}
          onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)}
          lifecycle={deps.memoryWiring?.knowledge}
        />,
      );
    case "artifact":
      return frame(<DockArtifactPanel deps={deps} path={props.parsed.arg ?? ""} />);
    case "terminal": {
      const termSessionId = () => app.focusedSessionId() ?? app.activeSessionId();
      const termCwd = () => {
        const sid = termSessionId();
        const session = sid ? app.sessions().find((s) => s.id === sid) ?? null : null;
        return resolveSessionProjectCwd(session, app.projects(), app.activeCwd());
      };
      const termProjectLabel = () => {
        const cwd = termCwd();
        const proj = cwd ? app.projects().find((p) => !p.archived && p.cwd && isSameProjectScope(p.cwd, cwd)) : null;
        if (proj?.name?.trim()) return proj.name.trim();
        return cwd ? pathTail(cwd) : "~";
      };
      return frame(
        <EmbeddedTerminalPanel
          panelKey={props.panelKey}
          activeSessionId={termSessionId()}
          activeCwd={termCwd()}
          projectLabel={termProjectLabel()}
          computeHosts={app.hosts()}
          inlineStrip={(props.windowId ?? "main") !== "main"}
          onAllTabsClosed={() => workbenchWindowRegistry.closePanel(props.panelKey)}
        />,
      );
    }
    case "projects":
      return frame(
        <ProjectsScreen
          testID="dock-screen-projects"
          client={app.client()}
          projects={app.projects()}
          activeCwd={app.activeCwd()}
          sessions={app.sessions()}
          stageWidth={width()}
          onProjectsChange={(next) => app.projects.set(next)}
          onSelectProjectCwd={app.selectProjectCwd}
          onSelectProject={app.selectProject}
          onOpenSession={deps.onRevealSession}
          onCreateSessionInProject={app.createSessionInProject}
        />,
      );
    case "squadron":
      return frame(
        <SquadronScheduleScreen
          testID="dock-screen-squadron"
          models={app.models()}
          client={app.client()}
          projectDir={app.activeCwd()}
          sessions={app.sessions()}
          projects={app.projects()}
          activeSessionId={app.activeSessionId()}
          stageWidth={width()}
          activeTab={app.squadronTab()}
          onTabChange={(tab) => app.squadronTab.set(tab)}
          onSelectBot={(botId) => app.activeBot.set(botId)}
          onChatWithBot={app.chatWithBot}
          onEditBotDoc={app.openBotDocEditor}
          onOpenAppearanceSettings={() => app.openSettings("appearance")}
          onInspectJobLog={app.openJobLogInspector}
          onLaunchSwarm={deps.onLaunchSwarm}
          revision={app.squadronRevision()}
        />,
      );
    case "settings":
      return frame(
        <ExtensionsSettingsScreen
          testID="dock-screen-settings"
          active={true}
          stageWidth={width()}
          client={app.client()}
          connectionState={app.connectionState()}
          activeTab={app.settingsTab()}
          onTabChange={(tab) => {
            const shelf = resourceTabForSettingsTab(tab);
            if (!shelf) return app.settingsTab.set(tab);
            resourceLibraryTab.set(shelf);
            app.setRoute("resources");
          }}
          onFastBrainChange={app.updateAssistance}
          onDefaultModelChange={app.selectModel}
          onModelsChanged={app.handleModelsChanged}
          onQuotaChange={(q) => app.setAccountQuota(q)}
          onAccountLabelChange={(label) => app.setLoggedInAccountLabel(label)}
          onPreviewSkill={app.openSkillPreview}
          onOpenGovernance={app.openGovernanceInspector}
          memoryPolicy={app.memoryLifecycle.policy().mode}
          onChangeMemoryPolicy={deps.memoryWiring?.onChangeMemoryPolicy}
          activeProjectCwd={app.activeCwd()}
        />,
      );
    case "resources":
      return frame(
        <ResourceLibraryScreen
          testID="dock-screen-resources"
          active={true}
          client={app.client()}
          connectionState={app.connectionState()}
          activeProjectCwd={app.activeCwd()}
          onLaunchPluginPrompt={(req, openAccountTab) =>
            launchPluginPrompt({
              ...req,
              createNewSession: app.createNewSession,
              openSession: deps.onRevealSession,
              openAccountTab,
              openSidecarView: async ({ pluginKey, viewId, cwd, sessionId }) => {
                await openSidecarInDock({ registry: workbenchWindowRegistry, client: app.client(), pluginKey, viewId, cwd, sessionId });
              },
            })}
          onOpenSidecar={async ({ pluginKey, viewId, cwd }) => {
            await openSidecarInDock({
              registry: workbenchWindowRegistry,
              client: app.client(),
              pluginKey,
              viewId,
              cwd: cwd ?? app.activeCwd(),
              sessionId: app.activeSessionId() ?? undefined,
            });
          }}
          onPreviewSkill={app.openSkillPreview}
          onOpenUsageStats={() => app.openSettings("usage")}
          onTabChange={(tab) => { if (tab !== "skill") app.closeCustomInspector(); }}
        />,
      );
    default:
      return frame(<View style={{ flex: 1 }} />);
  }
}
