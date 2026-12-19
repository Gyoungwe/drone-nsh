import { Scroll, Text, View } from "nsh";
import type { ProjectSpace, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { CountBadge, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { normalizeProjectCwd } from "../shell/sidebar-projects";

export interface MobileProjectsViewProps {
  readonly projects: readonly ProjectSpace[];
  readonly sessions: readonly SessionSummary[];
  readonly activeCwd: string;
  readonly onEnterProjectChat: (project: ProjectSpace) => void;
  readonly onOpenProjectFiles: (project: ProjectSpace) => void;
  readonly testID?: string;
}

function formatRecentTime(ts: number | null, zh: boolean): string {
  if (!ts) return zh ? "暂无对话" : "No sessions";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000));
  if (diffMin < 1) return zh ? "刚刚" : "Just now";
  if (diffMin < 60) return zh ? `${diffMin} 分钟前` : `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return zh ? `${diffHr} 小时前` : `${diffHr}h ago`;
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}-${dd}`;
}

/**
 * Minimalist project card list for iPhone 16 Pro (393×852).
 * Each card displays project name, session count, latest activity, and
 * two thumb-sized actions: enter/new chat & browse host files.
 */
export function MobileProjectsView(props: MobileProjectsViewProps) {
  const isZh = () => language() === "zh";

  const activeProjects = () => props.projects.filter((p) => !p.archived);

  const projectStats = (project: ProjectSpace) => {
    const norm = normalizeProjectCwd(project.cwd);
    const matched = props.sessions.filter(
      (s) => !s.archived && normalizeProjectCwd(s.cwd) === norm,
    );
    const count = Math.max(matched.length, project.sessionCount ?? 0);
    const latest = matched.reduce<number | null>(
      (max, s) => (max === null || s.updatedAt > max ? s.updatedAt : max),
      null,
    );
    return { count, latest };
  };

  return (
    <View
      testID={props.testID ?? "mobile-view-projects"}
      style={{ flex: 1, minHeight: 0, backgroundColor: palette().canvas }}
    >
      {/* Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: 16,
          minHeight: 48,
          backgroundColor: palette().surface,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "研究项目" : "Projects"}
          </Text>
          <CountBadge count={activeProjects().length} />
        </View>
      </View>

      <Scroll
        style={{ flex: 1, minHeight: 0 }}
        contentStyle={{ padding: 14, gap: 12 }}
      >
        <If when={activeProjects().length === 0}>
          <View style={{ paddingVertical: 40, alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
              {isZh() ? "暂无活跃项目" : "No active projects"}
            </Text>
          </View>
        </If>

        <Each of={activeProjects()} key={(p) => p.id}>
          {(p) => {
            const stats = () => projectStats(p());
            const isCurrent = () =>
              normalizeProjectCwd(p().cwd) === normalizeProjectCwd(props.activeCwd);
            return (
              <View
                testID={`mobile-project-card-${p().id}`}
                style={{
                  backgroundColor: palette().surface,
                  borderRadius: RADIUS.panel,
                  borderWidth: 1,
                  borderColor: isCurrent() ? palette().borderStrong : palette().border,
                  padding: 14,
                  gap: 10,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text
                    style={{
                      flex: 1,
                      minWidth: 0,
                      fontSize: TYPOGRAPHY.fontSize.md,
                      fontWeight: "600",
                      color: palette().ink,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {p().name}
                  </Text>
                  <If when={isCurrent()}>
                    <MetaTag tone="accent">{isZh() ? "当前" : "Active"}</MetaTag>
                  </If>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {isZh() ? `${stats().count} 个会话` : `${stats().count} sessions`}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>·</Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {formatRecentTime(stats().latest, isZh())}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", gap: 8, paddingTop: 2 }}>
                  <View style={{ flex: 1 }}>
                    <V2Button
                      testID={`mobile-project-chat-${p().id}`}
                      variant="primary"
                      size="touch"
                      onPress={() => props.onEnterProjectChat(p())}
                    >
                      {isZh() ? "进入对话" : "Open Chat"}
                    </V2Button>
                  </View>
                  <View style={{ flex: 1 }}>
                    <V2Button
                      testID={`mobile-project-files-${p().id}`}
                      variant="secondary"
                      size="touch"
                      onPress={() => props.onOpenProjectFiles(p())}
                    >
                      {isZh() ? "宿主机文件" : "Host Files"}
                    </V2Button>
                  </View>
                </View>
              </View>
            );
          }}
        </Each>
      </Scroll>
    </View>
  );
}
