import { signal, View } from "nsh";
import { language } from "../i18n";
import { InlineBanner, V2Button } from "../primitives";
import { palette } from "../theme";
import {
  BotDocEditorSlot,
  JobLogPreviewSlot,
  KeepAliveSlot,
  SkillPreviewSlot,
  type CustomInspectorState,
} from "./index";
import type { createDroneApp } from "./use-drone-app";
import type { createWave2Linkage } from "./wave2-linkage";
import { ActiveSwarmPill, ConversationScreen } from "../screens/conversation";
import { HomeScreen } from "../screens/home";
import { KnowledgeScreen } from "../screens/knowledge";
import type { NoteContext } from "../screens/knowledge/notes";
import { LiteratureScreen } from "../screens/literature";
import { SquadronScheduleScreen } from "../screens/ops";
import { ProjectsScreen } from "../screens/projects";
import { buildSwarmPrompt, SwarmSideDockPane } from "../screens/research-plan";
import { ExtensionsSettingsScreen } from "../screens/settings";

export type DroneAppController = ReturnType<typeof createDroneApp>;
export type Wave2LinkageController = ReturnType<typeof createWave2Linkage>;

export function DroneAppStatusBanners(props: {
  readonly app: DroneAppController;
}) {
  const { app } = props;
  const isZh = () => language() === "zh";
  const answeringTrust = signal(false);
  const trustFailed = signal(false);
  const answerTrust = async (decision: "deny" | "always") => {
    const request = app.trustRequests()[0];
    if (!request || answeringTrust()) return;
    answeringTrust.set(true);
    trustFailed.set(false);
    try {
      await app.client().ops.approveAction(request.requestId, decision);
    } catch {
      if (request === app.trustRequests()[0]) trustFailed.set(true);
    } finally {
      answeringTrust.set(false);
    }
  };
  return (
    <View>
      <If when={app.backendIssue() !== null}>
        <View
          testID="backend-unavailable"
          accessibilityLiveRegion="polite"
          style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 4, backgroundColor: palette().canvas }}
        >
          <InlineBanner
            tone="warn"
            title={isZh() ? "工作台后台未就绪" : "Workspace unavailable"}
            actions={
              <V2Button
                testID="backend-retry"
                variant="secondary"
                size="sm"
                disabled={app.connectionState() !== "disconnected"}
                onPress={app.reconnect}
              >
                {isZh() ? "重试" : "Retry"}
              </V2Button>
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
              <V2Button
                testID="project-trust-deny"
                variant="secondary"
                size="sm"
                disabled={answeringTrust()}
                onPress={() => void answerTrust("deny")}
              >
                {isZh() ? "不信任" : "Do not trust"}
              </V2Button>
              <V2Button
                testID="project-trust-always"
                variant="ghost"
                size="sm"
                disabled={answeringTrust()}
                onPress={() => void answerTrust("always")}
              >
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

export function CustomInspectorSlotHost(props: { readonly app: DroneAppController }) {
  const custom = () => props.app.customInspector();
  const botDoc = () => (custom()?.kind === "bot-doc" ? (custom() as Extract<CustomInspectorState, { kind: "bot-doc" }>) : null);
  return (
    <View>
      <If when={botDoc() !== null}>
        <BotDocEditorSlot
          bot={botDoc()?.bot ?? { id: "bee", nameZh: "", nameEn: "", role: "", status: "idle", progressText: "", soulContent: "", memoryContent: "" }}
          kind={botDoc()?.docKind ?? "soul"}
          requestSeq={botDoc()?.requestSeq ?? 0}
          registerCloseGuard={props.app.registerBotDocGuard}
          onSave={props.app.saveBotDoc}
          onClose={props.app.closeCustomInspector}
        />
      </If>
      <If when={custom()?.kind === "job-log"}>
        <JobLogPreviewSlot
          job={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).job}
          result={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).result}
          logText={(custom() as Extract<CustomInspectorState, { kind: "job-log" }>).logText}
          onClose={props.app.closeCustomInspector}
        />
      </If>
      <If when={custom()?.kind === "skill"}>
        <SkillPreviewSlot
          skill={(custom() as Extract<CustomInspectorState, { kind: "skill" }>).skill}
          onClose={props.app.closeCustomInspector}
        />
      </If>
    </View>
  );
}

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
}

