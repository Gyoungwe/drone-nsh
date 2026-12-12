import { pageStyle, PAGE } from "../../theme/page";
import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  ProjectGoal,
  ProjectRunBatch,
  ProjectSpace,
  SessionSummary,
} from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Switch,
  V2Button,
} from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface ProjectsScreenProps {
  client: DroneClient;
  projects: readonly ProjectSpace[];
  activeCwd: string;
  sessions: readonly SessionSummary[];
  onProjectsChange: (next: ProjectSpace[]) => void;
  onSelectProjectCwd: (cwd: string) => void;
  onSelectProject?: (project: ProjectSpace) => void;
  onOpenSession: (sessionId: string) => void;
  onCreateSessionInProject: (project: ProjectSpace) => void;
  testID?: string;
}

export function validateWorkspacePath(
  raw: string,
): { ok: true; normalized: string } | { ok: false; reason: "empty" | "invalid" } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (
    trimmed.includes("\0") ||
    !/^(?:~?\/|[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)/.test(trimmed) ||
    trimmed.split(/[\\/]/).includes("..")
  ) {
    return { ok: false, reason: "invalid" };
  }
  const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
  return { ok: true, normalized };
}

function batchDotColor(status: ProjectRunBatch["status"]): string {
  const p = palette();
  if (status === "running") return p.info;
  if (status === "done") return p.ok;
  return p.destructive;
}

function batchStatusLabel(status: ProjectRunBatch["status"], zh: boolean): string {
  if (status === "running") return zh ? "运行中" : "Running";
  if (status === "done") return zh ? "已完成" : "Done";
  return zh ? "失败" : "Failed";
}

/**
 * First-class "Projects" screen:
 * Left project space list (+ New Project) | Right project control console with
 * collapsible path migration, trust toggle, archive confirmation,
 * Card 1 (Project Background + Recent Run Batches), Card 2 (Research Goals),
 * and Card 3 (Project Sessions).
 */
