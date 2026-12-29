import { SystemOs } from "drone-host-nshm";
import { cleanup, effect, openUrl, signal, View, windowSize } from "nsh";
import { language } from "../i18n";
import { InlineBanner, V2Button } from "../primitives";
import { isCompactWindow, palette, SPACE } from "../theme";
import { dispatchConversationLink } from "./artifact-path-resolver";
import { KeepAliveSlot } from "./index";
import { registerSlideStudioNavigator } from "./slide-studio-linkage";
import { InterruptedRestartBanner } from "./InterruptedRestartBanner";
import { SafeModeBanner } from "./SafeModeBanner";
import { startBootHeartbeatGuard } from "./ui-overrides-store";
import type { createDroneApp } from "./use-drone-app";
import type { createWave2Linkage } from "./wave2-linkage";
import { ActiveSwarmPill, ConversationScreen } from "../screens/conversation";
import { classifyAttachmentKind } from "../screens/conversation/files";
import { HomeScreen } from "../screens/home";
import { KnowledgeScreen } from "../screens/knowledge";
import type { NoteContext } from "../screens/knowledge/notes";
import { LiteratureScreen } from "../screens/literature";
import { SlideStudioScreen } from "../screens/slides";
import { SquadronScheduleScreen } from "../screens/ops";
import { ProjectsScreen } from "../screens/projects";
import { ExtensionsSettingsScreen, ResourceLibraryScreen, resourceLibraryTab, resourceTabForSettingsTab } from "../screens/settings";
import { hasPanelRenderer } from "../screens/shell/panel-registry";
import { collectActiveLayoutPanelKeys } from "../screens/shell/window-layout-ops";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { createAppSwarmActions, type PendingHomeDraft } from "./inspector-routing";
import type { createMemoryLifecycleWiring } from "./memory-lifecycle-wiring";
import { launchPluginPrompt } from "./plugin-launch";
import { openSidecarInDock } from "./sidecar-layout";
import { openSidecarOrMcpAppFromLink } from "./sidecar-link";
import { WorkspaceContextBanners } from "./WorkspaceContextBanners";

function isSessionActiveInDock(sid: string | null): boolean {
  if (!sid || !hasPanelRenderer()) return false;
  const key = `session:${sid}`;
  if (collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout()).includes(key)) return true;
  return workbenchWindowRegistry.secondaryWindows().some((w) => collectActiveLayoutPanelKeys(w.layout).includes(key));
}

export type DroneAppController = ReturnType<typeof createDroneApp>;
export type Wave2LinkageController = ReturnType<typeof createWave2Linkage>;

export function openDroneLogsDir(
  nativeOs: { openLogsDir?: () => Promise<boolean> } | undefined = SystemOs as unknown as { openLogsDir?: () => Promise<boolean> },
): Promise<boolean> {
  if (typeof nativeOs?.openLogsDir !== "function") return Promise.resolve(false);
  return nativeOs.openLogsDir().catch(() => false);
}

