import { signal, Text, View } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import {
  EmptyState,
  Fold,
  InlineCount,
  MetaTag,
  NarrowSwitcherBar,
  narrowSwitcherItemStyle,
  PressableRow,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, PROJECT_SWATCH_RADIUS, PROJECT_SWATCH_SIZE, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { activeSessionCountForProject, projectEntityColor } from "./project-helpers";

export interface ProjectSwitcherBarProps {
  activeProjects: readonly ProjectSpace[];
  archivedProjects: readonly ProjectSpace[];
  selectedProject: ProjectSpace | null;
  sessions: readonly SessionSummary[];
  onSelectProject: (project: ProjectSpace) => void;
  onRestoreProject: (project: ProjectSpace) => void;
  onOpenCreate: () => void;
}

/**
 * Compact single-row project switcher bar shown when center stage width < 720px.
 */
export function ProjectSwitcherBar(props: ProjectSwitcherBarProps) {
  const isZh = () => language() === "zh";
  const menuOpen = signal(false);
  const archivedOpen = signal(false);

  return (
    <NarrowSwitcherBar
      testID="projects-narrow-switcher"
      triggerTestID="project-switcher-trigger"
      menuTestID="project-switcher-menu"
      label={props.selectedProject?.name ?? (isZh() ? "切换项目空间" : "Switch Project")}
      placeholder={!props.selectedProject}
      count={props.activeProjects.length}
      open={menuOpen()}
      onOpenChange={(next) => menuOpen.set(next)}
      selectionKey={props.selectedProject?.id ?? null}
      trailingAction={
        <V2Button
          testID="project-create-open-btn"
          variant="secondary"
          size="xs"
          onPress={() => {
            menuOpen.set(false);
            props.onOpenCreate();
          }}
        >
          {isZh() ? "+ 新建项目" : "+ New Project"}
        </V2Button>
      }
    >
      <If when={props.activeProjects.length === 0}>
        <EmptyState density="compact" title={isZh() ? "暂无活跃项目" : "No active projects"} />
      </If>

      <Each of={props.activeProjects} key={(p) => p.id}>
        {(proj) => {
          const isSelected = () => props.selectedProject?.id === proj().id;
          return (
            <PressableRow
              testID={`project-switcher-item-${proj().id}`}
              selected={isSelected()}
              onPress={() => {
                props.onSelectProject(proj());
                menuOpen.set(false);
              }}
              style={narrowSwitcherItemStyle(isSelected())}
            >
              <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                  <View
                    style={{
                      width: PROJECT_SWATCH_SIZE,
                      height: PROJECT_SWATCH_SIZE,
                      borderRadius: PROJECT_SWATCH_RADIUS,
                      backgroundColor: projectEntityColor(proj()),
                      flexShrink: 0,
                    }}
                  />
                  <If when={isSelected()}>
                    <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                  </If>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: isSelected() ? "600" : "500",
                      color: palette().ink,
                      flexShrink: 1,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj().name}
                  </Text>
                  <If when={!proj().trusted}>
                    <MetaTag tone="warn">{isZh() ? "未信任" : "Untrusted"}</MetaTag>
                  </If>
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
              <InlineCount count={activeSessionCountForProject(proj(), props.sessions)} />
            </PressableRow>
          );
        }}
      </Each>

      <If when={props.archivedProjects.length > 0}>
        <Fold
          testID="project-archived-toggle"
          open={archivedOpen()}
          onToggle={(next) => archivedOpen.set(next)}
          summary={`${isZh() ? "已归档项目" : "Archived"} (${props.archivedProjects.length})`}
        >
          <View style={{ gap: 4 }}>
            <Each of={props.archivedProjects} key={(p) => p.id}>
              {(proj) => (
                <View
                  testID={`project-archived-${proj().id}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: SPACE.sm,
                    paddingVertical: SPACE.smOptical,
                    borderRadius: RADIUS.control,
                    backgroundColor: palette().surfaceSubtle,
                  }}
                >
                  <Text
                    style={{
                      flex: 1,
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {proj().name}
                  </Text>
                  <V2Button
                    testID={`project-restore-${proj().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => {
                      props.onRestoreProject(proj());
                      menuOpen.set(false);
                    }}
                  >
                    {isZh() ? "恢复" : "Restore"}
                  </V2Button>
                </View>
              )}
            </Each>
          </View>
        </Fold>
      </If>
    </NarrowSwitcherBar>
  );
}
