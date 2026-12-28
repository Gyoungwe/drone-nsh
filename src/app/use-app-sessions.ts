import { batch } from "nsh";
import type { ChatMessage, KnowledgeDocument, LiteratureRecord, ProjectSpace, WorkspaceEntry } from "../client";
import { language } from "../i18n";
import { truncateGraphemes } from "../primitives/graphemes";
import { routeToUsageKey, trackUsageEvent } from "../lib/usage-telemetry";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import { noteBody } from "../screens/knowledge/notes";
import type { OpsTabId } from "../screens/ops";
import { toWorkspaceRelativeSubPath } from "../screens/projects/project-helpers";
import type { SettingsTabId } from "../screens/settings";
import type { ShellRoute } from "../screens/shell";
import type { InsectId } from "../theme";
import { isJobInProject, isSameProjectScope } from "./job-project-scope";
import { defaultInspectorOpenForRoute, type DroneAppState } from "./app-helpers";
import { bindOptimisticSessionActions, isOptimisticSessionId } from "./optimistic-session";
import { clearSessionActivity, clearTransientDoneActivity } from "./session-activity-store";
import { shouldCloseAttachmentPreviewOnFocusChange } from "./session-focus-helpers";
import { resolveSessionProjectCwd } from "./session-workspace-focus";
import type { AppClientSync } from "./use-app-client-sync";

