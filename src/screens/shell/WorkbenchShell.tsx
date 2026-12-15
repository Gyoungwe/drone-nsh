import { computed, effect, horizontalSizeClass, keymap, signal, Text, View, windowSize } from "nsh";
import { Button, DockArea, ResizablePanel, ResizablePanelGroup, type DockAreaLayout, type DockAreaRef, type DockNode, type DockTab } from "nsh/base";
import { language, t } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { EditorialSheet, UiIcon, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette, RADIUS, scaledFontSize, shellBackdropStyle, surfaceProps, terminalTheme } from "../../theme";
import { isNarrowShellWidth, PAGE } from "../../theme/page";
import { MemorySources } from "../conversation/Sources";
import { sessionTitle, workspaceLabel } from "../conversation/layout";
import {
  buildDockPresetLayout, DOCK_PANEL_LABELS, DOCK_PANEL_OPTIONS, DOCK_PRESETS,
  dockPanelBackIntoLayout, isSinglePanelMinimalLayout, loadPersistedDockState,
  restoreDefaultDockState, savePersistedDockState, tearOutPanelFromLayout,
  toggleBottomTerminalLayout, type DockPanelId, type DockPresetId,
} from "./DockLayoutManager";
import { clampLeftSidebarWidth, clampRightInspectorWidth, loadPersistedPanelWidths, saveLeftSidebarWidth, saveRightInspectorWidth } from "./layout-persistence";
import { MobileTabBar } from "./MobileTabBar";
import { RightInspectorPane, type ArtifactPreviewInfo, type InspectorMode, type InspectorTodoItem } from "./RightInspectorPane";
import { SidebarPane, type ShellRoute } from "./SidebarPane";
import { StatusBar } from "./StatusBar";
import { shellStr } from "./strings";
import { TopBar } from "./TopBar";
import { resolveRailTestID, ROUTE_TITLES, type ViewportMode, type WorkbenchShellProps } from "./workbench-shell-types";

export type { ArtifactPreviewInfo, InspectorMode, InspectorTodoItem, ShellRoute, ViewportMode, WorkbenchShellProps };

/**
 * Drone v0.41 Native Workbench Shell ("Warm Alabaster x Soft Light Glass"):
 * Fixed left SidebarPane + 42px integrated TopBar + native `DockArea` research stage.
 */
