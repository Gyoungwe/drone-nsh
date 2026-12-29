import { openUrl, View, type JSX } from "nsh";
import { isPluginsChangedEvent, isSidecarStatusChangedEvent } from "../client";
import { ActiveSwarmPill, ConversationScreen } from "../screens/conversation";
import { classifyAttachmentKind } from "../screens/conversation/files";
import { isOpaqueSidecarId } from "../screens/literature/lazy-webview-html";
import { dispatchConversationLink } from "./artifact-path-resolver";
import { openSessionTabInMain, pruneCrossProjectSessionTabs, resolveFocusedDockSession } from "../screens/shell/main-dock-actions";
import { hasPanelRenderer, parsePanelKey, registerPanelRenderer, type PanelRenderer } from "../screens/shell/panel-registry";
import { ensureStageInMainLayout, isStageActiveInRegistry, revealStageForNewSession } from "../screens/shell/reveal-new-stage";
import type { ShellRoute } from "../screens/shell/SidebarPane";
import { restoreStage } from "../screens/shell/stage-dismiss";
import { workbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import { surfaceProps } from "../theme";
import { DockRegistryPanelContent } from "./DockPanelContent";
import { SidecarDockPanel } from "./SidecarDockPanel";
import { CustomViewDockPanel } from "../ui-custom/CustomViewDockPanel";
import { mcpAppsStore } from "../ui-custom/mcp-apps-store";
import { resolveWorkspaceFilePath } from "../screens/projects/project-helpers";
import { pathBasename as pathTail } from "../lib/format";
import { closeSidecarsForPlugin, normalizeSidecarOwnerPluginKey, openSidecarInDock, pruneCrossProjectSidecarPanels } from "./sidecar-layout";
import { openSidecarOrMcpAppFromLink } from "./sidecar-link";
import type { DroneAppController } from "./use-drone-app";
import type { createMemoryLifecycleWiring } from "./memory-lifecycle-wiring";
import { resolveSessionProjectCwd } from "./session-workspace-focus";
import type { createWave2Linkage } from "./wave2-linkage";
import { WorkspaceContextBanners } from "./WorkspaceContextBanners";

type Wave2LinkageController = ReturnType<typeof createWave2Linkage>;
type MemoryLifecycleWiringController = ReturnType<typeof createMemoryLifecycleWiring>;

export interface DockPanelRendererDeps {
  readonly app: DroneAppController;
  readonly linkage: Wave2LinkageController;
  readonly memoryWiring?: MemoryLifecycleWiringController;
  readonly stageWidth: () => number;
  readonly literatureRevision: () => number;
  readonly pendingProposalsCount: () => number;
  readonly onRevealSession: (sessionId: string) => void;
  readonly onOpenNoteInKnowledge: (notePath: string) => void;
  readonly onBumpLiteratureRevision: () => void;
  readonly onLaunchSwarm?: (prompt: string) => void;
}

/**
 * A real, fully interactive conversation living in any dock cell or window (Item #544).
 * Each instance owns its `sessionId`, its project folder, its Swarm pill, its own composer,
 * streaming, attachments and fork; all instances share one `DroneClient` subscription.
 * Pressing anywhere inside focuses it: the inspector and the active project follow.
 */
export function DockSessionPanel(props: {
  readonly app: DroneAppController;
  readonly linkage: Wave2LinkageController;
  readonly memoryWiring?: MemoryLifecycleWiringController;
  readonly sessionId: string;
  readonly testID?: string;
}) {
  const { app } = props;
  const session = () => app.sessions().find((s) => s.id === props.sessionId) ?? null;
  const cwd = () => resolveSessionProjectCwd(session(), app.projects(), app.activeCwd());
  const projectName = () => app.projects().find((p) => !p.archived && p.cwd === cwd())?.name;
  const focused = () => app.focusedSessionId() === props.sessionId;
  const forkFromHere: typeof app.forkFromMessage = (message) => {
    app.focusSession(props.sessionId);
    return app.forkFromMessage(message);
  };
  return (
    <View
      testID={props.testID ?? `dock-session-live-${props.sessionId}`}
      onMouseUp={() => {
        if (!focused()) app.focusSession(props.sessionId);
      }}
      style={{ ...surfaceProps("stage"), flex: 1, minWidth: 0, minHeight: 0, flexDirection: "column" }}
    >
      <WorkspaceContextBanners app={app} cwd={cwd()} showGroomSuggestion={focused()} />
      <ActiveSwarmPill
        testID={`dock-session-swarm-pill-${props.sessionId}`}
        active={true}
        client={app.client()}
        projectDir={cwd()}
        onOpenResearchPlan={() => {
          if (!focused()) app.focusSession(props.sessionId);
          app.openInspectorTab("swarm");
        }}
      />
      <ConversationScreen
        testID={`dock-conversation-${props.sessionId}`}
        active={true}
        focused={focused()}
        client={app.client()}
        sessionId={props.sessionId}
        project={projectName()}
        workspacePath={app.displayCwd(cwd())}
        computeHost={app.hosts().find((h) => h.online)?.label}
        optimisticEntry={app.optimisticEntry(props.sessionId)}
        onRetryOptimistic={app.retryOptimisticSession}
        pendingQuote={focused() ? props.linkage.pendingQuote() : null}
        workspaceFiles={focused() ? app.workspaceFiles() : []}
        selectedBot={session()?.botId ?? app.activeBot()}
        onSelectBot={(botId) => app.activeBot.set(botId)}
        models={app.models()}
        selectedModelId={app.selectedModelId()}
        onSelectModel={app.selectModel}
        onForkMessage={forkFromHere}
        onOpenLink={(url) =>
          dispatchConversationLink(url, {
            sessionId: props.sessionId,
            sessionCwd: session()?.cwd,
            activeCwd: cwd(),
            openExternalUrl: (u) => void openUrl(u),
            openSidecarLink: (u) => void openSidecarOrMcpAppFromLink({ registry: workbenchWindowRegistry, client: app.client(), url: u, cwd: session()?.cwd ?? cwd(), sessionId: props.sessionId, expectedSessionId: () => props.sessionId }).catch(() => {}),
            openLocalArtifact: (path, name, owner) =>
              app.openAttachmentPreview({ id: path, name, path, kind: classifyAttachmentKind(name || path) }, owner),
          })
        }
        onOpenAttachment={(att) => app.openAttachmentPreview(att, props.sessionId)}
        onOpenComputerUseSettings={() => app.openSettings("appearance")}
        onContextUsageChange={(usage) => app.syncContextUsage(props.sessionId, usage)}
        onTodosChange={(items) => app.syncSessionTodos(props.sessionId, items)}
        memoryTurnBindings={props.memoryWiring?.conversation}
      />
    </View>
  );
}

/** Builds the single app renderer for every first-class registry panel (main window and tear-off windows). */
export function createDockPanelRenderer(deps: DockPanelRendererDeps): PanelRenderer {
  return (panelKey, ctx): JSX.Element | undefined => {
    const parsed = parsePanelKey(panelKey);
    if (!parsed) return undefined;
    if (parsed.kind === "session" && parsed.arg) {
      return (
        <DockSessionPanel
          testID={ctx.windowId === "main" ? undefined : `tearoff-live-session-${parsed.arg}`}
          app={deps.app}
          linkage={deps.linkage}
          memoryWiring={deps.memoryWiring}
          sessionId={parsed.arg}
        />
      );
    }
    if (parsed.kind === "sidecar" && parsed.arg) {
      return (
        <SidecarDockPanel
          testID={ctx.windowId === "main" ? undefined : `tearoff-sidecar-${parsed.arg}`}
          instanceId={parsed.arg}
          app={deps.app}
          onReviewSnippet={({ text, locator }) => {
            const label = locator ? `[${locator}] ${text}` : text;
            deps.linkage.quoteToChat({ text: label });
          }}
        />
      );
    }
    if (parsed.kind === "custom-view" && parsed.arg) {
      return (
        <CustomViewDockPanel
          testID={ctx.windowId === "main" ? undefined : `tearoff-custom-view-${parsed.arg}`}
          viewId={parsed.arg}
          client={deps.app.client()}
          projectCwd={deps.app.activeCwd() || undefined}
          onSendPrompt={(prompt) => deps.linkage.quoteToChat({ text: prompt })}
          onOpenRoute={(route) => deps.app.setRoute(route as ShellRoute)}
          onOpenFile={(relPath) => {
            const cwd = deps.app.activeCwd();
            const full = cwd ? resolveWorkspaceFilePath(cwd, relPath) : relPath;
            deps.app.openFilePreview({ name: pathTail(relPath) || relPath, path: full, kind: "file" });
          }}
          onRunSkill={(slug, args) => deps.linkage.quoteToChat({ text: args ? `/skill:${slug} ${args}` : `/skill:${slug}` })}
          onOpenSettings={() => deps.app.openSettings("appearance")}
        />
      );
    }
    return <DockRegistryPanelContent deps={deps} panelKey={panelKey} parsed={parsed} windowId={ctx.windowId} />;
  };
}

/** Register Drone's live renderers for all first-class panels; returns the unregister function. */
export function registerDroneDockPanels(deps: DockPanelRendererDeps): () => void {
  const unregister = registerPanelRenderer(createDockPanelRenderer(deps));
  deps.app.setProjectSwitchHook((nextCwd, options) => {
    pruneCrossProjectSessionTabs(workbenchWindowRegistry, nextCwd, deps.app.sessions(), deps.app.projects(), options);
    pruneCrossProjectSidecarPanels({ registry: workbenchWindowRegistry, client: deps.app.client(), targetCwd: nextCwd });
  });
  deps.app.setNewSessionRevealHook({
    revealStage: (sessionId) => {
      revealStageForNewSession({ registry: workbenchWindowRegistry, sessionId });
    },
    isStageActive: () => isStageActiveInRegistry(workbenchWindowRegistry),
  });
  let disposed = false;
  const unwatchMcpAppsSafeMode = mcpAppsStore.watchSafeMode(deps.app.client());
  const unsubscribeSidecar = deps.app.client().events.subscribe((event) => {
    if (disposed) return;
    if (isPluginsChangedEvent(event) && event.status === "removed" && event.pluginKey) {
      closeSidecarsForPlugin({ registry: workbenchWindowRegistry, client: deps.app.client(), pluginKey: event.pluginKey });
      return;
    }
    if (!isSidecarStatusChangedEvent(event) || event.status !== "running") return;
    const evSid = typeof event.sessionId === "string" ? event.sessionId.trim() : "";
    const activeSid = (deps.app.activeSessionId() ?? "").trim();
    const cwd = (deps.app.activeCwd() ?? "").trim();
    const viewId = typeof event.viewId === "string" ? event.viewId.trim() : "";
    if (!evSid || !activeSid || evSid !== activeSid || !cwd || !viewId || !isOpaqueSidecarId(event.instanceId)) return;
    const pluginKey = normalizeSidecarOwnerPluginKey(event.pluginKey ?? "", viewId);
    void openSidecarInDock({
      registry: workbenchWindowRegistry,
      client: deps.app.client(),
      pluginKey,
      viewId,
      cwd,
      sessionId: evSid,
      expectedSessionId: () => (deps.app.activeSessionId() ?? "").trim(),
      focusIfOpen: false,
    });
  });
  return () => {
    disposed = true;
    unwatchMcpAppsSafeMode();
    unsubscribeSidecar();
    deps.app.setNewSessionRevealHook(undefined);
    deps.app.setProjectSwitchHook(undefined);
    unregister();
  };
}

/** True when a main-window `session:<id>` Dock tab is actively displayed and focused. */
export function isFocusedDockConversation(app: DroneAppController): boolean {
  return (
    resolveFocusedDockSession({
      layout: workbenchWindowRegistry.mainLayout(),
      route: app.route(),
      sessions: app.sessions(),
      activeSessionId: app.activeSessionId(),
      focusedSessionId: app.focusedSessionId(),
    }).effectiveRoute === "conversation"
  );
}

/** Open a session as a Dock `session:<id>` tab on desktop, or fall back to standard route open on phone. */
export function openSessionInDockOrRoute(app: DroneAppController, sessionId: string, phone: boolean): void {
  const found = app.sessions().find((s) => s.id === sessionId);
  if (!phone && hasPanelRenderer() && !sessionId.startsWith("optimistic-")) {
    if (!app.openSession(sessionId, { keepRoute: app.route() !== "conversation" })) return;
    openSessionTabInMain(workbenchWindowRegistry, sessionId, found?.title ?? "");
    app.focusSession(sessionId);
    return;
  }
  app.openSession(sessionId);
}

/** Focus `stage` before navigating to a non-conversation route so Dock tabs reveal the target screen. */
export function focusStageRoute(app: DroneAppController, next: ShellRoute, phone: boolean): void {
  if (!phone && next !== "conversation") {
    restoreStage();
    app.focusSession(null);
    workbenchWindowRegistry.setMainLayout(ensureStageInMainLayout(workbenchWindowRegistry.mainLayout()));
  }
  app.setRoute(next);
}