export function ProjectsScreen(props: ProjectsScreenProps) {
  const isZh = () => language() === "zh";
  const activeProjects = () => props.projects.filter((p) => !p.archived);

  const selectedId = signal<string | null>(activeProjects()[0]?.id ?? null);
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
  const createBg = signal<string>("");
  const createTrusted = signal<boolean>(true);
  const createError = signal<string | null>(null);
  const creating = signal<boolean>(false);

  // Goals state
  const newGoalDraft = signal<string>("");
  const editingGoalId = signal<string | null>(null);
  const editingGoalDraft = signal<string>("");

  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  let goalSeq = 0;
  const choosing = signal(false);
  async function chooseFolder(create: boolean) {
    if (choosing()) return;
    const client = props.client;
    const project = selectedId();
    const current = () => client === props.client && (create ? createOpen() : migrateOpen() && project === selectedId());
    choosing.set(true);
    try {
      if (!client.workspace.pickProjectFolder) throw Error();
      const path = await client.workspace.pickProjectFolder();
      if (!path || !current()) return;
      if (create) {
        createCwd.set(path);
        createError.set(null);
      } else {
        cwdDraft.set(path);
        notice.set(null);
      }
    } catch {
      if (!current()) return;
      const text = isZh() ? "无法使用该文件夹，请重新选择或手动输入路径。" : "Choose another folder or enter its path.";
      if (create) createError.set(text);
      else notice.set({ tone: "err", text });
    } finally {
      choosing.set(false);
    }
  }

  effect(() => {
    void props.client;
    notice.set(null);
    migrateOpen.set(false);
    editingBg.set(false);
    confirmArchive.set(false);
    editingGoalId.set(null);
    editingGoalDraft.set("");
  });

  const selectedProject = (): ProjectSpace | null => {
    const list = activeProjects();
    const id = selectedId();
    return (
      list.find((p) => p.id === id) ??
      list.find((p) => p.cwd === props.activeCwd) ??
      list[0] ??
      null
    );
  };

  effect(() => {
    const proj = selectedProject();
    if (proj) {
      if (selectedId() !== proj.id) selectedId.set(proj.id);
      cwdDraft.set(proj.cwd);
      if (!editingBg()) bgDraft.set(proj.background ?? "");
    }
  });

  const projectSessions = () => {
    const proj = selectedProject();
    if (!proj) return [];
    return props.sessions.filter((s) => !s.archived && s.cwd === proj.cwd);
  };

  const selectProject = (proj: ProjectSpace) => {
    selectedId.set(proj.id);
    migrateOpen.set(false);
    editingBg.set(false);
    confirmArchive.set(false);
    notice.set(null);
    cwdDraft.set(proj.cwd);
    bgDraft.set(proj.background ?? "");
    props.onSelectProjectCwd(proj.cwd);
    props.onSelectProject?.(proj);
  };

  const persistProjectPatch = async (
    proj: ProjectSpace,
    patch: {
      cwd?: string;
      goals?: readonly ProjectGoal[];
      trusted?: boolean;
      background?: string;
    },
    successMsg?: string,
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
        notice.set({ tone: "ok", text: successMsg });
      }
      return updated;
    } catch (err) {
      if (props.client !== activeClient) return null;
      notice.set({
        tone: "err",
        text: actionError(err, "项目未保存，请检查工作目录后重试。", "Check the project folder and try saving again."),
      });
      return null;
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
    const updated = await persistProjectPatch(
      proj,
      { cwd: check.normalized },
      isZh()
        ? `工作目录已迁移至 ${check.normalized}`
        : `Working directory migrated to ${check.normalized}`,
    );
    if (updated) {
      migrateOpen.set(false);
    }
  };

  const handleToggleTrusted = (trusted: boolean) => {
    const proj = selectedProject();
    if (!proj) return;
    void persistProjectPatch(
      proj,
      { trusted },
      trusted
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
      const nextList = props.projects.filter((p) => p.id !== proj.id);
      props.onProjectsChange(nextList);
      confirmArchive.set(false);
      migrateOpen.set(false);
      editingBg.set(false);
      const nextProj = nextList.find((p) => !p.archived) ?? null;
      selectedId.set(nextProj?.id ?? null);
      if (nextProj) {
        props.onSelectProjectCwd(nextProj.cwd);
        props.onSelectProject?.(nextProj);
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

  const handleOpenCreateModal = () => {
    createName.set("");
    createCwd.set("");
    createBg.set("");
    createTrusted.set(true);
    createError.set(null);
    createOpen.set(true);
  };

  const handleCreateProject = async () => {
    if (creating()) return;
    const name = createName().trim();
    if (!name) {
      createError.set(isZh() ? "请输入项目名称" : "Please enter a project name");
      return;
    }
    const pathCheck = validateWorkspacePath(createCwd());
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
      createError.set(actionError(err, "项目未创建，请检查名称和工作目录。", "Check the project name and folder and try again."));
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
      return;
    }
    const nextGoals = (proj.goals ?? []).map((g) =>
      g.id === goalId ? { ...g, title } : g,
    );
    editingGoalId.set(null);
    void persistProjectPatch(proj, { goals: nextGoals });
  };

  const cardStyle = () => ({
    padding: 16,
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().canvas,
    gap: 12,
  });

  return (
    <View
      testID={props.testID ?? "projects-screen"}
      style={{ ...pageStyle(), flexDirection: "row" }}
    >
      {/* Left: Project list + New Project action */}
      <View
        testID="projects-list-pane"
        style={{
          width: 280,
          flexShrink: 0,
          gap: PAGE.gap,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "科研项目空间" : "Research Projects"}
            </Text>
            <CountBadge count={activeProjects().length} />
          </View>
          <V2Button
            testID="project-create-open-btn"
            variant="secondary"
            size="xs"
            onPress={handleOpenCreateModal}
          >
            {isZh() ? "+ 新建项目" : "+ New Project"}
          </V2Button>
        </View>

        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 8 }}>
          <Each of={activeProjects()} key={(p) => p.id}>
            {(proj) => {
              const isSelected = () => selectedProject()?.id === proj().id;
              return (
                <Button
                  testID={`project-card-${proj().id}`}
                  selected={isSelected()}
                  onPress={() => selectProject(proj())}
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: isSelected() ? palette().borderStrong : palette().border,
                    backgroundColor: isSelected() ? palette().surface : palette().surfaceSubtle,
                    padding: 12,
                    gap: 6,
                    alignItems: "stretch",
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flex: 1 }}>
                      {proj().name}
                    </Text>
                    <CountBadge count={proj().sessionCount} />
                  </View>
                  <Text
                    style={{
                      fontSize: 11,
                      fontFamily: "monospace",
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj().cwd}
                  </Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <MetaTag tone={proj().trusted ? "accent" : "warn"}>
                      {proj().trusted
                        ? isZh()
                          ? "受信任"
                          : "Trusted"
                        : isZh()
                          ? "未信任"
                          : "Untrusted"}
                    </MetaTag>
                    <MetaTag>
                      {`${(proj().goals ?? []).filter((g) => g.done).length}/${(proj().goals ?? []).length} ${isZh() ? "目标" : "goals"}`}
                    </MetaTag>
                  </View>
                </Button>
              );
            }}
          </Each>
        </Scroll>
      </View>

      {/* Right: Selected project details */}
      <Scroll
        testID="project-detail-pane"
        style={{
          flex: 1,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
        contentStyle={{ padding: 20, gap: PAGE.gap }}
      >
        <If when={selectedProject() === null}>
          <View style={{ paddingVertical: 48, alignItems: "center", gap: 10 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
              {isZh() ? "暂无活跃科研项目，点击左上角「+ 新建项目」开始。" : "No active research projects. Click '+ New Project' to create one."}
            </Text>
          </View>
        </If>

        <If when={Boolean(selectedProject())}>
          <View style={{ gap: 16 }}>
            {/* Header + Path + Lifecycle Controls */}
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                }}
              >
                <View style={{ gap: 4, flex: 1, minWidth: 220 }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <Text
                      testID="project-detail-name"
                      style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}
                    >
                      {selectedProject()?.name ?? ""}
                    </Text>
                    <MetaTag testID="project-trusted-badge" tone={selectedProject()?.trusted ? "accent" : "warn"}>
                      {selectedProject()?.trusted
                        ? isZh()
                          ? "受信任工作区"
                          : "Trusted Workspace"
                        : isZh()
                          ? "未信任"
                          : "Untrusted"}
                    </MetaTag>
                  </View>

                  {/* Path + Collapsed Migrate Path Trigger */}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <Text
                      testID="project-detail-cwd"
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontFamily: "monospace",
                        color: palette().inkSubtle,
                      }}
                    >
                      {selectedProject()?.cwd ?? ""}
                    </Text>
                    <V2Button
                      testID="project-migrate-toggle-btn"
                      variant="ghost"
                      size="xs"
                      onPress={() => {
                        const next = !migrateOpen();
                        migrateOpen.set(next);
                        if (next) {
                          cwdDraft.set(selectedProject()?.cwd ?? "");
                          notice.set(null);
                        }
                      }}
                    >
                      {migrateOpen()
                        ? isZh()
                          ? "收起迁移"
                          : "Close Migration"
                        : isZh()
                          ? "迁移目录"
                          : "Migrate Path"}
                    </V2Button>
                  </View>
                </View>

                {/* Lifecycle Actions: Trust Switch, Archive (with confirm), New Session */}
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                  <Switch
                    testID="project-trusted-switch"
                    checked={Boolean(selectedProject()?.trusted)}
                    label={isZh() ? "受信任工作区" : "Trusted"}
                    onCheckedChange={handleToggleTrusted}
                  />

                  <If when={!confirmArchive()}>
                    <V2Button
                      testID="project-archive-btn"
                      variant="ghost"
                      size="xs"
                      onPress={() => confirmArchive.set(true)}
                    >
                      {isZh() ? "归档" : "Archive"}
                    </V2Button>
                  </If>

                  <If when={confirmArchive()}>
                    <View
                      testID="project-archive-confirm-bar"
                      style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                    >
                      <V2Button
                        testID="project-archive-confirm-btn"
                        variant="destructive"
                        size="xs"
                        disabled={archiving()}
                        busy={archiving()}
                        onPress={() => void handleConfirmArchive()}
                      >
                        {isZh() ? "确认归档" : "Confirm Archive"}
                      </V2Button>
                      <V2Button
                        testID="project-archive-cancel-btn"
                        variant="ghost"
                        size="xs"
                        disabled={archiving()}
                        onPress={() => confirmArchive.set(false)}
                      >
                        {isZh() ? "取消" : "Cancel"}
                      </V2Button>
                    </View>
                  </If>

                  <V2Button
                    testID="project-new-session-btn"
                    variant="primary"
                    size="sm"
                    onPress={() => {
                      const p = selectedProject();
                      if (p) props.onCreateSessionInProject(p);
                    }}
                  >
                    {isZh() ? "在此项目新建研究" : "New Research Here"}
                  </V2Button>
                </View>
              </View>

              {/* Inline Path Migration Editor (hidden by default; expanded on demand) */}
              <If when={migrateOpen()}>
                <View
                  testID="project-migrate-inline-box"
                  style={{
                    flexDirection: "row",
                    flexWrap: "wrap",
                    alignItems: "center",
                    gap: 8,
                    padding: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().borderStrong,
                    backgroundColor: palette().canvas,
                  }}
                >
                  <Input
                    testID="project-cwd-input"
                    value={cwdDraft()}
                    placeholder="/research/..."
                    onChange={(e) => cwdDraft.set(e.value)}
                    onSubmit={() => void handleMigrateCwd()}
                    style={{
                      flex: 1,
                      minWidth: 160,
                      height: 32,
                      paddingHorizontal: 10,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surface,
                      fontFamily: "monospace",
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().ink,
                    }}
                  />
                  <V2Button testID="project-migrate-pick" variant="secondary" size="sm"
                    disabled={choosing()} onPress={() => void chooseFolder(false)}>
                    {isZh() ? "选择文件夹" : "Select folder"}
                  </V2Button>
                  <V2Button
                    testID="project-migrate-cancel-btn"
                    variant="ghost"
                    size="xs"
                    onPress={() => {
                      cwdDraft.set(selectedProject()?.cwd ?? "");
                      migrateOpen.set(false);
                    }}
                  >
                    {isZh() ? "取消" : "Cancel"}
                  </V2Button>
                  <V2Button
                    testID="project-migrate-cwd-btn"
                    variant="primary"
                    size="xs"
                    onPress={() => void handleMigrateCwd()}
                  >
                    {isZh() ? "确认迁移" : "Confirm"}
                  </V2Button>
                </View>
              </If>
            </View>

            <If when={notice() !== null}>
              <InlineBanner
                testID="project-notice-banner"
                tone={notice()?.tone ?? "ok"}
                title={notice()?.text ?? ""}
              />
            </If>

            {/* Card 1: Project Background Context & Recent Run Batches */}
            <View testID="project-background-card" style={cardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                    {isZh() ? "项目背景与运行批次" : "Project Context & Recent Batches"}
                  </Text>
                  <MetaTag>{isZh() ? "供项目助手参考" : "Project reference"}</MetaTag>
                </View>

                <If when={!editingBg()}>
                  <V2Button
                    testID="project-bg-edit-btn"
                    variant="ghost"
                    size="xs"
                    onPress={() => {
                      bgDraft.set(selectedProject()?.background ?? "");
                      editingBg.set(true);
                    }}
                  >
                    {isZh() ? "编辑背景" : "Edit Context"}
                  </V2Button>
                </If>
                <If when={editingBg()}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <V2Button
                      testID="project-bg-cancel-btn"
                      variant="ghost"
                      size="xs"
                      onPress={() => {
                        bgDraft.set(selectedProject()?.background ?? "");
                        editingBg.set(false);
                      }}
                    >
                      {isZh() ? "取消" : "Cancel"}
                    </V2Button>
                    <V2Button
                      testID="project-bg-save-btn"
                      variant="primary"
                      size="xs"
                      onPress={() => void handleSaveBackground()}
                    >
                      {isZh() ? "保存背景" : "Save"}
                    </V2Button>
                  </View>
                </If>
              </View>

              <If when={!editingBg()}>
                <Text
                  testID="project-bg-text"
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    lineHeight: 20,
                    color: selectedProject()?.background ? palette().inkMuted : palette().inkSubtle,
                  }}
                >
                  {selectedProject()?.background?.trim()
                    ? selectedProject()?.background
                    : isZh()
                      ? "点击「编辑背景」补充研究目标、方法和约束。"
                      : "No project background yet. Click 'Edit Context' to describe this research workspace for agents."}
                </Text>
              </If>

              <If when={editingBg()}>
                <Input
                  testID="project-bg-input"
                  multiline={true}
                  value={bgDraft()}
                  placeholder={
                    isZh()
                      ? "填写样本设计、核心假设、协变量规范或分析目标…"
                      : "Describe cohort design, hypotheses, covariates, or analysis standards…"
                  }
                  onChange={(e) => bgDraft.set(e.value)}
                  style={{
                    minHeight: 78,
                    padding: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().borderStrong,
                    backgroundColor: palette().surface,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    lineHeight: 20,
                    color: palette().ink,
                  }}
                />
              </If>

              {/* Recent Run Batches */}
              <View
                testID="project-batches-section"
                style={{
                  paddingTop: 10,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                    {isZh() ? "近期运行批次" : "Recent Run Batches"}
                  </Text>
                  <CountBadge count={(selectedProject()?.recentBatches ?? []).length} />
                </View>

                <If when={(selectedProject()?.recentBatches ?? []).length === 0}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                    {isZh() ? "暂无近期运行批次记录。" : "No recent run batches recorded."}
                  </Text>
                </If>

                <View style={{ gap: 6 }}>
                  <Each of={selectedProject()?.recentBatches ?? []} key={(b) => b.id}>
                    {(batch) => (
                      <View
                        testID={`project-batch-${batch().id}`}
                        style={{
                          paddingHorizontal: 10,
                          paddingVertical: 8,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().surface,
                          gap: 4,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, minWidth: 0 }}>
                            <View
                              style={{
                                width: 7,
                                height: 7,
                                borderRadius: RADIUS.pill,
                                backgroundColor: batchDotColor(batch().status),
                              }}
                            />
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.sm,
                                fontWeight: "500",
                                color: palette().ink,
                                flex: 1,
                                numberOfLines: 1,
                                textOverflow: "ellipsis",
                              }}
                            >
                              {batch().title}
                            </Text>
                          </View>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <MetaTag
                              tone={
                                batch().status === "running"
                                  ? "accent"
                                  : batch().status === "failed"
                                    ? "warn"
                                    : "default"
                              }
                            >
                              {batchStatusLabel(batch().status, isZh())}
                            </MetaTag>
                            <Text
                              style={{
                                fontSize: 11,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                                color: palette().inkSubtle,
                              }}
                            >
                              {batch().updatedAt}
                            </Text>
                          </View>
                        </View>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, paddingLeft: 14 }}>
                          {batch().summary}
                        </Text>
                      </View>
                    )}
                  </Each>
                </View>
              </View>
            </View>

            {/* Card 2: Research Goals Checklist */}
            <View testID="project-goals-section" style={cardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {isZh() ? "课题目标事项" : "Research Goals"}
                </Text>
                <MetaTag>
                  {`${(selectedProject()?.goals ?? []).filter((g) => g.done).length} / ${(selectedProject()?.goals ?? []).length}`}
                </MetaTag>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  testID="project-goal-add-input"
                  value={newGoalDraft()}
                  placeholder={isZh() ? "添加新的课题阶段目标…" : "Add a new research milestone…"}
                  onChange={(e) => newGoalDraft.set(e.value)}
                  onSubmit={handleAddGoal}
                  style={{
                    flex: 1,
                    height: 34,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().surface,
                    fontSize: TYPOGRAPHY.fontSize.sm,
                    color: palette().ink,
                  }}
                />
                <V2Button
                  testID="project-goal-add-btn"
                  variant="secondary"
                  size="sm"
                  disabled={!newGoalDraft().trim()}
                  onPress={handleAddGoal}
                >
                  {isZh() ? "添加目标" : "Add Goal"}
                </V2Button>
              </View>

              <View style={{ gap: 6 }}>
                <Each of={selectedProject()?.goals ?? []} key={(g) => g.id}>
                  {(goal) => (
                    <View
                      testID={`project-goal-${goal().id}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().surface,
                      }}
                    >
                      <Button
                        testID={`project-goal-toggle-${goal().id}`}
                        onPress={() => handleToggleGoal(goal().id)}
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: RADIUS.tag,
                          borderWidth: 1,
                          borderColor: goal().done ? palette().ink : palette().borderStrong,
                          backgroundColor: goal().done ? palette().ink : palette().surface,
                          alignItems: "center",
                          justifyContent: "center",
                        }}
                      >
                        <Text style={{ fontSize: 11, color: palette().primaryForeground }}>
                          {goal().done ? "✓" : ""}
                        </Text>
                      </Button>

                      <If when={editingGoalId() === goal().id}>
                        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Input
                            testID={`project-goal-edit-input-${goal().id}`}
                            value={editingGoalDraft()}
                            onChange={(e) => editingGoalDraft.set(e.value)}
                            onSubmit={() => handleCommitGoalEdit(goal().id)}
                            style={{
                              flex: 1,
                              height: 28,
                              paddingHorizontal: 8,
                              borderRadius: RADIUS.control,
                              borderWidth: 1,
                              borderColor: palette().borderStrong,
                              backgroundColor: palette().canvas,
                              fontSize: TYPOGRAPHY.fontSize.sm,
                              color: palette().ink,
                            }}
                          />
                          <V2Button
                            testID={`project-goal-save-${goal().id}`}
                            variant="primary"
                            size="xs"
                            onPress={() => handleCommitGoalEdit(goal().id)}
                          >
                            {isZh() ? "保存" : "Save"}
                          </V2Button>
                        </View>
                      </If>

                      <If when={editingGoalId() !== goal().id}>
                        <Text
                          style={{
                            flex: 1,
                            fontSize: TYPOGRAPHY.fontSize.sm,
                            color: goal().done ? palette().inkSubtle : palette().ink,
                          }}
                        >
                          {goal().title}
                        </Text>
                        <V2Button
                          testID={`project-goal-edit-${goal().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => {
                            editingGoalId.set(goal().id);
                            editingGoalDraft.set(goal().title);
                          }}
                        >
                          {isZh() ? "编辑" : "Edit"}
                        </V2Button>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            </View>

            {/* Card 3: Project Sessions */}
            <View testID="project-sessions-section" style={cardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {isZh() ? "项目旗下会话" : "Project Sessions"}
                </Text>
                <CountBadge count={projectSessions().length} />
              </View>

              <If when={projectSessions().length === 0}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {isZh()
                    ? "该项目暂无活跃会话，点击右上角「在此项目新建研究」即可开始。"
                    : "No active sessions in this project yet."}
                </Text>
              </If>

              <Each of={projectSessions()} key={(s) => s.id}>
                {(sess) => {
                  const insect = () => assistantTheme(sess().botId);
                  return (
                    <Button
                      testID={`project-session-${sess().id}`}
                      onPress={() => props.onOpenSession(sess().id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 9,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().surface,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1, minWidth: 0 }}>
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: RADIUS.pill,
                            backgroundColor: insect().fill,
                            borderWidth: 1,
                            borderColor: insect().stroke,
                          }}
                        />
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.sm,
                            color: palette().ink,
                            flex: 1,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {sess().title}
                        </Text>
                      </View>
                      <CountBadge count={sess().messageCount} />
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>
        </If>
      </Scroll>

      {/* Create Project Modal */}
      <EditorialModal
        open={createOpen()}
        testID="project-create-modal"
        title={isZh() ? "新建科研项目空间" : "New Research Project"}
        subtitle={
          isZh()
            ? "选择本地工作目录，可填写课题背景供项目助手参考。"
            : "Bind a workspace directory and optional research context for agents."
        }
        onClose={() => createOpen.set(false)}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button
              testID="project-create-cancel-btn"
              variant="ghost"
              size="sm"
              disabled={creating()}
              onPress={() => createOpen.set(false)}
            >
              {isZh() ? "取消" : "Cancel"}
            </V2Button>
            <V2Button
              testID="project-create-submit-btn"
              variant="primary"
              size="sm"
              disabled={creating()}
              busy={creating()}
              onPress={() => void handleCreateProject()}
            >
              {isZh() ? "创建项目" : "Create Project"}
            </V2Button>
          </View>
        }
      >
        <View style={{ gap: 10 }}>
          <If when={createError() !== null}>
            <InlineBanner
              testID="project-create-error"
              tone="err"
              title={createError() ?? ""}
            />
          </If>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "项目名称" : "Project Name"}
            </Text>
            <Input
              testID="project-create-name-input"
              value={createName()}
              placeholder={isZh() ? "例如：空间转录组肝肺轴队列" : "e.g. Spatial Liver-Lung Atlas"}
              onChange={(e) => createName.set(e.value)}
              style={{
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().ink,
              }}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "工作目录路径（绝对路径或 ~/）" : "Workspace Path (absolute or ~/)"}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Input
              testID="project-create-cwd-input"
              value={createCwd()}
              placeholder="/research/spatial-liver-lung"
              onChange={(e) => createCwd.set(e.value)}
              style={{
                flex: 1, minWidth: 0,
                height: 34,
                paddingHorizontal: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().canvas,
                fontFamily: "monospace",
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
              }}
            />
            <V2Button testID="project-create-pick" variant="secondary" size="sm"
              disabled={choosing()} onPress={() => void chooseFolder(true)}>
              {isZh() ? "选择文件夹" : "Select folder"}
            </V2Button>
            </View>
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "课题背景说明（可选）" : "Research Background (optional)"}
            </Text>
            <Input
              testID="project-create-bg-input"
              multiline={true}
              value={createBg()}
              placeholder={
                isZh()
                  ? "简述样本量、测序平台与核心科学问题…"
                  : "Briefly describe sample size, sequencing platform, and key questions…"
              }
              onChange={(e) => createBg.set(e.value)}
              style={{
                minHeight: 68,
                padding: 10,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().ink,
              }}
            />
          </View>

          <Switch
            testID="project-create-trusted-switch"
            checked={createTrusted()}
            label={isZh() ? "标记为受信任工作区" : "Mark as trusted workspace"}
            onCheckedChange={(v) => createTrusted.set(v)}
          />
        </View>
      </EditorialModal>
    </View>
  );
}
