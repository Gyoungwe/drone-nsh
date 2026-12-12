import { effect, keymap, mount, View } from "nsh";
import {
  ArtifactPreviewSlot,
  BotDocEditorSlot,
  createDroneApp,
  JobLogPreviewSlot,
  SkillPreviewSlot,
} from "./src/app";
import { language } from "./src/i18n";
import { InlineBanner, V2Button } from "./src/primitives";
import { CommandPalette } from "./src/screens/command";
import { ConversationScreen } from "./src/screens/conversation";
import { HomeScreen } from "./src/screens/home";
import { KnowledgeScreen } from "./src/screens/knowledge";
import { LiteratureScreen } from "./src/screens/literature";
import { SquadronScheduleScreen } from "./src/screens/ops";
import { ProjectsScreen } from "./src/screens/projects";
import { ExtensionsSettingsScreen } from "./src/screens/settings";
import { WorkbenchShell } from "./src/screens/shell";
import { applyDroneTheme, palette } from "./src/theme";

applyDroneTheme();

export function App() {
  const app = createDroneApp();

  effect(() => () => app.dispose());

  // Register native desktop/hardware-keyboard shortcuts (Quiet Paper Light, no dark-mode toggle)
  keymap.bind({
    "mod+k": () => app.toggleCommandPalette(),
    "mod+1": () => app.setRoute("home"),
    "mod+2": () => app.setRoute("projects"),
    "mod+3": () => app.setRoute("knowledge"),
    "mod+4": () => app.setRoute("literature"),
    "mod+5": () => app.setRoute("squadron"),
    "mod+,": () => app.setRoute("settings"),
    "mod+n": () => {
      void app.createNewSession();
    },
  });

  const isZh = () => language() === "zh";

  const customInspectorTitle = () => {
    const custom = app.customInspector();
    if (!custom) return undefined;
    if (custom.kind === "bot-doc") {
      const botName = isZh() ? custom.bot.nameZh : custom.bot.nameEn;
      const docName = custom.docKind === "soul" ? "SOUL.md" : "MEMORY.md";
      return `${botName} · ${docName}`;
    }
    if (custom.kind === "job-log") {
      return isZh() ? `作业日志 · ${custom.job.name}` : `Job Log · ${custom.job.name}`;
    }
    return isZh() ? `技能简介 · ${custom.skill.name}` : `Skill Guide · ${custom.skill.name}`;
  };

  const renderCustomInspectorSlot = () => {
    const custom = app.customInspector();
    if (!custom) return undefined;
    if (custom.kind === "bot-doc") {
      return (
        <BotDocEditorSlot
          bot={custom.bot}
          kind={custom.docKind}
          onSave={app.saveBotDoc}
          onClose={app.closeCustomInspector}
        />
      );
    }
    if (custom.kind === "job-log") {
      return (
        <JobLogPreviewSlot
          job={custom.job}
          logText={custom.logText}
          onClose={app.closeCustomInspector}
        />
      );
    }
    return (
      <SkillPreviewSlot
        skill={custom.skill}
        onClose={app.closeCustomInspector}
      />
    );
  };

  return (
    <View
      testID="drone-app-root"
      style={{
        flex: 1,
        width: "100%",
        height: "100%",
        backgroundColor: palette().canvas,
      }}
    >
      {/* Driver connection error / fallback banner */}
      <If when={Boolean(app.driverBanner())}>
        <View
          testID="driver-error-banner-wrap"
          style={{
            paddingHorizontal: 14,
            paddingTop: 8,
            paddingBottom: 4,
            backgroundColor: palette().canvas,
          }}
        >
          <InlineBanner
            testID="driver-error-banner"
            tone={app.driverBanner()?.tone ?? "err"}
            title={app.driverBanner()?.title ?? ""}
            actions={
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <If when={Boolean(app.driverBanner()?.showMockFallback)}>
                  <V2Button
                    testID="btn-fallback-mock"
                    variant="primary"
                    size="xs"
                    onPress={app.fallbackToMock}
                  >
                    {isZh() ? "切回 Mock" : "Fallback to Mock"}
                  </V2Button>
                </If>
                <V2Button
                  testID="btn-dismiss-driver-banner"
                  variant="ghost"
                  size="xs"
                  onPress={app.dismissDriverBanner}
                >
                  {isZh() ? "忽略" : "Dismiss"}
                </V2Button>
              </View>
            }
          >
            {app.driverBanner()?.detail ?? ""}
          </InlineBanner>
        </View>
      </If>

      {/* Unified Coplanar Paper & Ink Workbench Shell + 7 Native Views + Global StatusBar */}
      <WorkbenchShell
        testID="drone-workbench-shell"
        route={app.route()}
        onRouteChange={app.setRoute}
        sessions={app.sessions()}
        activeSessionId={app.activeSessionId()}
        activeProjectName={app.activeProject()?.name}
        onNewSession={() => {
          void app.createNewSession();
        }}
        onSelectSession={app.openSession}
        onArchiveSession={(id) => {
          void app.archiveSession(id);
        }}
        workspaceFiles={app.workspaceFiles()}
        workspacePath={app.activeCwd()}
        onSelectFile={app.openFilePreview}
        contextUsage={app.contextUsage()}
        stageSummary={app.stageSummary()}
        showLegacyMemory={false}
        knowledgeDiffText={app.knowledgeDiffText()}
        memoryProposals={app.memoryProposals()}
        onResolveMemoryProposal={app.resolveMemoryProposal}
        previewArtifact={app.previewArtifact()}
        artifactPreviewSlot={
          app.previewArtifact() ? (
            <ArtifactPreviewSlot
              artifact={app.previewArtifact()!}
              onClose={app.closeArtifactPreview}
            />
          ) : undefined
        }
        onCloseArtifactPreview={app.closeArtifactPreview}
        hasCustomInspector={Boolean(app.customInspector())}
        customInspectorSlot={renderCustomInspectorSlot()}
        customInspectorTitle={customInspectorTitle()}
        sidebarOpen={app.sidebarOpen()}
        onSidebarOpenChange={(open) => app.sidebarOpen.set(open)}
        inspectorOpen={app.inspectorOpen()}
        onInspectorOpenChange={(open) => {
          app.inspectorOpen.set(open);
          if (!open) {
            app.closeArtifactPreview();
            app.customInspector.set(null);
          }
        }}
        onOpenCommandPalette={app.openCommandPalette}
        statusBarItems={app.statusBarItems()}
      >
        <View style={{ flex: 1, minHeight: 0 }}>
          <If when={app.route() === "home"}>
            <HomeScreen
              testID="screen-home"
              selectedBot={app.activeBot()}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              models={app.models()}
              selectedModelId={app.selectedModelId()}
              onSelectModel={app.selectModel}
              onSubmitPrompt={(payload) => {
                void app.submitFromHome(payload);
              }}
              recentSessions={app.sessions()}
              onOpenSession={app.openSession}
              submitting={app.submittingHome()}
            />
          </If>

          <If when={app.route() === "projects"}>
            <ProjectsScreen
              testID="screen-projects"
              client={app.client()}
              projects={app.projects()}
              activeCwd={app.activeCwd()}
              sessions={app.sessions()}
              onProjectsChange={(next) => app.projects.set(next)}
              onSelectProjectCwd={app.selectProjectCwd}
              onSelectProject={app.selectProject}
              onOpenSession={app.openSession}
              onCreateSessionInProject={app.createSessionInProject}
            />
          </If>

          <If when={app.route() === "conversation" && Boolean(app.activeSessionId())}>
            <ConversationScreen
              testID="screen-conversation"
              client={app.client()}
              sessionId={app.activeSessionId()!}
              selectedBot={app.activeBot()}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              models={app.models()}
              selectedModelId={app.selectedModelId()}
              onSelectModel={app.selectModel}
              onForkMessage={app.forkFromMessage}
              onOpenAttachment={app.openAttachmentPreview}
              onMetricsChange={(metrics) => app.lastPerfMetrics.set(metrics)}
              stressTrigger={app.stressTrigger()}
            />
          </If>

          <If when={app.route() === "knowledge"}>
            <KnowledgeScreen
              testID="screen-knowledge"
              client={app.client()}
              memoryRevision={app.memoryRevision()}
              onOpenInConversation={app.citeKnowledgeInConversation}
              onDiffPreviewChange={(diffText) => app.knowledgeDiffText.set(diffText)}
            />
          </If>

          <If when={app.route() === "literature"}>
            <LiteratureScreen
              testID="screen-literature"
              client={app.client()}
            />
          </If>

          <If when={app.route() === "squadron"}>
            <SquadronScheduleScreen
              testID="screen-squadron"
              client={app.client()}
              activeTab={app.squadronTab()}
              onTabChange={(tab) => app.squadronTab.set(tab)}
              onSelectBot={(botId) => app.activeBot.set(botId)}
              onEditBotDoc={app.openBotDocEditor}
              onInspectJobLog={app.openJobLogInspector}
              revision={app.squadronRevision()}
            />
          </If>

          <If when={app.route() === "settings"}>
            <ExtensionsSettingsScreen
              testID="screen-settings"
              client={app.client()}
              activeDriverKind={app.driverKind()}
              connectionState={app.connectionState()}
              activeTab={app.settingsTab()}
              onTabChange={(tab) => app.settingsTab.set(tab)}
              fastBrainEnabled={app.fastBrainEnabled()}
              onFastBrainChange={app.setFastBrainEnabled}
              onSwitchDriver={app.switchDriver}
              onModelsChanged={app.handleModelsChanged}
              onPreviewSkill={app.openSkillPreview}
            />
          </If>
        </View>
      </WorkbenchShell>

      {/* Global Centered CommandPalette (Paper & Ink Light) */}
      <CommandPalette
        testID="global-command-palette"
        open={app.commandOpen()}
        onClose={app.closeCommandPalette}
        actions={app.commandActions}
        activeScreen={app.route()}
        activeBotId={app.activeBot()}
      />
    </View>
  );
}

mount(App);