export function WorkbenchShell(props: WorkbenchShellProps) {
  const internalSidebarOpen = signal(props.defaultSidebarOpen ?? true);
  const internalInspectorOpen = signal(props.defaultInspectorOpen ?? false);
  const internalTerminalOpen = signal(false);
  const mobileSessionsOpen = signal(false);
  const mobileInspectorOpen = signal(false);
  const leftWidth = signal<number>(PAGE.sidebar);
  const rightWidth = signal<number>(PAGE.inspector);
  const dismissedTabIds = signal<ReadonlySet<string>>(new Set());
  const dockPreset = signal<DockPresetId>("minimal");
  const dockLocked = signal(false);
  const zoomedPanel = signal<DockPanelId | null>(null);
  const dockLayout = signal<DockAreaLayout>({
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
  });
  let dockRef: DockAreaRef | null = null;
  let userMutatedDock = false;
  const isZh = () => language() === "zh";

  effect(() => {
    let disposed = false;
    const timer = setTimeout(() => {
      void loadPersistedPanelWidths().then(({ left, right }) => {
        if (disposed) return;
        if (left !== null) leftWidth.set(left);
        if (right !== null) rightWidth.set(right);
      });
      void loadPersistedDockState().then((saved) => {
        if (disposed || userMutatedDock || !saved) return;
        const savedBottomOpen = Boolean(saved.layout.bottom?.open);
        if (props.terminalOpen === undefined) internalTerminalOpen.set(savedBottomOpen);
        else if (savedBottomOpen !== props.terminalOpen) props.onTerminalOpenChange?.(savedBottomOpen);
        dockPreset.set(saved.preset);
        dockLocked.set(saved.locked);
        dockLayout.set(saved.layout);
      });
    }, 50);
    return () => { disposed = true; clearTimeout(timer); };
  });

  const isCompact = computed(() => {
    const mode = props.viewportMode ?? "auto";
    if (mode === "compact") return true;
    if (mode === "desktop") return false;
    return horizontalSizeClass() === "compact" || isNarrowShellWidth(windowSize().width);
  });

  const desktopSidebarOpen = () => (props.sidebarOpen !== undefined ? props.sidebarOpen : internalSidebarOpen());
  const inspectorSupported = () =>
    props.route === "conversation" || props.route === "projects" || props.route === "knowledge" || props.route === "literature" || Boolean(props.hasCustomInspector);
  const desktopInspectorOpen = () =>
    props.route === "settings" && !props.hasCustomInspector
      ? false
      : props.inspectorOpen !== undefined
        ? props.inspectorOpen
        : internalInspectorOpen() || Boolean(props.previewArtifact);
  const isTerminalOpen = () => (props.terminalOpen !== undefined ? props.terminalOpen : internalTerminalOpen());
  const hideInspectorToggle = () => props.route === "literature" || (props.route === "settings" && !props.hasCustomInspector);

  const persistCurrentDock = (layout: DockAreaLayout, preset = dockPreset(), locked = dockLocked()) =>
    savePersistedDockState({ version: 1, preset, locked, layout });

  effect(() => props.onSidebarWidthChange?.(!isCompact() && desktopSidebarOpen() ? leftWidth() : 0));
  effect(() => {
    const open = desktopInspectorOpen();
    props.onInspectorWidthChange?.(!isCompact() && open ? rightWidth() : 0);
  });
  const syncTerminalOpen = (next: boolean) => {
    if (props.terminalOpen === undefined) internalTerminalOpen.set(next);
    props.onTerminalOpenChange?.(next);
  };

  effect(() => {
    const open = isTerminalOpen();
    const cur = dockLayout();
    if (Boolean(cur.bottom?.open) !== open) dockLayout.set(toggleBottomTerminalLayout(cur, open));
  });
  const collectActivePanels = (n: DockNode | undefined | null): DockPanelId[] =>
    !n ? [] : n.type === "tabs"
      ? (n.panels[Math.min(Math.max(0, n.activeIndex ?? 0), Math.max(0, n.panels.length - 1))] ? [n.panels[Math.min(Math.max(0, n.activeIndex ?? 0), Math.max(0, n.panels.length - 1))] as DockPanelId] : [])
      : n.children.flatMap((c) => collectActivePanels(c));
  const visibleDockPanels = computed<ReadonlySet<DockPanelId>>(() => {
    if (isCompact()) return new Set<DockPanelId>(["stage"]);
    const zoom = zoomedPanel();
    if (zoom) return new Set<DockPanelId>([zoom]);
    const l = dockLayout();
    return new Set<DockPanelId>([...collectActivePanels(l.center), ...(l.left?.open ? collectActivePanels(l.left.layout) : []), ...(l.right?.open ? collectActivePanels(l.right.layout) : []), ...(l.bottom?.open ? collectActivePanels(l.bottom.layout) : [])]);
  });
  let lastNotifiedPanelsKey = "";
  effect(() => {
    const arr = Array.from(visibleDockPanels()).sort();
    const key = arr.join(",");
    if (key !== lastNotifiedPanelsKey) { lastNotifiedPanelsKey = key; props.onDockPanelsChange?.(arr); }
  });

  const toggleSidebar = () => {
    if (isCompact()) return mobileSessionsOpen.set(!mobileSessionsOpen());
    const next = !desktopSidebarOpen();
    if (props.sidebarOpen === undefined) internalSidebarOpen.set(next);
    props.onSidebarOpenChange?.(next);
  };

  const toggleInspector = () => {
    if (isCompact()) return mobileInspectorOpen.set(!mobileInspectorOpen());
    const next = !desktopInspectorOpen();
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(next);
    props.onInspectorOpenChange?.(next);
  };

  const toggleTerminal = () => {
    userMutatedDock = true;
    const next = !isTerminalOpen();
    syncTerminalOpen(next);
    const updated = toggleBottomTerminalLayout(dockLayout(), next);
    dockLayout.set(updated);
    persistCurrentDock(updated);
  };

  const applyDockPreset = (preset: DockPresetId) => {
    userMutatedDock = true;
    const nextLayout = buildDockPresetLayout(preset, {
      inspectorOpen: preset === "minimal" ? desktopInspectorOpen() : false,
      rightWidth: rightWidth(),
      terminalOpen: preset === "bio-coding",
    });
    dockPreset.set(preset);
    dockLayout.set(nextLayout);
    syncTerminalOpen(preset === "bio-coding");
    props.onDockPresetChange?.(preset);
    persistCurrentDock(nextLayout, preset, dockLocked());
    const meta = DOCK_PRESETS.find((p) => p.id === preset);
    droneToast.push({
      title: isZh() ? `已切换至「${meta?.labelZh ?? preset}」布局` : `Switched to ${meta?.labelEn ?? preset}`,
      description: isZh() ? meta?.descZh : meta?.descEn,
      tone: "info",
      durationMs: 2600,
    });
  };

  const toggleDockLocked = () => {
    userMutatedDock = true;
    const next = !dockLocked();
    dockLocked.set(next);
    persistCurrentDock(dockLayout(), dockPreset(), next);
    droneToast.push({
      title: next ? (isZh() ? "已锁定工作台布局" : "Workbench layout locked") : (isZh() ? "已解锁工作台布局" : "Workbench layout unlocked"),
      tone: "info",
      durationMs: 2200,
    });
  };

  const restoreDockDefault = () => {
    userMutatedDock = true;
    const fresh = restoreDefaultDockState(false);
    dockPreset.set(fresh.preset);
    dockLocked.set(fresh.locked);
    dockLayout.set(fresh.layout);
    zoomedPanel.set(null);
    if (props.inspectorOpen === undefined) internalInspectorOpen.set(false);
    props.onInspectorOpenChange?.(false);
    syncTerminalOpen(false);
    persistCurrentDock(fresh.layout, fresh.preset, fresh.locked);
    droneToast.push({ title: isZh() ? "布局已恢复默认" : "Layout restored to default", tone: "success", durationMs: 2600 });
  };

  keymap.bind({
    "mod+b": () => toggleSidebar(),
    "mod+shift+b": () => { if (!hideInspectorToggle()) toggleInspector(); },
    "mod+`": () => toggleTerminal(),
  });

  const activeSession = () => props.sessions.find((s) => s.id === props.activeSessionId && !s.archived) ?? null;
  const headerTitle = () =>
    props.route === "conversation" ? sessionTitle(activeSession()?.title ?? t("nav.conversation")) : t(ROUTE_TITLES[props.route]);
  const breadcrumbPrefix = () => (props.route === "conversation" && props.activeProjectName ? props.activeProjectName : undefined);
  const inspectorMode = (): InspectorMode =>
    props.hasCustomInspector ? "custom" : props.route === "knowledge" ? "knowledge" : props.route === "projects" ? "projects" : "conversation";
  const isRunning = () => Boolean(activeSession()?.running);

  const handleSelectSession = (sessionId: string) => {
    if (dismissedTabIds().has(sessionId)) { const next = new Set(dismissedTabIds()); next.delete(sessionId); dismissedTabIds.set(next); }
    props.onSelectSession(sessionId);
    if (isCompact()) mobileSessionsOpen.set(false);
  };
  const handleDismissSessionTab = (sessionId: string) => { const next = new Set(dismissedTabIds()); next.add(sessionId); dismissedTabIds.set(next); };
  const handleRouteChange = (next: ShellRoute) => { props.onRouteChange(next); if (isCompact()) mobileSessionsOpen.set(false); };

  const renderSidebar = (inSheet: boolean) => (
    <SidebarPane
      route={props.route} onRouteChange={handleRouteChange}
      sessions={props.sessions.map((s) => ({ ...s, title: sessionTitle(s.title) }))}
      projects={props.projects} activeSessionId={props.activeSessionId}
      onNewSession={() => { props.onNewSession(); if (isCompact()) mobileSessionsOpen.set(false); }}
      onNewSessionInProject={(cwd) => { (props.onNewSessionInProject ?? (() => props.onNewSession()))(cwd); if (isCompact()) mobileSessionsOpen.set(false); }}
      onSelectSession={handleSelectSession} onArchiveSession={props.onArchiveSession}
      onRenameSession={props.onRenameSession} onDeleteSession={props.onDeleteSession}
      onMoveSessionToProject={props.onMoveSessionToProject} onRenameProject={props.onRenameProject}
      onOpenProjectSpace={(target) => { if (props.onOpenProjectSpace) props.onOpenProjectSpace(target); else props.onRouteChange("projects"); if (isCompact()) mobileSessionsOpen.set(false); }}
      onNewProject={props.onNewProject} onOpenCommandPalette={props.onOpenCommandPalette}
      inSheet={inSheet} fillWidth={!inSheet}
    />
  );

  const renderInspector = (inSheet: boolean) => (
    <RightInspectorPane
      mode={inspectorMode()} workspaceFiles={props.workspaceFiles ?? []}
      onSelectFile={props.onSelectFile} onListSubdir={props.onListSubdir}
      recentArtifacts={props.recentArtifacts} contextUsage={props.contextUsage}
      stageSummary={props.stageSummary} todos={props.todos} subagents={props.subagents}
      onMentionFile={props.onMentionFile} onCopyFilePath={props.onCopyFilePath} onCompactContext={props.onCompactContext}
      linkedNotes={props.linkedNotes} matchedMemories={props.matchedMemories} linkedPapers={props.linkedPapers} onSelectLink={props.onSelectLink}
      computeHosts={props.computeHosts} computeJobs={props.computeJobs} onSendJobToAssistant={props.onSendJobToAssistant} onRefreshCompute={props.onRefreshCompute}
      isRunning={isRunning()}
      workspacePath={props.route === "conversation" ? workspaceLabel(props.workspacePath || activeSession()?.cwd || "") : (props.workspacePath ?? activeSession()?.cwd)}
      showLegacyMemory={props.showLegacyMemory} memoryItems={props.memoryItems} onSaveMemory={props.onSaveMemory}
      noteContext={props.noteContext} knowledgeDiffText={props.knowledgeDiffText}
      memoryProposals={props.memoryProposals} onResolveMemoryProposal={props.onResolveMemoryProposal}
      knowledgeProposals={props.knowledgeProposals} defaultPreviewProposalId={props.defaultPreviewProposalId}
      onPreviewKnowledgeProposal={props.onPreviewKnowledgeProposal} onResolveKnowledgeProposal={props.onResolveKnowledgeProposal}
      proposalError={props.proposalError} onClearProposalError={props.onClearProposalError}
      projects={props.projects} activeProjectCwd={props.activeProjectCwd}
      previewArtifact={props.previewArtifact} artifactPreviewSlot={props.artifactPreviewSlot} onCloseArtifactPreview={props.onCloseArtifactPreview}
      customSlot={props.customInspectorSlot} customTitle={props.customInspectorTitle} inSheet={inSheet}
    />
  );

  const renderDockPanel = (panelId: string) => {
    if (panelId === "stage") {
      return (
        <View testID="workbench-stage" style={{ ...surfaceProps("stage"), flex: 1, flexDirection: "column", minWidth: 0, minHeight: 0, borderRadius: RADIUS.panel, borderWidth: 1, overflow: "hidden" }}>
          <If when={isRunning()}><HorizonStreamBar testID="workbench-running-stream" active={true} height={2} /></If>
          <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
        </View>
      );
    }
    if (panelId === "inspector") {
      return (
        <If when={dockPreset() === "bio-coding"}>
          <View testID={resolveRailTestID(props.route)} style={{ ...surfaceProps("chrome"), flex: 1, minHeight: 0, borderLeftWidth: 1, overflow: "hidden" }}>
            {renderInspector(true)}
            <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.activeSessionId} /></If>
          </View>
        </If>
      );
    }
    if (panelId === "terminal") {
      return (
        <View style={{ flex: 1, minHeight: 0 }}>
          <If when={isTerminalOpen()}>
            {(() => {
              const slot = props.terminalDockSlot;
              if (slot) return slot;
              const tt = terminalTheme();
              return (
                <View testID="dock-panel-terminal" style={{ flex: 1, backgroundColor: tt.background, borderTopWidth: 1, borderTopColor: tt.border, padding: 12, gap: 6 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt.foreground }}>{isZh() ? "嵌入式科研终端（柔雾暖纸模式）" : "Embedded Research Terminal (Soft Mist)"}</Text>
                    <V2Button size="xs" variant="ghost" onPress={toggleTerminal}>{isZh() ? "收起 ⌘`" : "Hide ⌘`"}</V2Button>
                  </View>
                  <Text style={{ fontSize: scaledFontSize(11.5), color: palette().inkMuted }}>{`${props.workspacePath || activeSession()?.cwd || "~"} $ ${isZh() ? "原生 PTY 终端槽位已就绪，支持自由停靠与撕出独立窗口。" : "Native PTY terminal slot ready for docking and tear-out."}`}</Text>
                </View>
              );
            })()}
          </If>
        </View>
      );
    }
    const isLit = panelId === "literature";
    const targetPanel: DockPanelId = isLit ? "literature" : "knowledge";
    const dockActive = computed(() => visibleDockPanels().has(targetPanel) && props.route !== targetPanel);
    const renderSplitFallback = () => (
      <View style={{ flex: 1, padding: 16, gap: 10 }}>
        <Text style={{ fontSize: scaledFontSize(13), fontWeight: "600", color: palette().ink }}>{isLit ? (isZh() ? "文献对照分屏" : "Literature Split") : (isZh() ? "知识笔记对照分屏" : "Knowledge Split")}</Text>
        <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>{isLit ? (isZh() ? "在左侧同步阅读论文 PDF 与批注，右侧保持科研对话不离场。" : "Read papers and annotations alongside your conversation.") : (isZh() ? "在左侧对照编辑知识笔记与手册，随时引用到右侧科研对话。" : "Compare knowledge notes and manuals alongside your stage.")}</Text>
        <View style={{ flexDirection: "row", gap: 8 }}><V2Button size="xs" variant="secondary" onPress={() => handleRouteChange(targetPanel)}>{isLit ? (isZh() ? "前往文献书架" : "Open Literature") : (isZh() ? "前往知识库" : "Open Knowledge")}</V2Button></View>
      </View>
    );
    return (
      <View testID={`dock-panel-${panelId}`} style={{ ...surfaceProps("stage"), flex: 1, minHeight: 0, borderRadius: RADIUS.panel, borderWidth: 1, overflow: "hidden" }}>
        <If when={dockActive()} else={renderSplitFallback()}>
          {(() => (isLit ? props.literatureDockSlot : props.knowledgeDockSlot) ?? renderSplitFallback())()}
        </If>
      </View>
    );
  };

  const isMinimalStage = () => isSinglePanelMinimalLayout(dockLayout());

  const renderDockTab = (tab: DockTab) => {
    if (isMinimalStage() && tab.panel === "stage") return <View style={{ height: 0, width: 0 }} />;
    const label = DOCK_PANEL_LABELS[tab.panel as DockPanelId];
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4 }}>
        <Text style={{ fontSize: 11.5, fontWeight: tab.active ? "600" : "400", color: tab.active ? palette().ink : palette().inkMuted }}>
          {label ? (isZh() ? label.zh : label.en) : tab.panel}
        </Text>
        <Button testID={`dock-zoom-${tab.panel}`} accessibilityLabel={isZh() ? "放大聚焦" : "Toggle Zoom"} onPress={() => dockRef?.toggleZoom(tab.group)} style={{ padding: 2, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
          <UiIcon name="external-link" size={10} color={palette().inkSubtle} strokeWidth={1.6} />
        </Button>
        <If when={!dockLocked() && tab.panel !== "stage"}>
          <Button onPress={() => dockRef?.closePanel(tab.panel)} style={{ padding: 2 }}>
            <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.8} />
          </Button>
        </If>
      </View>
    );
  };

  return (
    <View testID={props.testID ?? "workbench-shell"} style={{ ...shellBackdropStyle(), flex: 1, width: "100%", height: "100%", flexDirection: "column" }}>
      <TopBar
        compact={isCompact()}
        sidebarOpen={isCompact() ? mobileSessionsOpen() : desktopSidebarOpen()} onToggleSidebar={toggleSidebar}
        inspectorOpen={isCompact() ? mobileInspectorOpen() : desktopInspectorOpen()} onToggleInspector={toggleInspector}
        inspectorSupported={inspectorSupported()} hideInspectorToggle={hideInspectorToggle()}
        breadcrumbPrefix={breadcrumbPrefix()} title={headerTitle()} isRunning={isRunning()} route={props.route}
        sessions={props.sessions} activeSessionId={props.activeSessionId} dismissedSessionTabIds={dismissedTabIds()}
        onSelectSession={handleSelectSession} onDismissSessionTab={handleDismissSessionTab}
        dockPreset={dockPreset()} onSelectDockPreset={applyDockPreset}
        dockLocked={dockLocked()} onToggleDockLocked={toggleDockLocked} onRestoreDockDefault={restoreDockDefault}
        terminalOpen={isTerminalOpen()} onToggleTerminal={toggleTerminal}
        zoomedPanel={zoomedPanel()} onExitZoom={() => dockRef?.toggleZoom()}
      />

      <If when={!isCompact()}>
        <View style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
          <ResizablePanelGroup
            testID="workbench-split-group"
            axis="horizontal"
            handleStyle={{ backgroundColor: "transparent", width: 1 }}
            renderHandle={(ctx) => {
              const isRightHandle = desktopInspectorOpen() && ((desktopSidebarOpen() && ctx.index === 1) || (!desktopSidebarOpen() && ctx.index === 0));
              return <View testID={isRightHandle ? "rail-resize" : "sidebar-resize"} style={{ height: 36, width: 3, borderRadius: RADIUS.pill, backgroundColor: palette().borderStrong }} />;
            }}
          >
            <ResizablePanel testID="workbench-left-panel" visible={desktopSidebarOpen()} fixed={true} size={leftWidth()} minSize={PAGE.sidebarMin} maxSize={PAGE.sidebarMax} onResize={(e) => { const c = clampLeftSidebarWidth(e.size); leftWidth.set(c); saveLeftSidebarWidth(c); }} style={{ flexDirection: "column", minHeight: 0, overflow: "hidden" }}>
              {renderSidebar(false)}
            </ResizablePanel>

            <ResizablePanel testID="workbench-center-panel" minSize={PAGE.stageMin} style={{ flexDirection: "column", minWidth: 0, minHeight: 0, padding: 6 }}>
              <DockArea
                ref={(r) => { dockRef = r; }}
                testID="workbench-dock-area"
                layout={dockLayout()}
                locked={dockLocked()}
                panels={DOCK_PANEL_OPTIONS}
                onLayoutChange={(e) => {
                  userMutatedDock = true;
                  const nextBottomOpen = Boolean(e.layout.bottom?.open);
                  if (nextBottomOpen !== isTerminalOpen()) syncTerminalOpen(nextBottomOpen);
                  dockLayout.set(e.layout);
                  persistCurrentDock(e.layout);
                }}
                onZoomChange={(e) => zoomedPanel.set((e.panel as DockPanelId | null) ?? null)}
                onPanelDropOutside={(e) => {
                  const pid = e.panel as DockPanelId;
                  if (pid === "stage") return;
                  userMutatedDock = true;
                  if (pid === "terminal") syncTerminalOpen(false);
                  const next = tearOutPanelFromLayout(dockLayout(), pid);
                  dockLayout.set(next);
                  persistCurrentDock(next);
                  props.onTearOutPanel?.(pid, e.screenPoint ? { x: e.screenPoint.x, y: e.screenPoint.y } : null);
                  droneToast.push({
                    title: isZh() ? "面板已独立撕出" : "Panel detached",
                    description: isZh() ? "可随时点击按钮将其回流到主舞台。" : "Click to re-dock back into the main workspace.",
                    tone: "info",
                    action: {
                      label: isZh() ? "回流主窗" : "Re-dock",
                      onPress: () => {
                        if (pid === "terminal") syncTerminalOpen(true);
                        const restored = dockPanelBackIntoLayout(dockLayout(), pid);
                        dockLayout.set(restored);
                        persistCurrentDock(restored);
                      },
                    },
                  });
                }}
                renderPanel={(p) => renderDockPanel(p.id)}
                renderTab={renderDockTab}
                renderDropIndicator={() => (
                  <View style={{ flex: 1, backgroundColor: palette().terminalTheme.selection, borderWidth: 2, borderColor: palette().primary, borderRadius: RADIUS.panel }} />
                )}
                tabBarStyle={isMinimalStage() ? { height: 0, overflow: "hidden" } : { backgroundColor: palette().surfaceSubtle, borderBottomWidth: 1, borderBottomColor: palette().border }}
                handleStyle={{ backgroundColor: "transparent", width: 4, height: 4 }}
                style={{ flex: 1, width: "100%", height: "100%" }}
              />
            </ResizablePanel>

            <ResizablePanel testID={resolveRailTestID(props.route)} visible={desktopInspectorOpen() && dockPreset() !== "bio-coding"} fixed={true} size={rightWidth()} minSize={PAGE.inspectorMin} maxSize={PAGE.inspectorMax} onResize={(e) => { const c = clampRightInspectorWidth(e.size); rightWidth.set(c); saveRightInspectorWidth(c); }} style={{ ...surfaceProps("chrome"), flexDirection: "column", minHeight: 0, borderLeftWidth: 1, overflow: "hidden" }}>
              <View style={{ flex: 1, minHeight: 0 }}>
                {renderInspector(true)}
                <If when={props.route === "conversation" && !props.previewArtifact && !props.hasCustomInspector}><MemorySources session={props.activeSessionId} /></If>
              </View>
            </ResizablePanel>
          </ResizablePanelGroup>
        </View>
      </If>

      <If when={isCompact()}>
        <View testID="workbench-stage" style={{ ...surfaceProps("stage"), flex: 1, minWidth: 0, minHeight: 0 }}>
          <If when={isRunning()}><HorizonStreamBar testID="workbench-running-stream" active={true} height={2} /></If>
          <View style={{ flex: 1, minHeight: 0 }}>{props.children}</View>
          <MobileTabBar route={props.route} onRouteChange={handleRouteChange} />
        </View>
      </If>

      <If when={!isCompact() && (props.statusBarItems?.length ?? 0) > 0}>
        <StatusBar items={(props.statusBarItems ?? []).map((item) => item.id === "project" && workspaceLabel(item.label) !== item.label ? { ...item, label: workspaceLabel(item.label), detail: undefined } : item)} />
      </If>

      <If when={isCompact()}>
        <EditorialSheet testID="mobile-sessions-sheet" open={mobileSessionsOpen()} side="left" title={shellStr("mobile.sessionsTitle")} onClose={() => mobileSessionsOpen.set(false)}>{renderSidebar(true)}</EditorialSheet>
        <EditorialSheet testID="mobile-inspector-sheet" open={mobileInspectorOpen()} side="bottom" title={shellStr("mobile.inspectorTitle")} onClose={() => mobileInspectorOpen.set(false)}>
          {renderInspector(true)}
          <If when={props.route === "conversation" && !props.previewArtifact}><MemorySources session={props.activeSessionId} /></If>
        </EditorialSheet>
      </If>
    </View>
  );
}
