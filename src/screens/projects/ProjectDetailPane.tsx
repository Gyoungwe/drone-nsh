import { Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { openSlideStudioWithDraft } from "../../app/slide-studio-linkage";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { EmptyState, fieldStyle, InlineBanner, inputFocusStyle, Switch, V2Button } from "../../primitives";
import { editorialTitleStyle, palette, PROJECT_SWATCH_RADIUS, PROJECT_SWATCH_SIZE, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { projectEntityColor } from "./project-helpers";
import { ProjectDetailSections } from "./ProjectDetailSections";

export interface ProjectNotice {
  readonly tone: "ok" | "err";
  readonly text: string;
}

export interface ProjectDetailPaneProps {
  project: ProjectSpace | null;
  sessions: readonly SessionSummary[];
  archivedCount: number;
  notice: ProjectNotice | null;
  renaming: boolean;
  nameDraft: string;
  onStartRename: () => void;
  onNameDraftChange: (value: string) => void;
  onSaveRename: () => void;
  onCancelRename: () => void;
  migrateOpen: boolean;
  cwdDraft: string;
  choosing: boolean;
  onToggleMigrate: () => void;
  onCwdDraftChange: (value: string) => void;
  onPickMigrateFolder: () => void;
  onCancelMigrate: () => void;
  onConfirmMigrate: () => void;
  confirmArchive: boolean;
  archiving: boolean;
  onToggleTrusted: (trusted: boolean) => void;
  onRequestArchive: () => void;
  onCancelArchive: () => void;
  onConfirmArchive: () => void;
  onCreateSession: (project: ProjectSpace) => void;
  onOpenSession: (sessionId: string) => void;
  editingBg: boolean;
  bgDraft: string;
  onStartEditBg: () => void;
  onBgDraftChange: (value: string) => void;
  onCancelEditBg: () => void;
  onSaveBg: () => void;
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
  onOpenCreate: () => void;
}

/**
 * Quire warm-paper editorial project detail surface:
 * Warm serif project title + 1px hairline header, strictly ONE strong primary CTA (T13:
 * "New Research Here"), hairline-separated sections, zero nested card boxes.
 */
export function ProjectDetailPane(props: ProjectDetailPaneProps) {
  const isZh = () => language() === "zh";

  return (
    <Scroll
      testID="project-detail-pane"
      style={{ flex: 1, minWidth: 0, backgroundColor: palette().canvas }}
      contentStyle={{
        paddingHorizontal: SPACE.smOptical,
        paddingTop: SPACE.xxs,
        paddingBottom: PAGE.scrollBottom + SPACE.md,
        gap: SPACE.lg,
      }}
    >
      <If when={props.notice !== null}>
        <InlineBanner
          testID="project-notice-banner"
          tone={props.notice?.tone ?? "ok"}
          title={props.notice?.text ?? ""}
        />
      </If>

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
              <V2Button testID="project-empty-create-btn" variant="primary" size="sm" onPress={props.onOpenCreate}>
                {isZh() ? "+ 新建项目" : "+ New Project"}
              </V2Button>
            </View>
          }
        />
      </If>

      <If when={Boolean(props.project)}>
        <View style={{ gap: 20 }}>
          {/* Editorial Header + Path + Single Primary CTA (T13) */}
          <View style={{ gap: 10 }}>
            <If when={!props.renaming}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
                <View
                  style={{
                    width: PROJECT_SWATCH_SIZE,
                    height: PROJECT_SWATCH_SIZE,
                    borderRadius: PROJECT_SWATCH_RADIUS,
                    backgroundColor: projectEntityColor(props.project ?? ""),
                    flexShrink: 0,
                  }}
                />
                <Text
                  testID="project-detail-name"
                  style={{ ...editorialTitleStyle("title"), color: palette().ink, flexShrink: 1 }}
                >
                  {props.project?.name ?? ""}
                </Text>
                <V2Button testID="project-rename-btn" variant="ghost" size="sm" icon="pencil" onPress={props.onStartRename}>
                  {isZh() ? "重命名" : "Rename"}
                </V2Button>
              </View>
            </If>

            <If when={props.renaming}>
              <View testID="project-rename-bar" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <Input
                  testID="project-rename-input"
                  value={props.nameDraft}
                  placeholder={isZh() ? "输入新项目名称…" : "Enter project name…"}
                  onChange={(e) => props.onNameDraftChange(e.value)}
                  onSubmit={props.onSaveRename}
                  focusVisibleStyle={inputFocusStyle()}
                  style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 180 }}
                />
                <V2Button testID="project-rename-cancel-btn" variant="ghost" size="xs" onPress={props.onCancelRename}>
                  {isZh() ? "取消" : "Cancel"}
                </V2Button>
                <V2Button testID="project-rename-save-btn" variant="secondary" size="xs" onPress={props.onSaveRename}>
                  {isZh() ? "保存" : "Save"}
                </V2Button>
              </View>
            </If>

            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <Text
                testID="project-detail-cwd"
                style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle, flexShrink: 1 }}
              >
                {props.project?.cwd ?? ""}
              </Text>
              <V2Button testID="project-migrate-toggle-btn" variant="ghost" size="sm" icon="folder-open" onPress={props.onToggleMigrate}>
                {props.migrateOpen
                  ? (isZh() ? "收起迁移" : "Close Migration")
                  : (isZh() ? "迁移目录" : "Migrate Path")}
              </V2Button>
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <Switch
                  testID="project-trusted-switch"
                  checked={Boolean(props.project?.trusted)}
                  label={isZh() ? "受信任工作区" : "Trusted Workspace"}
                  onCheckedChange={props.onToggleTrusted}
                />

                <If when={!props.confirmArchive}>
                  <V2Button testID="project-archive-btn" variant="ghost" size="sm" icon="archive" onPress={props.onRequestArchive}>
                    {isZh() ? "归档" : "Archive"}
                  </V2Button>
                </If>

                <If when={props.confirmArchive}>
                  <View testID="project-archive-confirm-bar" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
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
                    <V2Button testID="project-archive-cancel-btn" variant="ghost" size="xs" disabled={props.archiving} onPress={props.onCancelArchive}>
                      {isZh() ? "取消" : "Cancel"}
                    </V2Button>
                  </View>
                </If>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <V2Button testID="project-generate-slides-btn" variant="secondary" size="sm" icon="presentation" onPress={() => {
                  const p = props.project;
                  if (p) openSlideStudioWithDraft({ bindingMode: "project-bound", projectId: p.id, projectName: p.name, projectCwd: p.cwd, prefillTitle: p.name });
                }}>
                  {isZh() ? "生成演示" : "Create Slides"}
                </V2Button>
                <V2Button testID="project-new-session-btn" variant="primary" size="sm" onPress={() => { if (props.project) props.onCreateSession(props.project); }}>
                  {isZh() ? "在此项目新建研究" : "New Research Here"}
                </V2Button>
              </View>
            </View>

            <If when={props.migrateOpen}>
              <View
                testID="project-migrate-inline-box"
                style={{ gap: 8, padding: 12, borderRadius: RADIUS.overlay, backgroundColor: palette().paperTint }}
              >
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <Input
                    testID="project-cwd-input"
                    value={props.cwdDraft}
                    placeholder={isZh() ? "点「选择文件夹」或输入已授权目录路径…" : "Select a folder or enter an authorized path…"}
                    onChange={(e) => props.onCwdDraftChange(e.value)}
                    onSubmit={props.onConfirmMigrate}
                    focusVisibleStyle={inputFocusStyle()}
                    style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1, minWidth: 160, fontFamily: "monospace" }}
                  />
                  <V2Button testID="project-migrate-pick" variant="ghost" size="xs" disabled={props.choosing} onPress={props.onPickMigrateFolder}>
                    {isZh() ? "选择文件夹" : "Select Folder"}
                  </V2Button>
                  <V2Button testID="project-migrate-cancel-btn" variant="ghost" size="xs" onPress={props.onCancelMigrate}>
                    {isZh() ? "取消" : "Cancel"}
                  </V2Button>
                  <V2Button testID="project-migrate-cwd-btn" variant="secondary" size="xs" onPress={props.onConfirmMigrate}>
                    {isZh() ? "确认迁移" : "Confirm"}
                  </V2Button>
                </View>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {isZh()
                    ? "可点击「选择文件夹」选取本地目录，或手动输入以 / 或 ~/ 开头的已授权目录路径。"
                    : "Click 'Select Folder' or enter an authorized path starting with / or ~/."}
                </Text>
              </View>
            </If>
          </View>

          <ProjectDetailSections
            project={props.project!}
            sessions={props.sessions}
            editingBg={props.editingBg}
            bgDraft={props.bgDraft}
            onStartEditBg={props.onStartEditBg}
            onBgDraftChange={props.onBgDraftChange}
            onCancelEditBg={props.onCancelEditBg}
            onSaveBg={props.onSaveBg}
            newGoalDraft={props.newGoalDraft}
            editingGoalId={props.editingGoalId}
            editingGoalDraft={props.editingGoalDraft}
            onNewGoalDraftChange={props.onNewGoalDraftChange}
            onAddGoal={props.onAddGoal}
            onToggleGoal={props.onToggleGoal}
            onStartEditGoal={props.onStartEditGoal}
            onEditingGoalDraftChange={props.onEditingGoalDraftChange}
            onSaveGoalEdit={props.onSaveGoalEdit}
            onCancelGoalEdit={props.onCancelGoalEdit}
            onDeleteGoal={props.onDeleteGoal}
            onOpenSession={props.onOpenSession}
          />
        </View>
      </If>
    </Scroll>
  );
}
