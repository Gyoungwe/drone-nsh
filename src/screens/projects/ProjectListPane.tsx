import { Text, View } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { InlineCount, InsetScrollArea, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { SectionActions } from "../../primitives/Frames";
import { editorialTitleStyle, palette, PROJECT_SWATCH_RADIUS, PROJECT_SWATCH_SIZE, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { activeSessionCountForProject, PROJECT_LIST_WIDTH, projectEntityColor } from "./project-helpers";

export interface ProjectListPaneProps {
  activeProjects: readonly ProjectSpace[];
  archivedProjects: readonly ProjectSpace[];
  selectedProjectId: string | null;
  sessions: readonly SessionSummary[];
  archivedExpanded: boolean;
  onToggleArchived: () => void;
  onSelectProject: (project: ProjectSpace) => void;
  onRestoreProject: (project: ProjectSpace) => void;
  onOpenCreate: () => void;
}

/**
 * Wide-screen left project list rail (`236px`) in Paper Light style:
 * borderless quiet rows matching SidebarPane, unified active-session counts,
 * subtle untrusted-only tag, and collapsible archived project recovery section.
 */
export function ProjectListPane(props: ProjectListPaneProps) {
  const isZh = () => language() === "zh";

  return (
    <View
      testID="projects-list-pane"
      style={{
        width: PROJECT_LIST_WIDTH,
        flexShrink: 0,
        gap: 10,
        paddingRight: 12,
        borderRightWidth: 1,
        borderRightColor: palette().border,
      }}
    >
      <View style={{ paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: palette().border }}>
        <SectionActions>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <Text style={{ ...editorialTitleStyle("lg"), color: palette().ink }}>
              {isZh() ? "项目空间" : "Projects"}
            </Text>
            <InlineCount count={props.activeProjects.length} />
          </View>
          <V2Button
            testID="project-create-open-btn"
            variant="ghost"
            size="xs"
            onPress={props.onOpenCreate}
          >
            {isZh() ? "+ 新建" : "+ New"}
          </V2Button>
        </SectionActions>
      </View>

      <InsetScrollArea contentStyle={{ gap: 0, paddingBottom: PAGE.scrollBottom }}>
        <Each of={props.activeProjects} key={(p) => p.id}>
          {(proj, idx) => {
            const isSelected = () => props.selectedProjectId === proj().id;
            const sessionCount = () => activeSessionCountForProject(proj(), props.sessions);
            const totalGoals = () => (proj().goals ?? []).length;
            const doneGoals = () => (proj().goals ?? []).filter((g) => g.done).length;
            return (
              <PressableRow
                testID={`project-card-${proj().id}`}
                selected={isSelected()}
                onPress={() => props.onSelectProject(proj())}
                hoverBackground={palette().paperTint}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 10,
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                  backgroundColor: isSelected() ? palette().paperTint : "transparent",
                  alignItems: "stretch",
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
                    <View
                      style={{
                        width: PROJECT_SWATCH_SIZE,
                        height: PROJECT_SWATCH_SIZE,
                        borderRadius: PROJECT_SWATCH_RADIUS,
                        backgroundColor: projectEntityColor(proj()),
                        flexShrink: 0,
                      }}
                    />
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: isSelected() ? "600" : "500",
                        color: palette().ink,
                        flex: 1,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {proj().name}
                    </Text>
                  </View>
                  <InlineCount count={sessionCount()} />
                </View>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {proj().cwd}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical, marginTop: SPACE.xxs }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {`${doneGoals()}/${totalGoals()} ${isZh() ? "目标" : "goals"}`}
                  </Text>
                  <If when={!proj().trusted}>
                    <MetaTag tone="warn">{isZh() ? "未信任" : "Untrusted"}</MetaTag>
                  </If>
                </View>
              </PressableRow>
            );
          }}
        </Each>

        {/* Collapsible Archived Projects Section */}
        <If when={props.archivedProjects.length > 0}>
          <View
            testID="project-archived-section"
            style={{
              marginTop: 10,
              paddingTop: 10,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 6,
            }}
          >
            <PressableRow
              testID="project-archived-toggle"
              onPress={props.onToggleArchived}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 6,
                paddingVertical: 4,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <UiIcon
                  name={props.archivedExpanded ? "chevron-down" : "chevron-right"}
                  size={12}
                  color={palette().inkSubtle}
                  strokeWidth={1.8}
                />
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {isZh() ? "已归档项目" : "Archived"}
                </Text>
              </View>
              <InlineCount count={props.archivedProjects.length} />
            </PressableRow>

            <If when={props.archivedExpanded}>
              <View style={{ gap: SPACE.xs }}>
                <Each of={props.archivedProjects} key={(p) => p.id}>
                  {(proj) => (
                    <View
                      testID={`project-archived-${proj().id}`}
                      style={{
                        paddingHorizontal: SPACE.sm,
                        paddingVertical: SPACE.sm,
                        borderRadius: RADIUS.control,
                        backgroundColor: palette().surfaceSubtle,
                        gap: SPACE.xs,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                          <View
                            style={{
                              width: PROJECT_SWATCH_SIZE,
                              height: PROJECT_SWATCH_SIZE,
                              borderRadius: PROJECT_SWATCH_RADIUS,
                              backgroundColor: projectEntityColor(proj()),
                              opacity: 0.65,
                              flexShrink: 0,
                            }}
                          />
                          <Text
                            style={{
                              flex: 1,
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              fontWeight: "500",
                              color: palette().inkMuted,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {proj().name}
                          </Text>
                        </View>
                        <V2Button
                          testID={`project-restore-${proj().id}`}
                          variant="ghost"
                          size="xs"
                          onPress={() => props.onRestoreProject(proj())}
                        >
                          {isZh() ? "恢复" : "Restore"}
                        </V2Button>
                      </View>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.dense,
                          fontFamily: "monospace",
                          color: palette().inkSubtle,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {proj().cwd}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </View>
        </If>
      </InsetScrollArea>
    </View>
  );
}