export function createAppSessionActions(
  state: DroneAppState,
  sync: AppClientSync,
  deps: {
    readonly closeArtifactPreview: () => void;
    readonly invalidateArtifactPreview: () => void;
    readonly onDetachSession?: () => void;
    readonly onProjectSwitch?: (nextCwd: string, options?: { readonly focusStage?: boolean }) => void;
    readonly onSessionRemoved?: (sessionId: string) => void;
    readonly onRevealNewSession?: (pendingCreateId: string) => void;
    readonly isStageActiveForPending?: () => boolean;
    readonly onSilentReplaceSessionId?: (pendingCreateId: string, createdId: string | null) => void;
  },
) {
  const firstTurns = new Map<string, ResearchComposerSubmitPayload>();
  const clearActiveSessionState = () => {
    state.activeSessionId.set(null); state.stageSummary.set(undefined);
    state.todos.set([]); state.contextUsage.set(sync.createEmptyContextUsage());
    deps.onDetachSession?.();
  };
  const cleanupCrossProjectInspector = (targetCwd: string) => {
    const projectChanged = !isSameProjectScope(targetCwd, state.activeCwd());
    if (projectChanged && state.previewArtifact()) { deps.invalidateArtifactPreview(); state.previewArtifact.set(null); }
    const ci = state.customInspector();
    if (ci?.kind === "job-log" && (projectChanged || !isJobInProject(ci.job, targetCwd, state.sessions(), state.projects()))) {
      state.customInspector.set(null);
    }
  };

  const takeFirstTurn = (sessionId: string) => {
    const prompt = firstTurns.get(sessionId);
    if (!prompt) return;
    firstTurns.delete(sessionId);
    return prompt;
  };

  const applyRouteAndInspectorDefault = (next: ShellRoute) => {
    const prev = state.route();
    batch(() => {
      state.route.set(next);
      if (next !== "conversation") state.focusedSessionId?.set(null);
      state.inspectorOpen.set(defaultInspectorOpenForRoute(next));
      state.customInspector.set(null);
      if (next === "home") state.todos.set([]);
      if (next !== "conversation" && next !== "projects") { deps.invalidateArtifactPreview(); state.previewArtifact.set(null); }
    });
    if (next !== prev) {
      const uiKey = routeToUsageKey(next);
      if (uiKey) trackUsageEvent(state.client(), "ui", uiKey);
    }
    if (next === "projects" || next === "conversation") {
      void sync.refreshWorkspaceFiles(state.activeCwd(), state.client());
    } else if (next === "knowledge") {
      void sync.refreshKnowledgeProposals(state.client());
    }
    if ((next === "home" || next === "conversation") && (prev === "settings" || state.models().length === 0)) {
      void sync.refreshModels(state.client());
    }
  };

  const openSession = (sessionId: string, options?: { readonly keepRoute?: boolean }): boolean => {
    if (state.leavingBlocked()) return false;
    clearTransientDoneActivity(sessionId);
    sync.resetStreamContextFlag();
    const prev = state.route();
    const found = state.sessions().find((s) => s.id === sessionId);
    const targetCwd = found ? resolveSessionProjectCwd(found, state.projects(), state.activeCwd()) : state.activeCwd();
    const switchingSession = state.activeSessionId() !== sessionId;
    const projectChanged = !isSameProjectScope(targetCwd, state.activeCwd());
    batch(() => {
      cleanupCrossProjectInspector(targetCwd);
      if (switchingSession && shouldCloseAttachmentPreviewOnFocusChange(state.previewArtifact(), sessionId)) {
        deps.closeArtifactPreview();
      }
      if (projectChanged) deps.onProjectSwitch?.(targetCwd, { focusStage: false });
      state.activeSessionId.set(sessionId);
      state.stageSummary.set(undefined);
      if (switchingSession) {
        state.todos.set([]);
        state.contextUsage.set(sync.createEmptyContextUsage(state.models(), found?.model || state.selectedModelId()));
      }
      if (found) { state.activeBot.set(found.botId); if (targetCwd) state.activeCwd.set(targetCwd); }
      if (!options?.keepRoute) state.route.set("conversation");
      state.inspectorOpen.set(true);
    });
    const cur = state.client();
    if (prev !== "conversation") trackUsageEvent(cur, "ui", "screen:chat");
    // Perf P3: ConversationScreen calls `sessions.get(sessionId)` which already returns
    // `context` & `todos`; avoid firing a duplicate concurrent `contextUsage` RPC here.
    if (targetCwd) void sync.refreshWorkspaceFiles(targetCwd, cur);
    return true;
  };

  const { createNewSession, optimisticEntry, retryOptimisticSession, dismissOptimisticSession } =
    bindOptimisticSessionActions(state, sync, {
      onSetFirstTurn: (sessionId, prompt) => { firstTurns.set(sessionId, prompt); },
      onClearActiveSession: clearActiveSessionState,
      onBeforeProjectChange: (cwd) => { const changed = !isSameProjectScope(cwd, state.activeCwd()); cleanupCrossProjectInspector(cwd); if (changed) deps.onProjectSwitch?.(cwd, { focusStage: false }); },
      onCloseStaleAttachmentPreview: (sid) => { if (shouldCloseAttachmentPreviewOnFocusChange(state.previewArtifact(), sid)) deps.closeArtifactPreview(); },
      onRevealNewSession: deps.onRevealNewSession, isStageActiveForPending: deps.isStageActiveForPending, onSilentReplaceSessionId: deps.onSilentReplaceSessionId,
      onFallbackHome: () => applyRouteAndInspectorDefault("home"),
    });

  const openConversation = () => {
    if (state.route() !== "conversation" && state.leavingBlocked()) return;
    const curId = state.activeSessionId();
    if (curId && state.sessions().some((s) => s.id === curId && !s.archived)) {
      applyRouteAndInspectorDefault("conversation");
      return;
    }
    applyRouteAndInspectorDefault("home");
  };

  const setRoute = (next: ShellRoute) => {
    if (next !== "knowledge" && state.route() === "knowledge" && !state.canLeaveNote()) return;
    if (next !== state.route() && state.botDocClosingBlocked()) return;
    if (next === "conversation") {
      openConversation();
      return;
    }
    applyRouteAndInspectorDefault(next);
  };

  const openSquadron = (tab?: OpsTabId) => {
    if (tab === "projects") {
      setRoute("projects");
      return;
    }
    if (tab === "bots" || tab === "schedules" || tab === "compute") {
      if (tab !== state.squadronTab() && state.botDocClosingBlocked()) return;
      state.squadronTab.set(tab);
    }
    setRoute("squadron");
  };

  const openSettings = (tab?: SettingsTabId) => {
    if (tab) state.settingsTab.set(tab);
    setRoute("settings");
  };

  const createSessionInProject = (project: ProjectSpace) => {
    const isZh = language() === "zh";
    void createNewSession({ cwd: project.cwd, title: isZh ? `${project.name} · 新研究` : `${project.name} · New Study` });
  };

  const selectProjectCwd = (cwd: string, options?: { readonly detachEvenIfSameCwd?: boolean }) => {
    const cur = state.client();
    const changed = !isSameProjectScope(cwd, state.activeCwd());
    batch(() => {
      cleanupCrossProjectInspector(cwd);
      state.activeCwd.set(cwd);
      if (changed || options?.detachEvenIfSameCwd) {
        clearActiveSessionState();
        if (state.previewArtifact()) { deps.invalidateArtifactPreview(); state.previewArtifact.set(null); }
      }
      if (!cwd.trim()) { state.workspaceFiles.set([]); if (state.previewArtifact()) deps.closeArtifactPreview(); }
    });
    if (changed || options?.detachEvenIfSameCwd || !cwd.trim()) deps.onProjectSwitch?.(cwd);
    void sync.refreshWorkspaceFiles(cwd, cur);
    void sync.refreshSessionsList(cur);
  };

  const listWorkspaceSubdir = async (subPath: string): Promise<WorkspaceEntry[]> => {
    const cur = state.client();
    const cwd = state.activeCwd().trim();
    if (!cwd) return [];
    const rel = toWorkspaceRelativeSubPath(cwd, subPath);
    const entries = await cur.workspace.listFiles(cwd, rel || undefined);
    if (state.client() !== cur || state.activeCwd().trim() !== cwd) return [];
    return entries;
  };

  const selectProject = (project: ProjectSpace) => selectProjectCwd(project.cwd);
  const selectHomeProject = (project: ProjectSpace | null) => selectProjectCwd(project ? project.cwd : "");

  const forkFromMessage = (message: ChatMessage) => {
    const isZh = language() === "zh";
    const snippet = message.content.replaceAll(/\s+/g, " ").trim().slice(0, 32);
    const title = isZh
      ? `分叉 · ${snippet || "新分支"}`
      : `Fork · ${snippet || "New Branch"}`;
    const excerpt = message.content.replaceAll(/\s+/g, " ").trim().slice(0, 180);
    const prompt = isZh
      ? `从上一会话该节点分叉继续分析：\n> ${excerpt}`
      : `Continue analysis forked from previous message:\n> ${excerpt}`;
    void createNewSession({
      cwd: state.activeCwd(),
      botId: message.botId ?? state.activeBot(),
      title,
      initialPrompt: prompt,
    });
  };

  const submitFromHome = async (payload: ResearchComposerSubmitPayload) => {
    state.submittingHome.set(true);
    try {
      batch(() => {
        state.activeBot.set(payload.botId);
        state.selectedModelId.set(payload.modelId);
      });
      const rawTitle = payload.text.trim() || payload.attachments[0]?.name || "";
      const title = rawTitle ? truncateGraphemes(rawTitle, 43) : undefined;
      await createNewSession({
        title,
        home: payload,
        botId: payload.botId,
        cwd: payload.projectCwd,
      });
    } finally {
      state.submittingHome.set(false);
    }
  };

  const createNewSessionInProject = async (cwd: string) => createNewSession({ cwd });

  const renameProject = async (projectId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const cur = state.client();
    const updated = await cur.ops.updateProject(projectId, { name: trimmed });
    if (state.client() !== cur) return;
    state.projects.update((list) =>
      list.map((p) => (p.id === projectId ? { ...p, ...updated, name: updated.name || trimmed } : p)),
    );
  };

  const openProjectSpace = (projectIdOrCwd: string) => {
    if (state.leavingBlocked()) return;
    const target = state.projects().find(
      (p) => !p.archived && (p.id === projectIdOrCwd || p.cwd === projectIdOrCwd),
    );
    selectProjectCwd(target?.cwd ?? projectIdOrCwd, { detachEvenIfSameCwd: true });
    setRoute("projects");
  };

  const archiveSession = async (sessionId: string) => {
    if (isOptimisticSessionId(sessionId)) {
      dismissOptimisticSession(sessionId);
      return;
    }
    const cur = state.client();
    await cur.sessions.archive(sessionId);
    if (state.client() !== cur) return;
    clearSessionActivity(sessionId);
    const nextList = state.sessions().map((s) =>
      s.id === sessionId ? { ...s, archived: true, running: false } : s,
    );
    batch(() => {
      state.sessions.set(nextList);
      if (state.activeSessionId() === sessionId) {
        clearActiveSessionState();
        if (state.route() === "conversation") applyRouteAndInspectorDefault("home");
      } else {
        deps.onSessionRemoved?.(sessionId);
      }
    });
  };

  const renameSession = async (sessionId: string, title: string) => {
    if (isOptimisticSessionId(sessionId)) return;
    const trimmed = title.trim();
    if (!trimmed) return;
    const cur = state.client();
    const res = cur.sessions.rename
      ? await cur.sessions.rename(sessionId, trimmed)
      : { sessionId, title: trimmed };
    if (state.client() !== cur) return;
    const finalTitle = res.title || trimmed;
    state.sessions.update((list) =>
      list.map((s) => (s.id === sessionId ? { ...s, title: finalTitle } : s)),
    );
    void sync.refreshSessionsList(cur);
  };

  const deleteSession = async (sessionId: string) => {
    if (isOptimisticSessionId(sessionId)) {
      dismissOptimisticSession(sessionId);
      return;
    }
    const cur = state.client();
    if (cur.sessions.delete) {
      await cur.sessions.delete(sessionId);
    } else {
      await cur.sessions.archive(sessionId);
    }
    if (state.client() !== cur) return;
    clearSessionActivity(sessionId);
    const nextList = state.sessions().filter((s) => s.id !== sessionId);
    batch(() => {
      state.sessions.set(nextList);
      if (state.activeSessionId() === sessionId) {
        clearActiveSessionState();
        if (state.route() === "conversation") applyRouteAndInspectorDefault("home");
      } else {
        deps.onSessionRemoved?.(sessionId);
      }
    });
    void sync.refreshSessionsList(cur);
  };

  const moveSessionToProject = async (sessionId: string, targetCwd: string) => {
    if (isOptimisticSessionId(sessionId)) return;
    const cur = state.client();
    if (!cur.sessions.moveToProject) return;
    const res = await cur.sessions.moveToProject(sessionId, targetCwd);
    if (state.client() !== cur) return;
    const nextSessionId = res.sessionId || sessionId;
    if (nextSessionId !== sessionId) clearSessionActivity(sessionId);
    const nextCwd = res.cwd ?? targetCwd;
    const stillActive = state.activeSessionId() === sessionId;
    batch(() => {
      state.sessions.update((list) =>
        list.map((s) => (s.id === sessionId ? { ...s, id: nextSessionId, cwd: nextCwd, updatedAt: Date.now() } : s)),
      );
      if (stillActive) {
        cleanupCrossProjectInspector(nextCwd);
        state.activeSessionId.set(nextSessionId);
        state.activeCwd.set(nextCwd);
      }
      deps.onProjectSwitch?.(stillActive ? nextCwd : state.activeCwd(), { focusStage: false });
    });
    void sync.refreshSessionsList(cur);
    void sync.refreshIfCurrent(cur, () => cur.ops.listProjects(), (list) => state.projects.set(list));
    if (stillActive) {
      void sync.refreshSessionContext(nextSessionId, cur);
      void sync.refreshWorkspaceFiles(nextCwd, cur);
    }
  };

  const citeKnowledgeInConversation = (doc: KnowledgeDocument) => {
    const excerpt = noteBody(doc.content).replaceAll(/\s+/g, " ").trim().slice(0, 180);
    const isZh = language() === "zh";
    const prompt = isZh
      ? `请结合知识库文档「${doc.title}」（${doc.path}）继续分析：\n> ${excerpt}`
      : `Continue analysis referencing knowledge note "${doc.title}" (${doc.path}):\n> ${excerpt}`;
    void createNewSession({
      title: doc.title,
      initialPrompt: prompt,
      botId: "ant",
    });
  };

  const askDroneAboutPaper = (paper: LiteratureRecord) => {
    const isZh = language() === "zh";
    const prompt = isZh
      ? `请精读并核验文献《${paper.title}》（${paper.journal}, ${paper.year}, DOI: ${paper.doi}），提炼核心方法与可复现要点。`
      : `Critically review "${paper.title}" (${paper.journal}, ${paper.year}, DOI: ${paper.doi}) and extract reproducible methods.`;
    void createNewSession({
      title: truncateGraphemes(paper.title, 43),
      initialPrompt: prompt,
      botId: "dragonfly",
    });
  };

  const chatWithBot = (botId: InsectId) => {
    if (state.leavingBlocked()) return;
    state.activeBot.set(botId);
    const existing = state.sessions().find((s) => !s.archived && s.botId === botId);
    if (existing) {
      openSession(existing.id);
      return;
    }
    void createNewSession({ botId }).catch(() => {
      applyRouteAndInspectorDefault("home");
    });
  };

  return {
    setRoute, openConversation, openSession, openSquadron, openSettings, takeFirstTurn,
    createNewSession, optimisticEntry, retryOptimisticSession, dismissOptimisticSession,
    createNewSessionInProject, createSessionInProject, renameProject, openProjectSpace,
    selectProjectCwd, listWorkspaceSubdir, selectProject, selectHomeProject, forkFromMessage,
    submitFromHome, archiveSession, renameSession, deleteSession, moveSessionToProject,
    citeKnowledgeInConversation, askDroneAboutPaper, chatWithBot,
  };
}
