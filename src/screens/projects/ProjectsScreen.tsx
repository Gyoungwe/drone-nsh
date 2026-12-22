import { matchesProjectScope, normalizeScopePath } from "../../app/job-project-scope";
import { effect, signal, View, windowSize } from "nsh";
import type {
  DroneClient,
  ProjectGoal,
  ProjectSpace,
  SessionSummary,
} from "../../client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { pageStyle } from "../../theme/page";
import { ProjectCreateModal } from "./ProjectCreateModal";
import { ProjectDetailPane, type ProjectNotice } from "./ProjectDetailPane";
import {
  buildDefaultProjectCwd,
  formatProjectSaveError,
  PROJECT_WIDE_STAGE_MIN,
  validateWorkspacePath,
} from "./project-helpers";
import { ProjectListPane } from "./ProjectListPane";
import { ProjectSwitcherBar } from "./ProjectSwitcherBar";

export { validateWorkspacePath } from "./project-helpers";

export interface ProjectsScreenProps {
  client: DroneClient;
  projects: readonly ProjectSpace[];
  activeCwd: string;
  sessions: readonly SessionSummary[];
  /** Available center stage width (defaults to windowSize().width when rendered standalone). */
  stageWidth?: number;
  onProjectsChange: (next: ProjectSpace[]) => void;
  onSelectProjectCwd: (cwd: string) => void;
  onSelectProject?: (project: ProjectSpace) => void;
  onOpenSession: (sessionId: string) => void;
  onCreateSessionInProject: (project: ProjectSpace) => void;
  testID?: string;
}

/**
 * First-class "Projects" screen (Paper Light adaptive workspace):
 * - Wide stage (>= 720px): 236px left project list (+ collapsible archived recovery) | breathable right detail surface.
 * - Narrow stage (< 720px): compact single-row top project switcher + 100% width detail surface (zero clipping).
 */
