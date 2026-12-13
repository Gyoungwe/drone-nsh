import { Scroll, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import {
  CountBadge,
  InlineBanner,
  MetaTag,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { EmptyState } from "../../primitives/Frames";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { batchDotColor, batchStatusLabel } from "./project-helpers";

export interface ProjectNotice {
  readonly tone: "ok" | "err";
  readonly text: string;
}

export interface ProjectDetailPaneProps {
  project: ProjectSpace | null;
  sessions: readonly SessionSummary[];
  archivedCount: number;
  notice: ProjectNotice | null;
  // Rename state
  renaming: boolean;
  nameDraft: string;
  onStartRename: () => void;
  onNameDraftChange: (value: string) => void;
  onSaveRename: () => void;
  onCancelRename: () => void;
  // Migrate state
  migrateOpen: boolean;
  cwdDraft: string;
  choosing: boolean;
  onToggleMigrate: () => void;
  onCwdDraftChange: (value: string) => void;
  onPickMigrateFolder: () => void;
  onCancelMigrate: () => void;
  onConfirmMigrate: () => void;
  // Trust & Archive & Session
  confirmArchive: boolean;
  archiving: boolean;
  onToggleTrusted: (trusted: boolean) => void;
  onRequestArchive: () => void;
  onCancelArchive: () => void;
  onConfirmArchive: () => void;
  onCreateSession: (project: ProjectSpace) => void;
  onOpenSession: (sessionId: string) => void;
  // Background
  editingBg: boolean;
  bgDraft: string;
  onStartEditBg: () => void;
  onBgDraftChange: (value: string) => void;
  onCancelEditBg: () => void;
  onSaveBg: () => void;
  // Goals
  newGoalDraft: string;
  editingGoalId: string | null;
  editingGoalDraft: string;
  onNewGoalDraftChange: (value: string) => void;
  onAddGoal: () => void;
  onToggleGoal: (goalId: string) => void;
  onStartEditGoal: (goalId: string, title: string) => void;
  onEditingGoalDraftChange: (value: string) => void;
  onSaveGoalEdit: (goalId: string) => void;
  onCancelGoalEdit: () => void;
  onDeleteGoal: (goalId: string) => void;
  // Empty state actions
  onOpenCreate: () => void;
}

/**
 * Paper Light editorial project detail surface:
 * - Zero box-in-box nesting: sits cleanly on warm paper canvas with crisp 1px hairline section dividers.
 * - Notice banner lives outside selected-project guard so archive-last confirmation is never lost.
 * - Unified EmptyState with embedded primary CTA when no active projects remain.
 * - Complete lifecycle & CRUD: inline rename, aligned xs path migration, trust toggle, archive,
 *   background edit, conditional recent batches, goals with delete & cancel-edit, and active sessions.
 */
export function ProjectDetailPane(props: ProjectDetailPaneProps) {
  const isZh = () => language() === "zh";

  return (
    <Scroll
      testID="project-detail-pane"
      style={{ flex: 1, minWidth: 0, backgroundColor: palette().canvas }}
      contentStyle={{
        paddingHorizontal: 4,
        paddingTop: 2,
        paddingBottom: PAGE.scrollBottom + 12,
        gap: 18,
      }}
    >
      {/* Always rendered outside selectedProject guard so last-project archive feedback is preserved */}
      <If when={props.notice !== null}>
        <InlineBanner
          testID="project-notice-banner"
          tone={props.notice?.tone ?? "ok"}
          title={props.notice?.text ?? ""}
        />
      </If>

      {/* Empty state using unified EmptyState primitive */}
      <If when={props.project === null}>
        <EmptyState
          testID="projects-empty-state"
          title={isZh() ? "暂无活跃科研项目" : "No active research projects"}
          hint={
            props.archivedCount > 0
              ? isZh()
                ? `当前有 ${props.archivedCount} 个已归档项目可一键恢复，或新建一个科研项目空间。`
                : `${props.archivedCount} archived project(s) can be restored, or create a new project space.`
              : isZh()
                ? "绑定本地工作目录，集中管理课题背景、阶段目标与研究会话。"
                : "Bind a local workspace folder to organize context, goals, and sessions."
          }
          action={
            <View style={{ marginTop: 8 }}>
              <V2Button
                testID="project-empty-create-btn"
                variant="primary"
                size="sm"
                onPress={props.onOpenCreate}
              >
                {isZh() ? "+ 新建项目" : "+ New Project"}
              </V2Button>
            </View>
          }
        />
      </If>

      <If when={Boolean(props.project)}>
        <View style={{ gap: 20 }}>
          {/* Header + Path + Lifecycle Controls */}
          <View style={{ gap: 12 }}>
            {/* Title + Inline Rename */}
            <If when={!props.renaming}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <Text
                  testID="project-detail-name"
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xl,
                    fontWeight: "600",
                    color: palette().ink,
                    flexShrink: 1,
                  }}
                >
                  {props.project?.name ?? ""}
                </Text>
                <V2Button
                  testID="project-rename-btn"
                  variant="ghost"
                  size="xs"
                  onPress={props.onStartRename}
                >
                  {isZh() ? "重命名" : "Rename"}
                </V2Button>
              </View>
            </If>

            <If when={props.renaming}>
              <View
                testID="project-rename-bar"
                style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}
              >
                <Input
                  testID="project-rename-input"
                  value={props.nameDraft}
                  placeholder={isZh() ? "输入新项目名称…" : "Enter project name…"}
                  onChange={(e) => props.onNameDraftChange(e.value)}
                  onSubmit={props.onSaveRename}
                  style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 180 }}
                />
                <V2Button
                  testID="project-rename-cancel-btn"
                  variant="ghost"
                  size="xs"
                  onPress={props.onCancelRename}
                >
                  {isZh() ? "取消" : "Cancel"}
                </V2Button>
                <V2Button
                  testID="project-rename-save-btn"
                  variant="primary"
                  size="xs"
                  onPress={props.onSaveRename}
                >
                  {isZh() ? "保存" : "Save"}
                </V2Button>
              </View>
            </If>

            {/* Path + Collapsed Migrate Trigger */}
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <Text
                testID="project-detail-cwd"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontFamily: "monospace",
                  color: palette().inkSubtle,
                  flexShrink: 1,
                }}
              >
                {props.project?.cwd ?? ""}
              </Text>
              <V2Button
                testID="project-migrate-toggle-btn"
                variant="ghost"
                size="xs"
                onPress={props.onToggleMigrate}
              >
                {props.migrateOpen
                  ? isZh()
                    ? "收起迁移"
                    : "Close Migration"
                  : isZh()
                    ? "迁移目录"
                    : "Migrate Path"}
              </V2Button>
            </View>

            {/* Lifecycle Action Row (wraps gracefully on narrow screens) */}
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <Switch
                  testID="project-trusted-switch"
                  checked={Boolean(props.project?.trusted)}
                  label={isZh() ? "受信任工作区" : "Trusted Workspace"}
                  onCheckedChange={props.onToggleTrusted}
                />

                <If when={!props.confirmArchive}>
                  <V2Button
                    testID="project-archive-btn"
                    variant="ghost"
                    size="xs"
                    onPress={props.onRequestArchive}
                  >
                    {isZh() ? "归档" : "Archive"}
                  </V2Button>
                </If>

                <If when={props.confirmArchive}>
                  <View
                    testID="project-archive-confirm-bar"
                    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                  >
                    <V2Button
                      testID="project-archive-confirm-btn"
                      variant="destructive"
                      size="xs"
                      disabled={props.archiving}
                      busy={props.archiving}
                      onPress={props.onConfirmArchive}
                    >
                      {isZh() ? "确认归档" : "Confirm Archive"}
                    </V2Button>
                    <V2Button
                      testID="project-archive-cancel-btn"
                      variant="ghost"
                      size="xs"
                      disabled={props.archiving}
                      onPress={props.onCancelArchive}
                    >
                      {isZh() ? "取消" : "Cancel"}
                    </V2Button>
                  </View>
                </If>
              </View>

              <V2Button
                testID="project-new-session-btn"
                variant="primary"
                size="sm"
                onPress={() => {
                  if (props.project) props.onCreateSession(props.project);
                }}
              >
                {isZh() ? "在此项目新建研究" : "New Research Here"}
              </V2Button>
            </View>

            {/* Inline Path Migration Box (unified size="xs" buttons) */}
            <If when={props.migrateOpen}>
              <View
                testID="project-migrate-inline-box"
                style={{
                  gap: 8,
                  padding: 12,
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().surface,
                }}
              >
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <Input
                    testID="project-cwd-input"
                    value={props.cwdDraft}
                    placeholder={
                      isZh()
                        ? "点「选择文件夹」或输入已授权目录路径…"
                        : "Select a folder or enter an authorized path…"
                    }
                    onChange={(e) => props.onCwdDraftChange(e.value)}
                    onSubmit={props.onConfirmMigrate}
                    style={{
                      ...fieldStyle({ density: "compact", tone: "canvas" }),
                      flex: 1,
                      minWidth: 160,
                      fontFamily: "monospace",
                    }}
                  />
                  <V2Button
                    testID="project-migrate-pick"
                    variant="secondary"
                    size="xs"
                    disabled={props.choosing}
                    onPress={props.onPickMigrateFolder}
                  >
                    {isZh() ? "选择文件夹" : "Select Folder"}
                  </V2Button>
                  <V2Button
                    testID="project-migrate-cancel-btn"
                    variant="ghost"
                    size="xs"
                    onPress={props.onCancelMigrate}
                  >
                    {isZh() ? "取消" : "Cancel"}
                  </V2Button>
                  <V2Button
                    testID="project-migrate-cwd-btn"
                    variant="primary"
                    size="xs"
                    onPress={props.onConfirmMigrate}
                  >
                    {isZh() ? "确认迁移" : "Confirm"}
                  </V2Button>
                </View>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {isZh()
                    ? "可点击「选择文件夹」选取本地目录，或手动输入以 / 或 ~/ 开头的已授权目录路径。"
                    : "Click 'Select Folder' or enter an authorized path starting with / or ~/."}
                </Text>
              </View>
            </If>
          </View>

          {/* Section 1: Project Background (+ Conditional Recent Run Batches) */}
          <View
            testID="project-background-card"
            style={{
              paddingTop: 16,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 10,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {isZh() ? "项目背景" : "Project Context"}
                </Text>
                <MetaTag>{isZh() ? "供项目助手参考" : "Project reference"}</MetaTag>
              </View>

              <If when={!props.editingBg}>
                <V2Button
                  testID="project-bg-edit-btn"
                  variant="ghost"
                  size="xs"
                  onPress={props.onStartEditBg}
                >
                  {isZh() ? "编辑背景" : "Edit Context"}
                </V2Button>
              </If>
              <If when={props.editingBg}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <V2Button
                    testID="project-bg-cancel-btn"
                    variant="ghost"
                    size="xs"
                    onPress={props.onCancelEditBg}
                  >
                    {isZh() ? "取消" : "Cancel"}
                  </V2Button>
                  <V2Button
                    testID="project-bg-save-btn"
                    variant="primary"
                    size="xs"
                    onPress={props.onSaveBg}
                  >
                    {isZh() ? "保存背景" : "Save"}
                  </V2Button>
                </View>
              </If>
            </View>

            <If when={!props.editingBg}>
              <Text
                testID="project-bg-text"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  lineHeight: 21,
                  color: props.project?.background?.trim() ? palette().inkMuted : palette().inkSubtle,
                }}
              >
                {props.project?.background?.trim()
                  ? props.project?.background
                  : isZh()
                    ? "点击「编辑背景」补充研究目标、样本设计与分析约束。"
                    : "No project background yet. Click 'Edit Context' to describe this workspace for agents."}
              </Text>
            </If>

            <If when={props.editingBg}>
              <Input
                testID="project-bg-input"
                multiline={true}
                value={props.bgDraft}
                placeholder={
                  isZh()
                    ? "填写样本设计、核心假设、协变量规范或分析目标…"
                    : "Describe cohort design, hypotheses, covariates, or analysis standards…"
                }
                onChange={(e) => props.onBgDraftChange(e.value)}
                style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 80, lineHeight: 20 }}
              />
            </If>

            {/* Recent Run Batches: conditionally rendered ONLY when data exists */}
            <If when={(props.project?.recentBatches ?? []).length > 0}>
              <View
                testID="project-batches-section"
                style={{
                  marginTop: 6,
                  paddingTop: 12,
                  borderTopWidth: 1,
                  borderTopColor: palette().border,
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                    {isZh() ? "近期运行批次" : "Recent Run Batches"}
                  </Text>
                  <CountBadge count={(props.project?.recentBatches ?? []).length} />
                </View>

                <View style={{ gap: 2 }}>
                  <Each of={props.project?.recentBatches ?? []} key={(b) => b.id}>
                    {(batch) => (
                      <View
                        testID={`project-batch-${batch().id}`}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 8,
                          borderRadius: RADIUS.control,
                          backgroundColor: palette().surfaceSubtle,
                          gap: 3,
                        }}
                      >
                        <View
                          style={{
                            flexDirection: "row",
                            flexWrap: "wrap",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 8,
                          }}
                        >
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, minWidth: 140 }}>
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
            </If>
          </View>

          {/* Section 2: Research Goals Checklist */}
          <View
            testID="project-goals-section"
            style={{
              paddingTop: 16,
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
                {`${(props.project?.goals ?? []).filter((g) => g.done).length} / ${(props.project?.goals ?? []).length}`}
              </MetaTag>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Input
                testID="project-goal-add-input"
                value={props.newGoalDraft}
                placeholder={isZh() ? "添加新的课题阶段目标…" : "Add a new research milestone…"}
                onChange={(e) => props.onNewGoalDraftChange(e.value)}
                onSubmit={props.onAddGoal}
                style={{ ...fieldStyle({ tone: "surface" }), flex: 1, minWidth: 0 }}
              />
              <V2Button
                testID="project-goal-add-btn"
                variant="secondary"
                size="sm"
                disabled={!props.newGoalDraft.trim()}
                onPress={props.onAddGoal}
              >
                {isZh() ? "添加目标" : "Add Goal"}
              </V2Button>
            </View>

            <View style={{ gap: 2 }}>
              <Each of={props.project?.goals ?? []} key={(g) => g.id}>
                {(goal) => (
                  <View
                    testID={`project-goal-${goal().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingHorizontal: 8,
                      paddingVertical: 8,
                      borderRadius: RADIUS.control,
                      backgroundColor: goal().done ? palette().surfaceSubtle : "transparent",
                    }}
                  >
                    <Button
                      testID={`project-goal-toggle-${goal().id}`}
                      onPress={() => props.onToggleGoal(goal().id)}
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: RADIUS.tag,
                        borderWidth: 1,
                        borderColor: goal().done ? palette().ink : palette().borderStrong,
                        backgroundColor: goal().done ? palette().ink : palette().surface,
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Text style={{ fontSize: 11, color: palette().primaryForeground }}>
                        {goal().done ? "✓" : ""}
                      </Text>
                    </Button>

                    <If when={props.editingGoalId === goal().id}>
                      <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, minWidth: 0 }}>
                        <Input
                          testID={`project-goal-edit-input-${goal().id}`}
                          value={props.editingGoalDraft}
                          onChange={(e) => props.onEditingGoalDraftChange(e.value)}
                          onSubmit={() => props.onSaveGoalEdit(goal().id)}
                          style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 120 }}
                        />
                        <V2Button
                          testID={`project-goal-cancel-${goal().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={props.onCancelGoalEdit}
                        >
                          {isZh() ? "取消" : "Cancel"}
                        </V2Button>
                        <V2Button
                          testID={`project-goal-save-${goal().id}`}
                          variant="primary"
                          size="xs"
                          onPress={() => props.onSaveGoalEdit(goal().id)}
                        >
                          {isZh() ? "保存" : "Save"}
                        </V2Button>
                      </View>
                    </If>

                    <If when={props.editingGoalId !== goal().id}>
                      <Text
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          color: goal().done ? palette().inkSubtle : palette().ink,
                          opacity: goal().done ? 0.72 : 1,
                          textDecorationLine: goal().done ? "line-through" : "none",
                        }}
                      >
                        {goal().title}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
                        <V2Button
                          testID={`project-goal-edit-${goal().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => props.onStartEditGoal(goal().id, goal().title)}
                        >
                          {isZh() ? "编辑" : "Edit"}
                        </V2Button>
                        <V2Button
                          testID={`project-goal-delete-${goal().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => props.onDeleteGoal(goal().id)}
                        >
                          {isZh() ? "删除" : "Delete"}
                        </V2Button>
                      </View>
                    </If>
                  </View>
                )}
              </Each>
            </View>
          </View>

          {/* Section 3: Project Sessions */}
          <View
            testID="project-sessions-section"
            style={{
              paddingTop: 16,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "项目旗下会话" : "Project Sessions"}
              </Text>
              <CountBadge count={props.sessions.length} />
            </View>

            <If when={props.sessions.length === 0}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {isZh()
                  ? "该项目暂无活跃会话，点击「在此项目新建研究」即可开始。"
                  : "No active sessions in this project yet."}
              </Text>
            </If>

            <View style={{ gap: 2 }}>
              <Each of={props.sessions} key={(s) => s.id}>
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
                        backgroundColor: palette().surfaceSubtle,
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
                            flexShrink: 0,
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
        </View>
      </If>
    </Scroll>
  );
}