/** Main stage keep-alive screen router extracted from `DroneApp.tsx` to satisfy Item #509 400-line ceiling. */
export function DroneAppMainStage(props: DroneAppMainStageProps) {
  const { app, linkage } = props;
  const pendingHomeDraft = signal<{ readonly text: string; readonly seq: number } | null>(null);
  const swarmDockOpen = signal(false);

  const handleLaunchSwarm = (prompt: string) => {
    if (app.botDocClosingBlocked()) return;
    const normalized = buildSwarmPrompt(prompt);
    const goalPart = normalized.replace(/^\/swarm(?:\s+|$)/i, "").trim();
    if (goalPart.length > 0) {
      if (app.submittingHome()) return;
      void app.submitFromHome({
        text: normalized,
        botId: app.activeBot(),
        modelId: app.selectedModelId(),
        thinkingLevel: "medium",
        attachments: [],
        projectId: app.activeProject()?.id ?? null,
        projectCwd: app.activeCwd() || undefined,
      }).catch(() => {
        pendingHomeDraft.set({ text: normalized, seq: (pendingHomeDraft()?.seq ?? 0) + 1 });
        app.setRoute("home");
      });
      return;
    }
    pendingHomeDraft.set({ text: "/swarm ", seq: (pendingHomeDraft()?.seq ?? 0) + 1 });
    app.setRoute("home");
  };

  const handleOpenResearchPlan = () => {
    if (app.botDocClosingBlocked()) return;
    swarmDockOpen.set(false);
    app.squadronTab.set("research-plan");
    app.setRoute("squadron");
  };

  const handleToggleSwarmDock = () => {
    if (props.stageWidth < 820) {
      handleOpenResearchPlan();
      return;
    }
    swarmDockOpen.update((open) => !open);
  };

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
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
          onOpenKnowledge={props.onRevealKnowledge}
          onOpenLiterature={props.onRevealLiterature}
          submitting={app.submittingHome()}
          draftPrefill={pendingHomeDraft()}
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
              dockOpen={swarmDockOpen() && props.stageWidth >= 820}
              onToggleSideDock={handleToggleSwarmDock}
              onOpenResearchPlan={handleOpenResearchPlan}
            />
            <ConversationScreen
              takeFirstTurn={app.takeFirstTurn}
              testID="screen-conversation"
              active={app.route() === "conversation"}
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
              onOpenAttachment={app.openAttachmentPreview}
              onContextUsageChange={(usage) => {
                const sid = app.activeSessionId();
                if (sid) app.syncContextUsage(sid, usage);
              }}
              onTodosChange={(items) => {
                const sid = app.activeSessionId();
                if (sid) app.syncSessionTodos(sid, items);
              }}
            />
          </View>
          <If when={swarmDockOpen() && props.stageWidth >= 820}>
            <SwarmSideDockPane
              client={app.client()}
              projectDir={app.activeCwd()}
              stageWidth={props.stageWidth}
              onExpandFullScreen={handleOpenResearchPlan}
              onClose={() => swarmDockOpen.set(false)}
              onLaunchSwarm={handleLaunchSwarm}
            />
          </If>
        </View>
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-knowledge" active={app.route() === "knowledge"}>
        <KnowledgeScreen
          testID="screen-knowledge"
          active={app.route() === "knowledge"}
          stageWidth={props.stageWidth}
          registerNoteGuard={app.registerNoteGuard}
          pendingCount={props.pendingProposalsCount}
          onShowPending={props.onForceKnowledgeRail}
          onInspectorChange={props.onKnowledgeInspectorChange}
          client={app.client()}
          memoryRevision={app.memoryRevision()}
          knowledgeRevision={app.knowledgeRevision()}
          knowledgeFocusPath={app.knowledgeFocusPath()}
          onOpenInConversation={app.citeKnowledgeInConversation}
          onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-literature" active={app.route() === "literature"}>
        <LiteratureScreen
          testID="screen-literature"
          active={app.route() === "literature"}
          onCatalogChanged={props.onBumpLiteratureRevision}
          stageWidth={props.stageWidth}
          client={app.client()}
          onAskDroneAboutPaper={linkage.handleAskDroneAboutPaper}
          onOpenInKnowledge={props.onOpenNoteInKnowledge}
          onNotify={linkage.handleLiteratureNotify}
        />
      </KeepAliveSlot>

      <KeepAliveSlot testID="keepalive-squadron" active={app.route() === "squadron"}>
        <SquadronScheduleScreen
          testID="screen-squadron"
          models={app.models()}
          client={app.client()}
          projectDir={app.activeCwd()}
          stageWidth={props.stageWidth}
          activeTab={app.squadronTab()}
          onTabChange={(tab) => {
            if (tab !== app.squadronTab() && app.botDocClosingBlocked()) return;
            app.squadronTab.set(tab);
          }}
          onSelectBot={(botId) => app.activeBot.set(botId)}
          onChatWithBot={app.chatWithBot}
          onEditBotDoc={app.openBotDocEditor}
          onInspectJobLog={app.openJobLogInspector}
          onLaunchSwarm={handleLaunchSwarm}
          revision={app.squadronRevision()}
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
            if (tab !== "skills" && tab !== "extensions") {
              app.closeCustomInspector();
            }
            app.settingsTab.set(tab);
          }}
          onFastBrainChange={app.updateAssistance}
          onDefaultModelChange={app.selectModel}
          onModelsChanged={app.handleModelsChanged}
          onPreviewSkill={app.openSkillPreview}
          onOpenMobilePreview={props.onOpenMobilePreview}
          activeProjectCwd={app.activeCwd()}
        />
      </KeepAliveSlot>
    </View>
  );
}
