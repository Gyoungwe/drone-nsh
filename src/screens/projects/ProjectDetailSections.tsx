import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { fieldStyle, InlineCount, inputFocusStyle, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { batchDotColor, batchStatusLabel } from "./project-helpers";

export interface ProjectDetailSectionsProps {
  readonly project: ProjectSpace;
  readonly sessions: readonly SessionSummary[];
  readonly editingBg: boolean;
  readonly bgDraft: string;
  readonly onStartEditBg: () => void;
  readonly onBgDraftChange: (value: string) => void;
  readonly onCancelEditBg: () => void;
  readonly onSaveBg: () => void;
  readonly newGoalDraft: string;
  readonly editingGoalId: string | null;
  readonly editingGoalDraft: string;
  readonly onNewGoalDraftChange: (value: string) => void;
  readonly onAddGoal: () => void;
  readonly onToggleGoal: (goalId: string) => void;
  readonly onStartEditGoal: (goalId: string, title: string) => void;
  readonly onEditingGoalDraftChange: (value: string) => void;
  readonly onSaveGoalEdit: (goalId: string) => void;
  readonly onCancelGoalEdit: () => void;
  readonly onDeleteGoal: (goalId: string) => void;
  readonly onOpenSession: (sessionId: string) => void;
}

/**
 * Quire warm-paper detail sections for ProjectDetailPane:
 * Context & Recent Batches, Research Goals checklist, and Project Sessions
 * rendered as hairline-separated rows with warm hover tint and tabular-nums meta.
 */
export function ProjectDetailSections(props: ProjectDetailSectionsProps) {
  const isZh = () => language() === "zh";

  return (
    <View style={{ gap: 20 }}>
      {/* Section 1: Project Background (+ Conditional Recent Run Batches) */}
      <View
        testID="project-background-card"
        style={{ paddingTop: 16, borderTopWidth: 1, borderTopColor: palette().border, gap: 10 }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "项目背景" : "Project Context"}
            </Text>
            <MetaTag>{isZh() ? "供项目助手参考" : "Project reference"}</MetaTag>
          </View>

          <If when={!props.editingBg}>
            <V2Button testID="project-bg-edit-btn" variant="ghost" size="sm" icon="pencil" onPress={props.onStartEditBg}>
              {isZh() ? "编辑背景" : "Edit Context"}
            </V2Button>
          </If>
          <If when={props.editingBg}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button testID="project-bg-cancel-btn" variant="ghost" size="xs" onPress={props.onCancelEditBg}>
                {isZh() ? "取消" : "Cancel"}
              </V2Button>
              <V2Button testID="project-bg-save-btn" variant="secondary" size="xs" onPress={props.onSaveBg}>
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
              color: props.project.background?.trim() ? palette().inkMuted : palette().inkSubtle,
            }}
          >
            {props.project.background?.trim()
              ? props.project.background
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
            focusVisibleStyle={inputFocusStyle()}
            style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 80, lineHeight: 20 }}
          />
        </If>

        <If when={(props.project.recentBatches ?? []).length > 0}>
          <View
            testID="project-batches-section"
            style={{ marginTop: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette().border, gap: 6 }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
                {isZh() ? "近期运行批次" : "Recent Run Batches"}
              </Text>
              <InlineCount count={(props.project.recentBatches ?? []).length} />
            </View>

            <View>
              <Each of={props.project.recentBatches ?? []} key={(b) => b.id}>
                {(batch, idx) => (
                  <View
                    testID={`project-batch-${batch().id}`}
                    style={{
                      paddingHorizontal: SPACE.sm,
                      paddingVertical: SPACE.sm,
                      borderTopWidth: idx() === 0 ? 0 : 1,
                      borderTopColor: palette().border,
                      gap: SPACE.xs,
                    }}
                  >
                    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 140 }}>
                        <View
                          style={{
                            width: 6,
                            height: 6,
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
                      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                        <MetaTag
                          tone={
                            batch().status === "running" ? "accent" : batch().status === "failed" ? "warn" : "default"
                          }
                        >
                          {batchStatusLabel(batch().status, isZh())}
                        </MetaTag>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                          {batch().updatedAt}
                        </Text>
                      </View>
                    </View>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, paddingLeft: SPACE.md }}>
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
        style={{ paddingTop: 16, borderTopWidth: 1, borderTopColor: palette().border, gap: 10 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "课题目标事项" : "Research Goals"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
            {`${(props.project.goals ?? []).filter((g) => g.done).length} / ${(props.project.goals ?? []).length}`}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Input
            testID="project-goal-add-input"
            value={props.newGoalDraft}
            placeholder={isZh() ? "添加新的课题阶段目标…" : "Add a new research milestone…"}
            onChange={(e) => props.onNewGoalDraftChange(e.value)}
            onSubmit={props.onAddGoal}
            focusVisibleStyle={inputFocusStyle()}
            style={{ ...fieldStyle({ tone: "surface" }), flex: 1, minWidth: 0 }}
          />
          <V2Button
            testID="project-goal-add-btn"
            variant="secondary"
            size="md"
            disabled={!props.newGoalDraft.trim()}
            onPress={props.onAddGoal}
          >
            {isZh() ? "添加目标" : "Add Goal"}
          </V2Button>
        </View>

        <View>
          <Each of={props.project.goals ?? []} key={(g) => g.id}>
            {(goal, idx) => (
              <View
                testID={`project-goal-${goal().id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: SPACE.sm,
                  paddingHorizontal: SPACE.sm,
                  paddingVertical: SPACE.sm,
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                  borderRadius: RADIUS.control,
                  backgroundColor: goal().done ? palette().paperTint : "transparent",
                }}
              >
                <PressableRow
                  testID={`project-goal-toggle-${goal().id}`}
                  accessibilityLabel={goal().done ? (isZh() ? `取消完成「${goal().title}」` : `Mark ${goal().title} incomplete`) : (isZh() ? `完成「${goal().title}」` : `Complete ${goal().title}`)}
                  radius={RADIUS.tag}
                  onPress={() => props.onToggleGoal(goal().id)}
                  hoverBackground={goal().done ? palette().primary : palette().surfaceHover}
                  style={{
                    width: 18,
                    height: 18,
                    borderWidth: 1,
                    borderColor: goal().done ? palette().primary : palette().borderStrong,
                    backgroundColor: goal().done ? palette().primary : palette().surface,
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  <If when={goal().done}>
                    <UiIcon name="check" size={11} color={palette().primaryForeground} strokeWidth={2.2} />
                  </If>
                </PressableRow>

                <If when={props.editingGoalId === goal().id}>
                  <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, minWidth: 0 }}>
                    <Input
                      testID={`project-goal-edit-input-${goal().id}`}
                      value={props.editingGoalDraft}
                      onChange={(e) => props.onEditingGoalDraftChange(e.value)}
                      onSubmit={() => props.onSaveGoalEdit(goal().id)}
                      focusVisibleStyle={inputFocusStyle()}
                      style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 120 }}
                    />
                    <V2Button testID={`project-goal-cancel-${goal().id}`} variant="ghost" size="xs" onPress={props.onCancelGoalEdit}>
                      {isZh() ? "取消" : "Cancel"}
                    </V2Button>
                    <V2Button testID={`project-goal-save-${goal().id}`} variant="secondary" size="xs" onPress={() => props.onSaveGoalEdit(goal().id)}>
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
                    <V2Button testID={`project-goal-edit-${goal().id}`} variant="ghost" size="xs" onPress={() => props.onStartEditGoal(goal().id, goal().title)}>
                      {isZh() ? "编辑" : "Edit"}
                    </V2Button>
                    <V2Button testID={`project-goal-delete-${goal().id}`} variant="ghost" size="xs" onPress={() => props.onDeleteGoal(goal().id)}>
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
        style={{ paddingTop: 16, borderTopWidth: 1, borderTopColor: palette().border, gap: 8 }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "项目旗下会话" : "Project Sessions"}
          </Text>
          <InlineCount count={props.sessions.length} />
        </View>

        <If when={props.sessions.length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {isZh()
              ? "该项目暂无活跃会话，点击「在此项目新建研究」即可开始。"
              : "No active sessions in this project yet."}
          </Text>
        </If>

        <View>
          <Each of={props.sessions} key={(s) => s.id}>
            {(sess, idx) => {
              const insect = () => assistantTheme(sess().botId);
              return (
                <PressableRow
                  testID={`project-session-${sess().id}`}
                  onPress={() => props.onOpenSession(sess().id)}
                  hoverBackground={palette().paperTint}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: 10,
                    paddingVertical: 10,
                    borderTopWidth: idx() === 0 ? 0 : 1,
                    borderTopColor: palette().border,
                    backgroundColor: "transparent",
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
                  <InlineCount count={sess().messageCount} />
                </PressableRow>
              );
            }}
          </Each>
        </View>
      </View>
    </View>
  );
}