export function DroneAppStatusBanners(props: {
  readonly app: DroneAppController;
  readonly onOpenLogs?: () => void | Promise<void>;
}) {
  const { app } = props;
  const isZh = () => language() === "zh";
  const answeringTrust = signal(false);
  const trustFailed = signal(false);
  effect(() => { const guard = startBootHeartbeatGuard(); cleanup(guard.dispose); });
  const handleOpenLogs = () => {
    try { void Promise.resolve(props.onOpenLogs ? props.onOpenLogs() : openDroneLogsDir()).catch(() => {}); } catch {}
  };
  const answerTrust = async (decision: "deny" | "always") => {
    const request = app.trustRequests()[0];
    if (!request || answeringTrust()) return;
    answeringTrust.set(true);
    trustFailed.set(false);
    try { await app.client().ops.approveAction(request.requestId, decision); }
    catch { if (request === app.trustRequests()[0]) trustFailed.set(true); }
    finally { answeringTrust.set(false); }
  };
  return (
    <View>
      <SafeModeBanner client={app.client()} activeProjectCwd={app.activeCwd() || undefined} />
      <If when={app.backendIssue() !== null}>
        <View
          testID="backend-unavailable"
          accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm, paddingBottom: SPACE.xs, backgroundColor: palette().canvas }}
        >
          <InlineBanner
            tone="warn"
            title={isZh() ? "工作台后台未就绪" : "Workspace unavailable"}
            actions={
              <View style={{ flexDirection: "row", gap: 6 }}>
                <V2Button testID="backend-retry" variant="secondary" size="sm" disabled={app.connectionState() !== "disconnected"} onPress={app.reconnect}>
                  {isZh() ? "重试" : "Retry"}
                </V2Button>
                <V2Button testID="backend-open-logs" variant="ghost" size="sm" onPress={handleOpenLogs}>
                  {isZh() ? "打开日志" : "Open Logs"}
                </V2Button>
              </View>
            }
          >
            {app.backendIssue() === "missing"
              ? (isZh() ? "缺少启动所需的文件，请检查安装是否完整。" : "Some required files are missing. Check the installation.")
              : app.backendIssue() === "timeout"
                ? (isZh() ? "启动时间过长，请稍后重试。" : "Startup took too long. Try again shortly.")
                : app.backendIssue() === "stopped"
                  ? (isZh() ? "后台意外停止，暂时无法更新研究数据。" : "The workspace stopped unexpectedly. Research data cannot be updated yet.")
                  : (isZh() ? "后台未能正常启动，请稍后重试。" : "The workspace could not start. Please try again.")}
          </InlineBanner>
        </View>
      </If>

      <If when={app.trustRequests().length > 0}>
        <InlineBanner
          tone="warn"
          testID="project-trust"
          title={trustFailed()
            ? (isZh() ? "未能保存选择，请重试" : "Could not save your choice. Try again.")
            : (isZh() ? "是否允许加载此项目的本地扩展和设置？" : "Allow this project’s local extensions and settings?")}
          actions={
            <View style={{ flexDirection: "row", gap: 6 }}>
              <V2Button testID="project-trust-deny" variant="secondary" size="sm" disabled={answeringTrust()} onPress={() => void answerTrust("deny")}>
                {isZh() ? "不信任" : "Do not trust"}
              </V2Button>
              <V2Button testID="project-trust-always" variant="ghost" size="sm" disabled={answeringTrust()} onPress={() => void answerTrust("always")}>
                {isZh() ? "始终信任" : "Always trust"}
              </V2Button>
            </View>
          }
        >
          {app.trustRequests()[0]?.subject ?? ""}
        </InlineBanner>
      </If>
    </View>
  );
}

export { CustomInspectorSlotHost } from "./CustomInspectorSlotHost";

export interface DroneAppMainStageProps {
  readonly app: DroneAppController;
  readonly linkage: Wave2LinkageController;
  readonly stageWidth: number;
  readonly literatureRevision: number;
  readonly pendingProposalsCount: number;
  readonly onBumpLiteratureRevision: () => void;
  readonly onForceKnowledgeRail: () => void;
  readonly onKnowledgeInspectorChange: (context: NoteContext | null) => void;
  readonly onOpenMobilePreview: () => void;
  readonly onRevealSession: (sessionId: string) => void;
  readonly onRevealKnowledge: () => void;
  readonly onRevealLiterature: () => void;
  readonly onOpenNoteInKnowledge: (notePath: string) => void;
  readonly pendingHomeDraft?: PendingHomeDraft | null; readonly onLaunchSwarm?: (prompt: string) => void;
  readonly memoryWiring?: ReturnType<typeof createMemoryLifecycleWiring>;
}