export function ProjectsScreen(props: ProjectsScreenProps) {
  const isZh = () => language() === "zh";
  const activeProjects = () => props.projects.filter((p) => !p.archived);
  const archivedProjects = () => props.projects.filter((p) => Boolean(p.archived));
  const isWide = () => (props.stageWidth ?? windowSize().width) >= PROJECT_WIDE_STAGE_MIN;

  const selectedId = signal<string | null>(
    activeProjects().find((p) => matchesProjectScope(p.cwd, props.activeCwd))?.id ??
      activeProjects()[0]?.id ??
      null,
  );
  let lastSyncedActiveCwd = normalizeScopePath(props.activeCwd);
  const archivedExpanded = signal<boolean>(false);

  // Rename / Migrate / Background / Archive state
  const renaming = signal<boolean>(false);
  const nameDraft = signal<string>("");
  const migrateOpen = signal<boolean>(false);
  const cwdDraft = signal<string>("");
  const editingBg = signal<boolean>(false);
  const bgDraft = signal<string>("");
  const confirmArchive = signal<boolean>(false);
  const archiving = signal<boolean>(false);

  // Create Project modal state
  const createOpen = signal<boolean>(false);
  const createName = signal<string>("");
  const createCwd = signal<string>("");
  const createCwdCustomized = signal<boolean>(false);
  const createBg = signal<string>("");
  const createTrusted = signal<boolean>(true);
  const createError = signal<string | null>(null);
  const creating = signal<boolean>(false);

  // Goals state
  const newGoalDraft = signal<string>("");
  const editingGoalId = signal<string | null>(null);
  const editingGoalDraft = signal<string>("");

  const notice = signal<ProjectNotice | null>(null);
  let goalSeq = 0;
  const choosing = signal(false);

  async function chooseFolder(create: boolean) {
    if (choosing()) return;
    const client = props.client;
    const project = selectedId();
    const current = () =>
      client === props.client && (create ? createOpen() : migrateOpen() && project === selectedId());
    choosing.set(true);
    try {
      if (!client.workspace.pickProjectFolder) throw Error();
      const path = await client.workspace.pickProjectFolder();
      if (!path || !current()) return;
      if (create) {
        createCwdCustomized.set(true);
        createCwd.set(path);
        createError.set(null);
      } else {
        cwdDraft.set(path);
        notice.set(null);
      }
    } catch {
      if (!current()) return;
      const text = isZh()
        ? "无法使用该文件夹，请重新选择或手动输入路径。"
        : "Choose another folder or enter its path.";
      if (create) createError.set(text);
      else notice.set({ tone: "err", text });
    } finally {
      choosing.set(false);
    }
  }

  const resetDrafts = (clearNewGoal = true) => {
    renaming.set(false); migrateOpen.set(false); editingBg.set(false);
    confirmArchive.set(false); editingGoalId.set(null); editingGoalDraft.set("");
    if (clearNewGoal) newGoalDraft.set("");
  };

  effect(() => {
    void props.client;
    notice.set(null);
    resetDrafts(false);
  });

  const selectedProject = (): ProjectSpace | null => {
    const list = activeProjects();
    const id = selectedId();
    return (
      list.find((p) => p.id === id) ??
      list.find((p) => matchesProjectScope(p.cwd, props.activeCwd)) ??
      list[0] ??
      null
    );
  };

  effect(() => {
    const normCwd = normalizeScopePath(props.activeCwd);
    if (normCwd !== lastSyncedActiveCwd) {
      lastSyncedActiveCwd = normCwd;
      const match = activeProjects().find((p) => matchesProjectScope(p.cwd, props.activeCwd));
      if (match && selectedId() !== match.id) { selectedId.set(match.id); resetDrafts(false); notice.set(null); }
    }
    const proj = selectedProject();
    if (proj) {
      if (selectedId() !== proj.id) selectedId.set(proj.id);
      if (!renaming()) nameDraft.set(proj.name);
      if (!migrateOpen()) cwdDraft.set(proj.cwd);
      if (!editingBg()) bgDraft.set(proj.background ?? "");
    }
  });

  const projectSessions = () => {
    const proj = selectedProject();
    if (!proj) return [];
    return props.sessions.filter((s) => !s.archived && matchesProjectScope(s.cwd, proj.cwd));
  };

  const selectProject = (proj: ProjectSpace) => {
    selectedId.set(proj.id); resetDrafts(); notice.set(null);
    nameDraft.set(proj.name); cwdDraft.set(proj.cwd); bgDraft.set(proj.background ?? "");
    props.onSelectProjectCwd(proj.cwd); props.onSelectProject?.(proj);
  };

  const persistProjectPatch = async (
    proj: ProjectSpace,
    patch: {
      name?: string;
      cwd?: string;
      goals?: readonly ProjectGoal[];
      trusted?: boolean;
      background?: string;
      archived?: boolean;
    },
    successMsg?: string | ((updated: ProjectSpace) => string),
  ): Promise<ProjectSpace | null> => {
    const activeClient = props.client;
    try {
      const updated = activeClient.ops.updateProject
        ? await activeClient.ops.updateProject(proj.id, patch)
        : { ...proj, ...patch };
      if (props.client !== activeClient) return null;
      const nextList = props.projects.map((p) => (p.id === proj.id ? updated : p));
      props.onProjectsChange(nextList);
      if (patch.cwd) {
        props.onSelectProjectCwd(updated.cwd);
        props.onSelectProject?.(updated);
      }
      if (successMsg) {
        const text = typeof successMsg === "function" ? successMsg(updated) : successMsg;
        if (text) notice.set({ tone: "ok", text });
      }
      return updated;
    } catch (err) {
      if (props.client !== activeClient) return null;
      notice.set({
        tone: "err",
        text: formatProjectSaveError(err, isZh(), patch.background !== undefined),
      });
      return null;
    }
  };

  const handleSaveRename = async () => {
    const proj = selectedProject();
    if (!proj) return;
    const trimmed = nameDraft().trim();
    if (!trimmed) {
      notice.set({
        tone: "err",
        text: isZh() ? "项目名称不能为空" : "Project name cannot be empty",
      });
      return;
    }
    if (trimmed === proj.name) {
      renaming.set(false);
      return;
    }
    const updated = await persistProjectPatch(
      proj,
      { name: trimmed },
      isZh() ? `已重命名为「${trimmed}」` : `Renamed project to "${trimmed}"`,
    );
    if (updated) {
      renaming.set(false);
    }
  };

  const handleMigrateCwd = async () => {
    const proj = selectedProject();
    if (!proj) return;
    const check = validateWorkspacePath(cwdDraft());
    if (!check.ok) {
      notice.set({
        tone: "err",
        text:
          check.reason === "empty"
            ? isZh()
              ? "工作目录路径不能为空"
              : "Working directory path cannot be empty"
            : isZh()
              ? "工作目录须为以 / 或 ~/ 开头的合法路径，且不能包含 .."
              : "Working directory must start with / or ~/ and cannot contain '..'",
      });
      return;
    }
    cwdDraft.set(check.normalized);
    if (check.normalized === proj.cwd) {
      migrateOpen.set(false);
      return;
    }
    const updated = await persistProjectPatch(
      proj,
      { cwd: check.normalized },
      (saved) =>
        isZh()
          ? `工作目录已迁移至 ${saved.cwd}`
          : `Working directory migrated to ${saved.cwd}`,
    );
    if (updated) {
      migrateOpen.set(false);
    }
  };

  const handleToggleTrusted = (trusted: boolean) => {
    const proj = selectedProject();
    if (!proj) return;
    void persistProjectPatch(proj, { trusted }, (updated) =>
      updated.trusted
        ? isZh()
          ? "已标记为受信任工作区"
          : "Marked as trusted workspace"
        : isZh()
          ? "已取消工作区信任标记"
          : "Workspace trust revoked",
    );
  };

  const handleSaveBackground = async () => {
    const proj = selectedProject();
    if (!proj) return;
    const updated = await persistProjectPatch(
      proj,
      { background: bgDraft().trim() },
      isZh() ? "已保存项目背景上下文" : "Project background context saved",
    );
    if (updated) {
      editingBg.set(false);
    }
  };

  const handleConfirmArchive = async () => {
    const proj = selectedProject();
    if (!proj || archiving()) return;
    const activeClient = props.client;
    archiving.set(true);
    try {
      await activeClient.ops.archiveProject(proj.id);
      if (props.client !== activeClient) return;
      const nextList = props.projects.map((p) =>
        p.id === proj.id ? { ...p, archived: true } : p,
      );
      props.onProjectsChange(nextList);
      resetDrafts();
      const nextProj = nextList.find((p) => !p.archived) ?? null;
      selectedId.set(nextProj?.id ?? null);
      if (nextProj) {
        props.onSelectProjectCwd(nextProj.cwd);
        props.onSelectProject?.(nextProj);
      } else {
        props.onSelectProjectCwd("");
      }
      notice.set({
        tone: "ok",
        text: isZh() ? `已归档项目「${proj.name}」` : `Archived project "${proj.name}"`,
      });
    } catch (err) {
      if (props.client !== activeClient) return;
      notice.set({
        tone: "err",
        text: actionError(err, "项目未归档，请重试。", "Could not archive the project. Try again."),
      });
    } finally {
      if (props.client === activeClient) archiving.set(false);
    }
  };

  const handleRestoreProject = async (proj: ProjectSpace) => {
    const restored = await persistProjectPatch(
      proj,
      { archived: false },
      isZh() ? `已恢复项目「${proj.name}」` : `Restored project "${proj.name}"`,
    );
    if (restored) {
      selectedId.set(restored.id);
      nameDraft.set(restored.name);
      cwdDraft.set(restored.cwd);
      bgDraft.set(restored.background ?? "");
      props.onSelectProjectCwd(restored.cwd);
      props.onSelectProject?.(restored);
    }
  };

  const handleOpenCreateModal = () => {
    createName.set("");
    createCwd.set("");
    createCwdCustomized.set(false);
    createBg.set("");
    createTrusted.set(true);
    createError.set(null);
    createOpen.set(true);
  };

  const handleCreateNameChange = (nextName: string) => {
    createName.set(nextName);
    if (!createCwdCustomized()) {
      createCwd.set(buildDefaultProjectCwd(nextName));
    }
  };

  const handleCreateCwdChange = (nextCwd: string) => {
    createCwdCustomized.set(true);
    createCwd.set(nextCwd);
  };

  const handleResetCreateCwd = () => {
    createCwdCustomized.set(false);
    createCwd.set(buildDefaultProjectCwd(createName()));
    createError.set(null);
  };

  const handleCreateProject = async () => {
    if (creating()) return;
    const name = createName().trim();
    if (!name) {
      createError.set(isZh() ? "请输入项目名称" : "Please enter a project name");
      return;
    }
    const effectiveCwd =
      !createCwd().trim() && !createCwdCustomized()
        ? buildDefaultProjectCwd(name)
        : createCwd();
    const pathCheck = validateWorkspacePath(effectiveCwd);
    if (!pathCheck.ok) {
      createError.set(
        pathCheck.reason === "empty"
          ? isZh()
            ? "工作目录路径不能为空"
            : "Working directory path cannot be empty"
          : isZh()
            ? "工作目录须为以 / 或 ~/ 开头的合法路径，且不能包含 .."
            : "Working directory must start with / or ~/ and cannot contain '..'",
      );
      return;
    }
    const activeClient = props.client;
    creating.set(true);
    createError.set(null);
    try {
      const created = await activeClient.ops.createProject({
        name,
        cwd: pathCheck.normalized,
        trusted: createTrusted(),
        background: createBg().trim() || undefined,
      });
      if (props.client !== activeClient) return;
      const nextList = [...props.projects, created];
      props.onProjectsChange(nextList);
      createOpen.set(false);
      selectProject(created);
      notice.set({
        tone: "ok",
        text: isZh() ? `已创建科研项目「${created.name}」` : `Created project "${created.name}"`,
      });
    } catch (err) {
      if (props.client !== activeClient) return;
      createError.set(
        actionError(
          err,
          "项目未创建，请检查名称和工作目录。",
          "Check the project name and folder and try again.",
        ),
      );
    } finally {
      if (props.client === activeClient) creating.set(false);
    }
  };

  const handleAddGoal = () => {
    const proj = selectedProject();
    const title = newGoalDraft().trim();
    if (!proj || !title) return;
    const nextGoals: ProjectGoal[] = [
      ...(proj.goals ?? []),
      { id: `goal-${Date.now()}-${++goalSeq}`, title, done: false },
    ];
    newGoalDraft.set("");
    void persistProjectPatch(proj, { goals: nextGoals });
  };

  const handleToggleGoal = (goalId: string) => {
    const proj = selectedProject();
    if (!proj) return;
    const nextGoals = (proj.goals ?? []).map((g) =>
      g.id === goalId ? { ...g, done: !g.done } : g,
    );
    void persistProjectPatch(proj, { goals: nextGoals });
  };

  const handleCommitGoalEdit = (goalId: string) => {
    const proj = selectedProject();
    const title = editingGoalDraft().trim();
    if (!proj || !title) {
      editingGoalId.set(null);
      editingGoalDraft.set("");
      return;
    }
    const nextGoals = (proj.goals ?? []).map((g) =>
      g.id === goalId ? { ...g, title } : g,
    );
    editingGoalId.set(null);
    editingGoalDraft.set("");
    void persistProjectPatch(proj, { goals: nextGoals });
  };

  const handleDeleteGoal = (goalId: string) => {
    const proj = selectedProject();
    if (!proj) return;
    if (editingGoalId() === goalId) {
      editingGoalId.set(null);
      editingGoalDraft.set("");
    }
    const nextGoals = (proj.goals ?? []).filter((g) => g.id !== goalId);
    void persistProjectPatch(proj, { goals: nextGoals });
  };

  return (
    <View
      testID={props.testID ?? "projects-screen"}
      style={{ ...pageStyle(), flexDirection: isWide() ? "row" : "column" }}
    >
      <If when={isWide()}>
        <ProjectListPane
          activeProjects={activeProjects()}
          archivedProjects={archivedProjects()}
          selectedProjectId={selectedProject()?.id ?? null}
          sessions={props.sessions}
          archivedExpanded={archivedExpanded()}
          onToggleArchived={() => archivedExpanded.set(!archivedExpanded())}
          onSelectProject={selectProject}
          onRestoreProject={(proj) => void handleRestoreProject(proj)}
          onOpenCreate={handleOpenCreateModal}
        />
      </If>

      <If when={!isWide()}>
        <ProjectSwitcherBar
          activeProjects={activeProjects()}
          archivedProjects={archivedProjects()}
          selectedProject={selectedProject()}
          sessions={props.sessions}
          onSelectProject={selectProject}
          onRestoreProject={(proj) => void handleRestoreProject(proj)}
          onOpenCreate={handleOpenCreateModal}
        />
      </If>

      <ProjectDetailPane
        project={selectedProject()}
        sessions={projectSessions()}
        archivedCount={archivedProjects().length}
        notice={notice()}
        renaming={renaming()}
        nameDraft={nameDraft()}
        onStartRename={() => {
          nameDraft.set(selectedProject()?.name ?? "");
          renaming.set(true);
        }}
        onNameDraftChange={(v) => nameDraft.set(v)}
        onSaveRename={() => void handleSaveRename()}
        onCancelRename={() => {
          nameDraft.set(selectedProject()?.name ?? "");
          renaming.set(false);
        }}
        migrateOpen={migrateOpen()}
        cwdDraft={cwdDraft()}
        choosing={choosing()}
        onToggleMigrate={() => {
          const next = !migrateOpen();
          migrateOpen.set(next);
          if (next) {
            cwdDraft.set(selectedProject()?.cwd ?? "");
            notice.set(null);
          }
        }}
        onCwdDraftChange={(v) => cwdDraft.set(v)}
        onPickMigrateFolder={() => void chooseFolder(false)}
        onCancelMigrate={() => {
          cwdDraft.set(selectedProject()?.cwd ?? "");
          migrateOpen.set(false);
        }}
        onConfirmMigrate={() => void handleMigrateCwd()}
        confirmArchive={confirmArchive()}
        archiving={archiving()}
        onToggleTrusted={handleToggleTrusted}
        onRequestArchive={() => confirmArchive.set(true)}
        onCancelArchive={() => confirmArchive.set(false)}
        onConfirmArchive={() => void handleConfirmArchive()}
        onCreateSession={props.onCreateSessionInProject}
        onOpenSession={props.onOpenSession}
        editingBg={editingBg()}
        bgDraft={bgDraft()}
        onStartEditBg={() => {
          bgDraft.set(selectedProject()?.background ?? "");
          editingBg.set(true);
        }}
        onBgDraftChange={(v) => bgDraft.set(v)}
        onCancelEditBg={() => {
          bgDraft.set(selectedProject()?.background ?? "");
          editingBg.set(false);
        }}
        onSaveBg={() => void handleSaveBackground()}
        newGoalDraft={newGoalDraft()}
        editingGoalId={editingGoalId()}
        editingGoalDraft={editingGoalDraft()}
        onNewGoalDraftChange={(v) => newGoalDraft.set(v)}
        onAddGoal={handleAddGoal}
        onToggleGoal={handleToggleGoal}
        onStartEditGoal={(goalId, title) => {
          editingGoalId.set(goalId);
          editingGoalDraft.set(title);
        }}
        onEditingGoalDraftChange={(v) => editingGoalDraft.set(v)}
        onSaveGoalEdit={handleCommitGoalEdit}
        onCancelGoalEdit={() => {
          editingGoalId.set(null);
          editingGoalDraft.set("");
        }}
        onDeleteGoal={handleDeleteGoal}
        onOpenCreate={handleOpenCreateModal}
      />

      <ProjectCreateModal
        open={createOpen()}
        name={createName()}
        cwd={createCwd()}
        cwdCustomized={createCwdCustomized()}
        background={createBg()}
        trusted={createTrusted()}
        error={createError()}
        creating={creating()}
        choosing={choosing()}
        onNameChange={handleCreateNameChange}
        onCwdChange={handleCreateCwdChange}
        onResetCwd={handleResetCreateCwd}
        onBackgroundChange={(v) => createBg.set(v)}
        onTrustedChange={(v) => createTrusted.set(v)}
        onPickFolder={() => void chooseFolder(true)}
        onSubmit={() => void handleCreateProject()}
        onClose={() => createOpen.set(false)}
      />
    </View>
  );
}
