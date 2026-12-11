import { effect, keymap, mount, View } from "nsh";
import { ArtifactPreviewSlot, createDroneApp } from "./src/app";
import { language } from "./src/i18n";
import { InlineBanner, V2Button } from "./src/primitives";
import { CommandPalette } from "./src/screens/command";
import { ConversationScreen } from "./src/screens/conversation";
import { HomeScreen } from "./src/screens/home";
import { KnowledgeScreen } from "./src/screens/knowledge";
import { LiteratureScreen } from "./src/screens/literature";
import { OpsDrawer } from "./src/screens/ops";
import { SettingsSheet } from "./src/screens/settings";
import { WorkbenchShell } from "./src/screens/shell";
import { applyDroneTheme, palette } from "./src/theme";

applyDroneTheme();

export function App() {
  const app = createDroneApp();

  effect(() => () => app.dispose());

  // Register native desktop/hardware-keyboard shortcuts (auto-unbound on component teardown)
  keymap.bind({
    "mod+k": () => app.toggleCommandPalette(),
    "mod+1": () => app.setRoute("home"),
    "mod+2": () => app.openConversation(),
    "mod+3": () => app.setRoute("knowledge"),
    "mod+4": () => app.setRoute("literature"),
    "mod+n": () => {
      void app.createNewSession();
    },
    "mod+,": () => app.openSettings(),
    "mod+shift+l": () => app.toggleTheme(),
  });

  const isZh = () => language() === "zh";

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

      {/* Unified Coplanar 3-Pane Workbench Shell + 4 Native Screens */}
      <WorkbenchShell
        testID="drone-workbench-shell"
        route={app.route()}
        onRouteChange={app.setRoute}
        sessions={app.sessions()}
        activeSessionId={app.activeSessionId()}
        onNewSession={() => {
          void app.createNewSession();
        }}
        onSelectSession={app.openSession}
        onArchiveSession={(id) => {
          void app.archiveSession(id);
        }}
        activeBot={app.activeBot()}
        onSelectBot={(botId) => app.activeBot.set(botId)}
        workspaceFiles={app.workspaceFiles()}
        onSelectFile={app.openFilePreview}
        contextUsage={app.contextUsage()}
        stageSummary={app.stageSummary()}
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
        inspectorTab={app.inspectorTab()}
        onInspectorTabChange={(tab) => app.inspectorTab.set(tab)}
        sidebarOpen={app.sidebarOpen()}
        onSidebarOpenChange={(open) => app.sidebarOpen.set(open)}
        inspectorOpen={app.inspectorOpen()}
        onInspectorOpenChange={(open) => {
          app.inspectorOpen.set(open);
          if (!open) app.closeArtifactPreview();
        }}
        onOpenCommandPalette={app.openCommandPalette}
        onOpenOpsDrawer={() => app.openOps()}
        onOpenSettings={app.openSettings}
        driverKind={app.driverKind()}
        connectionState={app.connectionState()}
        activeModelLabel={app.activeModelLabel()}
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

          <If when={app.route() === "conversation" && Boolean(app.activeSessionId())}>
            <ConversationScreen
              testID="screen-conversation"
              client={app.client()}
              sessionId={app.activeSessionId()!}
              onOpenAttachment={app.openAttachmentPreview}
              onMetricsChange={(metrics) => app.lastPerfMetrics.set(metrics)}
              stressTrigger={app.stressTrigger()}
            />
          </If>

          <If when={app.route() === "knowledge"}>
            <KnowledgeScreen
              testID="screen-knowledge"
              client={app.client()}
              onOpenInConversation={app.citeKnowledgeInConversation}
            />
          </If>

          <If when={app.route() === "literature"}>
            <LiteratureScreen
              testID="screen-literature"
              client={app.client()}
              onAskDroneAboutPaper={app.askDroneAboutPaper}
            />
          </If>
        </View>
      </WorkbenchShell>

      {/* Global Overlays: OpsDrawer, SettingsSheet, CommandPalette */}
      <OpsDrawer
        testID="global-ops-drawer"
        open={app.opsOpen()}
        onClose={() => app.opsOpen.set(false)}
        client={app.client()}
        initialTab={app.opsTab()}
        onSelectBot={app.selectBotFromOps}
        onSelectProject={app.selectProjectFromOps}
      />

      <SettingsSheet
        testID="global-settings-sheet"
        open={app.settingsOpen()}
        onClose={app.closeSettings}
        client={app.client()}
        activeDriverKind={app.driverKind()}
        connectionState={app.connectionState()}
        onSwitchDriver={app.switchDriver}
      />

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
