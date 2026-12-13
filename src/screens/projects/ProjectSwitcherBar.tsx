import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { CountBadge, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { activeSessionCountForProject } from "./project-helpers";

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
 * Replaces the 236px side list so the project detail pane gets 100% of the center width
 * with zero horizontal clipping, while still supporting project switching, archived
 * project recovery, and creating new projects.
 */
export function ProjectSwitcherBar(props: ProjectSwitcherBarProps) {
  const isZh = () => language() === "zh";
  const menuOpen = signal(false);
  const archivedOpen = signal(false);

  effect(() => {
    void props.selectedProject?.id;
    menuOpen.set(false);
  });

  return (
    <View
      testID="projects-narrow-switcher"
      style={{
        gap: 8,
        paddingBottom: 10,
        borderBottomWidth: 1,
        borderBottomColor: palette().border,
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
        <Button
          testID="project-switcher-trigger"
          onPress={() => menuOpen.set(!menuOpen())}
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 7,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: menuOpen() ? palette().borderStrong : palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, minWidth: 0 }}>
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.sm,
                fontWeight: "600",
                color: props.selectedProject ? palette().ink : palette().inkSubtle,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.selectedProject?.name ?? (isZh() ? "切换项目空间" : "Switch Project")}
            </Text>
            <CountBadge count={props.activeProjects.length} />
          </View>
          <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
            {menuOpen() ? "▴" : "▾"}
          </Text>
        </Button>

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
      </View>

      <If when={menuOpen()}>
        <View
          testID="project-switcher-menu"
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            padding: 6,
            gap: 4,
          }}
        >
          <If when={props.activeProjects.length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, padding: 6 }}>
              {isZh() ? "暂无活跃项目" : "No active projects"}
            </Text>
          </If>

          <Each of={props.activeProjects} key={(p) => p.id}>
            {(proj) => {
              const isSelected = () => props.selectedProject?.id === proj().id;
              return (
                <Button
                  testID={`project-switcher-item-${proj().id}`}
                  selected={isSelected()}
                  onPress={() => {
                    props.onSelectProject(proj());
                    menuOpen.set(false);
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    paddingHorizontal: 8,
                    paddingVertical: 7,
                    borderRadius: RADIUS.control,
                    backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
                  }}
                >
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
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
                        {isSelected() ? `✓ ${proj().name}` : proj().name}
                      </Text>
                      <If when={!proj().trusted}>
                        <MetaTag tone="warn">{isZh() ? "未信任" : "Untrusted"}</MetaTag>
                      </If>
                    </View>
                    <Text
                      style={{
                        fontSize: 10,
                        fontFamily: "monospace",
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {proj().cwd}
                    </Text>
                  </View>
                  <CountBadge count={activeSessionCountForProject(proj(), props.sessions)} />
                </Button>
              );
            }}
          </Each>

          <If when={props.archivedProjects.length > 0}>
            <View
              style={{
                marginTop: 4,
                paddingTop: 6,
                borderTopWidth: 1,
                borderTopColor: palette().border,
                gap: 4,
              }}
            >
              <Button
                testID="project-archived-toggle"
                onPress={() => archivedOpen.set(!archivedOpen())}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  paddingHorizontal: 8,
                  paddingVertical: 4,
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
                  {`${archivedOpen() ? "▾" : "▸"} ${isZh() ? "已归档项目" : "Archived"} (${props.archivedProjects.length})`}
                </Text>
              </Button>

              <If when={archivedOpen()}>
                <Each of={props.archivedProjects} key={(p) => p.id}>
                  {(proj) => (
                    <View
                      testID={`project-archived-${proj().id}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 8,
                        paddingVertical: 5,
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
              </If>
            </View>
          </If>
        </View>
      </If>
    </View>
  );
}