/** Main stage keep-alive screen router extracted from `DroneApp.tsx` to satisfy Item #509 400-line ceiling. */
export function DroneAppMainStage(props: DroneAppMainStageProps) {
  const { app, linkage } = props;
  const fallbackSwarm = props.onLaunchSwarm ? null : createAppSwarmActions({ app, isNarrow: () => props.stageWidth < 820 });
  const handleLaunchSwarm = (prompt: string) => (props.onLaunchSwarm ?? fallbackSwarm!.launchSwarm)(prompt);
  const currentHomeDraft = () => (props.onLaunchSwarm ? (props.pendingHomeDraft ?? null) : fallbackSwarm!.pendingHomeDraft());

  effect(() => {
    cleanup(registerSlideStudioNavigator({
      openSlidesRoute: () => app.setRoute("slides"),
      getActiveContext: () => {
        const sid = app.activeSessionId();
        const sess = sid ? app.sessions().find((s) => s.id === sid) : undefined;
        const proj = app.activeProject();
        return { projectId: proj?.id, projectName: proj?.name, projectCwd: proj?.cwd ?? sess?.cwd, sessionId: sid, sessionTitle: sess?.title };
      },
    }));
  });

  // Old settings entry points for skills / ACP·MCP (usage "open extensions", deep links) land on 资源库.
  effect(() => {
    const shelf = app.route() === "settings" ? resourceTabForSettingsTab(app.settingsTab()) : null;
    if (!shelf) return;
    resourceLibraryTab.set(shelf);
    app.settingsTab.set("models");
    app.setRoute("resources");
  });

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <InterruptedRestartBanner
        client={app.client()}
        connectionState={app.connectionState()}
        onOpenSession={props.onRevealSession}
      />
      <WorkspaceContextBanners app={app} showGroomSuggestion={!isSessionActiveInDock(app.focusedSessionId())} />
      <KeepAliveSlot testID="keepalive-home" active={app.route() === "home"}>
        <HomeScreen
          client={app.client()}
          testID="screen-home"
          active={app.route() === "home"}
          literatureRevision={props.literatureRevision}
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
          onOpenSession={props.onRevealSession}
          pendingProposalsCount={props.pendingProposalsCount}
          onOpenKnowledge={props.onRevealKnowledge} onOpenLiterature={props.onRevealLiterature} onNavigateRoute={app.setRoute}
          submitting={app.submittingHome()}
          draftPrefill={currentHomeDraft()}
          compact={isCompactWindow(windowSize().width) || props.stageWidth < 600}
          stageWidth={props.stageWidth}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-projects" active={app.route() === "projects"}>
        <ProjectsScreen
          testID="screen-projects"
          client={app.client()}
          projects={app.projects()}
          activeCwd={app.activeCwd()}
          sessions={app.sessions()}
          stageWidth={props.stageWidth}
          onProjectsChange={(next) => app.projects.set(next)}
          onSelectProjectCwd={app.selectProjectCwd}
          onSelectProject={app.selectProject}
          onOpenSession={props.onRevealSession}
          onCreateSessionInProject={app.createSessionInProject}
        />
      </KeepAliveSlot>

      <KeepAliveSlot
        testID="keepalive-conversation"
        active={app.route() === "conversation"}
        canMount={Boolean(app.activeSessionId())}
      >
        <View style={{ flexDirection: "row", flex: 1, minHeight: 0 }}>
          <View onMouseUp={() => { const sid = app.activeSessionId(); if (sid && app.focusedSessionId() !== sid) app.focusSession(sid); }} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            <ActiveSwarmPill
              active={app.route() === "conversation"}
              client={app.client()}
              projectDir={app.activeCwd()}
              onOpenResearchPlan={() => app.openInspectorTab("swarm")}
            />
            <ConversationScreen
              takeFirstTurn={app.takeFirstTurn}
              testID="screen-conversation"
              active={app.route() === "conversation"}
              focused={app.route() === "conversation" && !isSessionActiveInDock(app.activeSessionId()) && (!app.focusedSessionId() || app.focusedSessionId() === app.activeSessionId())}
              client={app.client()}
              sessionId={app.activeSessionId() ?? ""}
              project={app.activeProject()?.name}
              workspacePath={app.displayCwd(app.activeCwd())}
              computeHost={app.hosts().find((h) => h.online)?.label}
              todoDone={app.todos().filter((t) => t.done).length}
              todoTotal={app.todos().length}
              optimisticEntry={app.optimisticEntry(app.activeSessionId())}
              onRetryOptimistic={app.retryOptimisticSession}
              pendingQuote={linkage.pendingQuote()}
              workspaceFiles={app.workspaceFiles()}
              selectedBot={app.activeBot()}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              models={app.models()}
              selectedModelId={app.selectedModelId()}
              onSelectModel={app.selectModel}
              onForkMessage={app.forkFromMessage}
              onOpenLink={(url) => {
                const sid = app.activeSessionId();
                const sessionCwd = sid ? app.sessions().find((s) => s.id === sid)?.cwd : undefined;
                dispatchConversationLink(url, {
                  sessionId: sid,
                  sessionCwd,
                  activeCwd: app.activeCwd(),
                  openExternalUrl: (u) => void openUrl(u),
                  openSidecarLink: (u) => void openSidecarOrMcpAppFromLink({ registry: workbenchWindowRegistry, client: app.client(), url: u, cwd: sessionCwd ?? app.activeCwd(), sessionId: sid ?? undefined, expectedSessionId: () => app.activeSessionId() ?? "" }).catch(() => {}),
                  openLocalArtifact: (path, name, owner) =>
                    app.openAttachmentPreview({ id: path, name, path, kind: classifyAttachmentKind(name || path) }, owner),
                });
              }}
              onOpenAttachment={(att) => app.openAttachmentPreview(att, app.activeSessionId())}
              onOpenComputerUseSettings={() => app.openSettings("appearance")}
              onContextUsageChange={(usage) => { const sid = app.activeSessionId(); if (sid) app.syncContextUsage(sid, usage); }}
              onTodosChange={(items) => { const sid = app.activeSessionId(); if (sid) app.syncSessionTodos(sid, items); }}
              memoryTurnBindings={props.memoryWiring?.conversation}
            />
          </View>
        </View>
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-knowledge" active={app.route() === "knowledge"}>
        <KnowledgeScreen
          testID="screen-knowledge" active={app.route() === "knowledge"} stageWidth={props.stageWidth}
          registerNoteGuard={app.registerNoteGuard} pendingCount={props.pendingProposalsCount}
          onShowPending={props.onForceKnowledgeRail} onInspectorChange={props.onKnowledgeInspectorChange}
          client={app.client()} memoryRevision={app.memoryRevision()} knowledgeRevision={app.knowledgeRevision()}
          knowledgeFocusPath={app.knowledgeFocusPath()} onOpenInConversation={app.citeKnowledgeInConversation}
          onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)} lifecycle={props.memoryWiring?.knowledge}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-literature" active={app.route() === "literature"}>
        <LiteratureScreen
          testID="screen-literature"
          active={app.route() === "literature"}
          onCatalogChanged={props.onBumpLiteratureRevision}
          stageWidth={props.stageWidth}
          client={app.client()}
          projectCwd={app.activeCwd()} sessionId={app.activeSessionId()}
          onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
          onOpenInKnowledge={props.onOpenNoteInKnowledge}
          onNotify={linkage.handleLiteratureNotify}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-slides" active={app.route() === "slides"}>
        <SlideStudioScreen
          testID="screen-slides"
          active={app.route() === "slides"}
          stageWidth={props.stageWidth}
          client={app.client()}
          projects={app.projects()}
          sessions={app.sessions()}
          activeProject={app.activeProject()}
          activeSessionId={app.activeSessionId()}
          models={app.models()}
          selectedModelId={app.selectedModelId()}
          onSelectModel={app.selectModel}
          selectedBot={app.activeBot()}
          onSelectBot={(botId) => app.activeBot.set(botId)}
          onOpenAttachment={(att) => app.openAttachmentPreview(att, app.activeSessionId())}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-squadron" active={app.route() === "squadron"}>
        <SquadronScheduleScreen
          testID="screen-squadron" active={app.route() === "squadron"}
          models={app.models()}
          client={app.client()}
          projectDir={app.activeCwd()}
          sessions={app.sessions()}
          projects={app.projects()}
          activeSessionId={app.activeSessionId()}
          stageWidth={props.stageWidth}
          activeTab={app.squadronTab()}
          onTabChange={(tab) => {
            if (tab !== app.squadronTab() && app.botDocClosingBlocked()) return;
            app.squadronTab.set(tab);
          }}
          onSelectBot={(botId) => app.activeBot.set(botId)}
          onChatWithBot={app.chatWithBot}
          onEditBotDoc={app.openBotDocEditor}
          onOpenAppearanceSettings={() => app.openSettings("appearance")}
          onInspectJobLog={app.openJobLogInspector}
          onLaunchSwarm={handleLaunchSwarm}
          revision={app.squadronRevision()}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-resources" active={app.route() === "resources"}>
        <ResourceLibraryScreen
          active={app.route() === "resources"}
          client={app.client()}
          connectionState={app.connectionState()}
          activeProjectCwd={app.activeCwd()}
          onLaunchPluginPrompt={(req, openAccountTab) => launchPluginPrompt({ ...req, createNewSession: app.createNewSession, openSession: props.onRevealSession, openAccountTab, openSidecarView: async (v) => { await openSidecarInDock({ registry: workbenchWindowRegistry, client: app.client(), ...v }); } })}
          onOpenSidecar={async (v) => { await openSidecarInDock({ registry: workbenchWindowRegistry, client: app.client(), ...v, cwd: v.cwd ?? app.activeCwd(), sessionId: app.activeSessionId() ?? undefined }); }}
          onPreviewSkill={app.openSkillPreview}
          onOpenUsageStats={() => app.openSettings("usage")}
          onTabChange={(tab) => { if (tab !== "skill") app.closeCustomInspector(); }}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-settings" active={app.route() === "settings"}>
        <ExtensionsSettingsScreen
          testID="screen-settings"
          active={app.route() === "settings"}
          stageWidth={props.stageWidth}
          client={app.client()}
          connectionState={app.connectionState()}
          activeTab={app.settingsTab()}
          onTabChange={(tab) => {
            if (tab !== "skills" && tab !== "extensions" && tab !== "usage") {
              app.closeCustomInspector();
            }
            app.settingsTab.set(tab);
          }}
          onFastBrainChange={app.updateAssistance}
          onDefaultModelChange={app.selectModel}
          onModelsChanged={app.handleModelsChanged}
          onQuotaChange={(q) => app.setAccountQuota(q)}
          onAccountLabelChange={(label) => app.setLoggedInAccountLabel(label)}
          onPreviewSkill={app.openSkillPreview}
          onOpenGovernance={app.openGovernanceInspector} onOpenMobilePreview={props.onOpenMobilePreview}
          memoryPolicy={app.memoryLifecycle.policy().mode} onChangeMemoryPolicy={props.memoryWiring?.onChangeMemoryPolicy}
          activeProjectCwd={app.activeCwd()}
        />
      </KeepAliveSlot>
    </View>
  );
}
