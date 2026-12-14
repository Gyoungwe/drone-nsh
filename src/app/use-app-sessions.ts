import { batch } from "nsh";
import type {
  ChatMessage,
  KnowledgeDocument,
  LiteratureRecord,
  ProjectSpace,
  WorkspaceEntry,
} from "../client";
import { language } from "../i18n";
import { routeToUsageKey, trackUsageEvent } from "../lib/usage-telemetry";
import type { ResearchComposerSubmitPayload } from "../screens/home";
import { noteBody } from "../screens/knowledge/notes";
import type { OpsTabId } from "../screens/ops";
import { toWorkspaceRelativeSubPath } from "../screens/projects/project-helpers";
import type { SettingsTabId } from "../screens/settings";
import type { ShellRoute } from "../screens/shell";
import type { InsectId } from "../theme";
import { defaultInspectorOpenForRoute, type DroneAppState } from "./app-helpers";
import type { AppClientSync } from "./use-app-client-sync";

export function createAppSessionActions(
  state: DroneAppState,
  sync: AppClientSync,
  deps: {
    readonly closeArtifactPreview: () => void;
    readonly invalidateArtifactPreview: () => void;
  },
) {
  let firstTurn: { sessionId: string; prompt: ResearchComposerSubmitPayload } | undefined;

  const takeFirstTurn = (sessionId: string) => {
    if (firstTurn?.sessionId !== sessionId) return;
    const { prompt } = firstTurn;
    firstTurn = undefined;
    return prompt;
  };

  const applyRouteAndInspectorDefault = (next: ShellRoute) => {
    const prev = state.route();
    batch(() => {
      state.route.set(next);
      state.inspectorOpen.set(defaultInspectorOpenForRoute(next));
      state.customInspector.set(null);
      if (next === "home") {
        state.todos.set([]);
      }
      if (next !== "conversation" && next !== "projects") {
        deps.invalidateArtifactPreview();
        state.previewArtifact.set(null);
      }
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

  const openSession = (sessionId: string) => {
    if (state.leavingBlocked()) return;
    sync.resetStreamContextFlag();
    const prev = state.route();
    const found = state.sessions().find((s) => s.id === sessionId);
    const targetCwd = found?.cwd || state.activeCwd();
    const switchingSession = state.activeSessionId() !== sessionId;
    batch(() => {
      state.activeSessionId.set(sessionId);
      state.stageSummary.set(undefined);
      if (switchingSession) {
        state.todos.set([]);
        state.contextUsage.set(
          sync.createEmptyContextUsage(state.models(), found?.model || state.selectedModelId()),
        );
      }
      if (found) {
        state.activeBot.set(found.botId);
        if (found.cwd) state.activeCwd.set(found.cwd);
      }
      state.route.set("conversation");
      state.inspectorOpen.set(true);
    });
    const cur = state.client();
    if (prev !== "conversation") {
      trackUsageEvent(cur, "ui", "screen:chat");
    }
    void sync.refreshSessionContext(sessionId, cur);
    if (targetCwd) {
      void sync.refreshWorkspaceFiles(targetCwd, cur);
    }
  };

  const createNewSession = async (options?: {
    title?: string;
    initialPrompt?: string;
    home?: ResearchComposerSubmitPayload;
    botId?: InsectId;
    cwd?: string;
  }) => {
    if (state.leavingBlocked()) return;
    const cur = state.client();
    const bot = options?.botId ?? state.activeBot();
    const cwd = options?.cwd ?? state.activeCwd();
    const created = await cur.sessions.create({
      cwd,
      title: options?.title,
      botId: bot,
      modelRef: options?.home?.modelId || undefined,
      thinkingLevel: options?.home?.thinkingLevel,
    });
    if (state.client() !== cur) return created;
    sync.resetStreamContextFlag();
    if (options?.home) firstTurn = { sessionId: created.id, prompt: options.home };
    batch(() => {
      if (!cwd) state.defaultCwd.set(created.cwd);
      state.activeBot.set(bot);
      state.activeCwd.set(cwd);
      state.sessions.update((list) => [created, ...list.filter((s) => s.id !== created.id)]);
      state.activeSessionId.set(created.id);
      state.stageSummary.set(undefined);
      state.todos.set([]);
      state.contextUsage.set(
        sync.createEmptyContextUsage(state.models(), options?.home?.modelId || state.selectedModelId()),
      );
      state.route.set("conversation");
      state.inspectorOpen.set(true);
    });
    void sync.refreshSessionContext(created.id, cur);
    void sync.refreshWorkspaceFiles(cwd, cur);

    if (options?.initialPrompt) {
      void cur.sessions.send(created.id, options.initialPrompt).catch(() => {});
    }
    return created;
  };

  const openConversation = () => {
    if (state.route() !== "conversation" && state.leavingBlocked()) return;
    const curId = state.activeSessionId();
    if (curId && state.sessions().some((s) => s.id === curId && !s.archived)) {
      applyRouteAndInspectorDefault("conversation");
      return;
    }
    const first = state.sessions().find((s) => !s.archived);
    if (first) {
      openSession(first.id);
    } else {
      void createNewSession();
    }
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
    if (tab) {
      state.settingsTab.set(tab);
    }
    setRoute("settings");
  };

  const createSessionInProject = (project: ProjectSpace) => {
    const isZh = language() === "zh";
    void createNewSession({
      cwd: project.cwd,
      title: isZh ? `${project.name} · 新研究` : `${project.name} · New Study`,
    });
  };

  const selectProjectCwd = (cwd: string) => {
    const cur = state.client();
    state.activeCwd.set(cwd);
    if (!cwd.trim()) {
      state.workspaceFiles.set([]);
      if (state.previewArtifact()) deps.closeArtifactPreview();
    }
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

  const selectProject = (project: ProjectSpace) => {
    selectProjectCwd(project.cwd);
  };

  const selectHomeProject = (project: ProjectSpace | null) => {
    selectProjectCwd(project ? project.cwd : "");
  };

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
      const title =
        rawTitle.length > 42 ? `${rawTitle.slice(0, 42)}…` : (rawTitle || undefined);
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
    const nextCwd = target?.cwd ?? projectIdOrCwd;
    if (nextCwd) {
      selectProjectCwd(nextCwd);
    }
    setRoute("projects");
  };

  const archiveSession = async (sessionId: string) => {
    const cur = state.client();
    await cur.sessions.archive(sessionId);
    if (state.client() !== cur) return;
    const nextList = state.sessions().map((s) =>
      s.id === sessionId ? { ...s, archived: true, running: false } : s,
    );
    batch(() => {
      state.sessions.set(nextList);
      if (state.activeSessionId() === sessionId) {
        const fallback = nextList.find((s) => !s.archived);
        state.activeSessionId.set(fallback?.id ?? null);
        state.todos.set([]);
        if (!fallback && state.route() === "conversation") {
          applyRouteAndInspectorDefault("home");
        }
      }
    });
  };

  const renameSession = async (sessionId: string, title: string) => {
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
    const cur = state.client();
    if (cur.sessions.delete) {
      await cur.sessions.delete(sessionId);
    } else {
      await cur.sessions.archive(sessionId);
    }
    if (state.client() !== cur) return;
    const nextList = state.sessions().filter((s) => s.id !== sessionId);
    batch(() => {
      state.sessions.set(nextList);
      if (state.activeSessionId() === sessionId) {
        const fallback = nextList.find((s) => !s.archived);
        state.activeSessionId.set(fallback?.id ?? null);
        state.todos.set([]);
        if (!fallback && state.route() === "conversation") {
          applyRouteAndInspectorDefault("home");
        }
      }
    });
    void sync.refreshSessionsList(cur);
  };

  const moveSessionToProject = async (sessionId: string, targetCwd: string) => {
    const cur = state.client();
    if (!cur.sessions.moveToProject) return;
    const wasActive = state.activeSessionId() === sessionId;
    const res = await cur.sessions.moveToProject(sessionId, targetCwd);
    if (state.client() !== cur) return;
    const nextSessionId = res.sessionId || sessionId;
    const nextCwd = res.cwd ?? targetCwd;
    batch(() => {
      state.sessions.update((list) =>
        list.map((s) =>
          s.id === sessionId
            ? { ...s, id: nextSessionId, cwd: nextCwd, updatedAt: Date.now() }
            : s,
        ),
      );
      if (wasActive) {
        state.activeSessionId.set(nextSessionId);
        state.activeCwd.set(nextCwd);
      }
    });
    void sync.refreshSessionsList(cur);
    void sync.refreshIfCurrent(cur, () => cur.ops.listProjects(), (list) => state.projects.set(list));
    if (wasActive) {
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
      title: paper.title.length > 42 ? `${paper.title.slice(0, 42)}…` : paper.title,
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
    setRoute,
    openConversation,
    openSession,
    openSquadron,
    openSettings,
    takeFirstTurn,
    createNewSession,
    createNewSessionInProject,
    createSessionInProject,
    renameProject,
    openProjectSpace,
    selectProjectCwd,
    listWorkspaceSubdir,
    selectProject,
    selectHomeProject,
    forkFromMessage,
    submitFromHome,
    archiveSession,
    renameSession,
    deleteSession,
    moveSessionToProject,
    citeKnowledgeInConversation,
    askDroneAboutPaper,
    chatWithBot,
  };
}
