import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  ProjectGoal,
  ProjectSpace,
  SessionSummary,
} from "../../client";
import { language } from "../../i18n";
import { CountBadge, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface ProjectsScreenProps {
  client: DroneClient;
  projects: readonly ProjectSpace[];
  activeCwd: string;
  sessions: readonly SessionSummary[];
  onProjectsChange: (next: ProjectSpace[]) => void;
  onSelectProjectCwd: (cwd: string) => void;
  onOpenSession: (sessionId: string) => void;
  onCreateSessionInProject: (project: ProjectSpace) => void;
  testID?: string;
}

export function validateWorkspacePath(raw: string): { ok: true; normalized: string } | { ok: false; reason: "empty" | "invalid" } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "empty" };
  if (
    trimmed.includes("\0") ||
    !(trimmed.startsWith("/") || trimmed.startsWith("~/")) ||
    trimmed.split("/").includes("..")
  ) {
    return { ok: false, reason: "invalid" };
  }
  const normalized = trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
  return { ok: true, normalized };
}

/**
 * First-class "Projects" screen:
 * Left project space list | Right project details with Research Goals checklist,
 * working directory migration, and project-scoped sessions.
 */
export function ProjectsScreen(props: ProjectsScreenProps) {
  const isZh = () => language() === "zh";
  const selectedId = signal<string | null>(props.projects[0]?.id ?? null);
  const cwdDraft = signal<string>("");
  const newGoalDraft = signal<string>("");
  const editingGoalId = signal<string | null>(null);
  const editingGoalDraft = signal<string>("");
  const notice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  let goalSeq = 0;

  effect(() => {
    void props.client;
    notice.set(null);
    editingGoalId.set(null);
    editingGoalDraft.set("");
  });

  const selectedProject = (): ProjectSpace | null => {
    const id = selectedId();
    return (
      props.projects.find((p) => p.id === id) ??
      props.projects.find((p) => p.cwd === props.activeCwd) ??
      props.projects[0] ??
      null
    );
  };

  effect(() => {
    const proj = selectedProject();
    if (proj) {
      if (selectedId() !== proj.id) selectedId.set(proj.id);
      cwdDraft.set(proj.cwd);
    }
  });

  const projectSessions = () => {
    const proj = selectedProject();
    if (!proj) return [];
    return props.sessions.filter((s) => !s.archived && s.cwd === proj.cwd);
  };

  const persistProjectPatch = async (
    proj: ProjectSpace,
    patch: { cwd?: string; goals?: readonly ProjectGoal[] },
    successMsg?: string,
  ) => {
    const activeClient = props.client;
    try {
      const updated = activeClient.ops.updateProject
        ? await activeClient.ops.updateProject(proj.id, patch)
        : { ...proj, ...patch };
      if (props.client !== activeClient) return;
      const nextList = props.projects.map((p) => (p.id === proj.id ? updated : p));
      props.onProjectsChange(nextList);
      if (patch.cwd) {
        props.onSelectProjectCwd(updated.cwd);
      }
      if (successMsg) {
        notice.set({ tone: "ok", text: successMsg });
      }
    } catch (err) {
      if (props.client !== activeClient) return;
      notice.set({
        tone: "err",
        text: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleMigrateCwd = () => {
    const proj = selectedProject();
    if (!proj) return;
    const check = validateWorkspacePath(cwdDraft());
    if (!check.ok) {
      notice.set({
        tone: "err",
        text:
          check.reason === "empty"
            ? (isZh() ? "工作目录路径不能为空" : "Working directory path cannot be empty")
            : (isZh()
              ? "工作目录须为以 / 或 ~/ 开头的合法路径，且不能包含 .."
              : "Working directory must start with / or ~/ and cannot contain '..'"),
      });
      return;
    }
    cwdDraft.set(check.normalized);
    void persistProjectPatch(
      proj,
      { cwd: check.normalized },
      isZh() ? `工作目录已迁移至 ${check.normalized}` : `Working directory migrated to ${check.normalized}`,
    );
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

  return (
    <View
      testID={props.testID ?? "projects-screen"}
      style={{
        flex: 1,
        flexDirection: "row",
        backgroundColor: palette().canvas,
        padding: 18,
        gap: 16,
      }}
    >
      {/* Left: Project list */}
      <View
        testID="projects-list-pane"
        style={{
          width: 276,
          flexShrink: 0,
          gap: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "科研项目空间" : "Research Projects"}
          </Text>
          <CountBadge count={props.projects.length} />
        </View>

        <Scroll style={{ flex: 1 }} contentStyle={{ gap: 8 }}>
          <Each of={props.projects} key={(p) => p.id}>
            {(proj) => {
              const isSelected = () => selectedProject()?.id === proj().id;
              return (
                <Button
                  testID={`project-card-${proj().id}`}
                  selected={isSelected()}
                  onPress={() => {
                    selectedId.set(proj().id);
                    notice.set(null);
                    props.onSelectProjectCwd(proj().cwd);
                  }}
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
                        ? (isZh() ? "受信任" : "Trusted")
                        : (isZh() ? "未信任" : "Untrusted")}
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
        contentStyle={{ padding: 20, gap: 18 }}
      >
        <If when={Boolean(selectedProject())}>
          <View style={{ gap: 18 }}>
            {/* Header + Create Session in Project */}
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <View style={{ gap: 4, flex: 1 }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text
                    testID="project-detail-name"
                    style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}
                  >
                    {selectedProject()?.name ?? ""}
                  </Text>
                  <MetaTag tone={selectedProject()?.trusted ? "accent" : "warn"}>
                    {selectedProject()?.trusted
                      ? (isZh() ? "受信任工作区" : "Trusted Workspace")
                      : (isZh() ? "未信任" : "Untrusted")}
                  </MetaTag>
                </View>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}>
                  {selectedProject()?.cwd ?? ""}
                </Text>
              </View>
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

            <If when={notice() !== null}>
              <InlineBanner
                testID="project-notice-banner"
                tone={notice()?.tone ?? "ok"}
                title={notice()?.text ?? ""}
              />
            </If>

            {/* Working directory migration */}
            <View
              style={{
                paddingTop: 14,
                borderTopWidth: 1,
                borderTopColor: palette().border,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "工作目录与路径迁移" : "Working Directory & Path Migration"}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  testID="project-cwd-input"
                  value={cwdDraft()}
                  placeholder="/research/..."
                  onChange={(e) => cwdDraft.set(e.value)}
                  style={{
                    flex: 1,
                    height: 34,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    fontFamily: "monospace",
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    color: palette().ink,
                  }}
                />
                <V2Button
                  testID="project-migrate-cwd-btn"
                  variant="secondary"
                  size="sm"
                  onPress={handleMigrateCwd}
                >
                  {isZh() ? "迁移目录" : "Migrate Path"}
                </V2Button>
              </View>
            </View>

            {/* Research Goals Checklist */}
            <View
              testID="project-goals-section"
              style={{
                paddingTop: 14,
                borderTopWidth: 1,
                borderTopColor: palette().border,
                gap: 10,
              }}
            >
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
                    backgroundColor: palette().canvas,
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
                        backgroundColor: palette().canvas,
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
                              backgroundColor: palette().surface,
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

            {/* Project Sessions */}
            <View
              testID="project-sessions-section"
              style={{
                paddingTop: 14,
                borderTopWidth: 1,
                borderTopColor: palette().border,
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {isZh() ? "项目旗下会话" : "Project Sessions"}
                </Text>
                <CountBadge count={projectSessions().length} />
              </View>

              <If when={projectSessions().length === 0}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {isZh() ? "该项目暂无活跃会话，点击右上角即可新建研究。" : "No active sessions in this project yet."}
                </Text>
              </If>

              <Each of={projectSessions()} key={(s) => s.id}>
                {(sess) => {
                  const insect = () => INSECT_COLORS[sess().botId];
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
                        backgroundColor: palette().canvas,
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
    </View>
  );
}
