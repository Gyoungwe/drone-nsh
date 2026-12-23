import { Text, View } from "nsh";
import { Tree, type TreeEntry, type TreeItem } from "nsh/base";
import type {
  ResearchPlanProjectGroup,
  ResearchPlanSummaryItem,
} from "../../client/research-plan-grouped";
import type { ResearchPlanStatus } from "../../client/research-plan-ui-types";
import { language } from "../../i18n";
import { Select, UiIcon, V2Button, type SelectOption } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  formatRelativeTime,
  formatRunProgress,
  isUnassignedProject,
  normalizeScopePath,
  projectDisplayLabel,
  projectGroupKey,
} from "./swarm-project-scope";

export interface SwarmDirectoryTreeProps {
  readonly groups: readonly ResearchPlanProjectGroup[];
  readonly activeProjectDir?: string;
  readonly selectedPlanId: string | null;
  readonly selectedProjectDir?: string;
  readonly expandedGroupKeys: readonly string[];
  readonly collapsed: boolean;
  readonly narrow: boolean;
  readonly previewActive: boolean;
  readonly loading?: boolean;
  readonly onExpandedChange: (nextGroupKeys: string[]) => void;
  readonly onSelectRun: (run: ResearchPlanSummaryItem, group: ResearchPlanProjectGroup) => void;
  readonly onToggleCollapsed: () => void;
  readonly onRefresh?: () => void;
  readonly onBackToCurrentProject?: () => void;
  readonly testID?: string;
}

const GROUP_PREFIX = "group:";
const RUN_PREFIX = "run:";
const makeGroupId = (k: string) => `${GROUP_PREFIX}${k}`;
const makeRunId = (gKey: string, planId: string) => `${RUN_PREFIX}${gKey}::${planId}`;
const parseGroupKey = (id: string) => (id.startsWith(GROUP_PREFIX) ? id.slice(GROUP_PREFIX.length) : null);

function statusDotColor(status: ResearchPlanStatus): string {
  const p = palette();
  if (status === "blocked") return p.destructive;
  if (status === "active") return p.ok;
  if (status === "failed") return p.warn;
  return p.inkSubtle;
}

/**
 * Two-layer isolated Swarm directory tree ("Project -> Swarm Run"):
 * - Desktop: collapsible 236px sidebar built on native `<Tree>`.
 * - Narrow (`< 780px`): compact top `<Select>` switcher with zero overflow.
 * Unassigned historical runs stay collapsed at the bottom and are never auto-selected.
 */
export function SwarmDirectoryTree(props: SwarmDirectoryTreeProps) {
  const isZh = () => language() === "zh";
  const p = () => palette();
  const activeKey = () => normalizeScopePath(props.activeProjectDir);

  const lookup = () => {
    const groupsByKey = new Map<string, ResearchPlanProjectGroup>();
    const runsById = new Map<string, { run: ResearchPlanSummaryItem; group: ResearchPlanProjectGroup }>();
    for (const group of props.groups) {
      const gKey = projectGroupKey(group.projectDir);
      groupsByKey.set(gKey, group);
      for (const run of group.plans) runsById.set(makeRunId(gKey, run.planId), { run, group });
    }
    return { groupsByKey, runsById };
  };

  const treeItems = (): TreeItem[] =>
    props.groups.map((group) => {
      const gKey = projectGroupKey(group.projectDir);
      return {
        id: makeGroupId(gKey),
        label: projectDisplayLabel(group.projectDir, group.projectName, isZh()),
        children: group.plans.map((run) => ({ id: makeRunId(gKey, run.planId), label: run.title })),
      };
    });

  const selectedItemId = () => {
    if (!props.selectedPlanId) return undefined;
    const targetNorm = normalizeScopePath(props.selectedProjectDir);
    for (const group of props.groups) {
      if (props.selectedProjectDir !== undefined && normalizeScopePath(group.projectDir) !== targetNorm) continue;
      if (group.plans.some((r) => r.planId === props.selectedPlanId)) {
        return makeRunId(projectGroupKey(group.projectDir), props.selectedPlanId);
      }
    }
    return undefined;
  };

  const selectOptions = (): SelectOption[] =>
    props.groups.flatMap((group) => {
      const gKey = projectGroupKey(group.projectDir);
      const gLabel = projectDisplayLabel(group.projectDir, group.projectName, isZh());
      return group.plans.map((run) => ({
        value: makeRunId(gKey, run.planId),
        label: `${gLabel} · ${run.title}`,
        detail: formatRunProgress(run, isZh()),
      }));
    });

  const handleTreeSelect = (itemId: string | undefined) => {
    if (!itemId) return;
    const gKey = parseGroupKey(itemId);
    if (gKey !== null) {
      const has = props.expandedGroupKeys.includes(gKey);
      props.onExpandedChange(
        has ? props.expandedGroupKeys.filter((k) => k !== gKey) : [...props.expandedGroupKeys, gKey],
      );
      return;
    }
    const found = lookup().runsById.get(itemId);
    if (found) props.onSelectRun(found.run, found.group);
  };

  const handleExpandedChange = (nextIds: readonly string[]) => {
    props.onExpandedChange(nextIds.map(parseGroupKey).filter((k): k is string => k !== null));
  };

  const renderTreeEntry = (entry: TreeEntry) => {
    const groupKey = parseGroupKey(entry.id);
    if (groupKey !== null) {
      const group = () => lookup().groupsByKey.get(groupKey);
      const isExpanded = () => props.expandedGroupKeys.includes(groupKey);
      const unassigned = () => isUnassignedProject(group()?.projectDir);
      const isActive = () =>
        Boolean(activeKey()) && !unassigned() && normalizeScopePath(group()?.projectDir) === activeKey();

      return (
        <View
          testID={`swarm-tree-group-${groupKey}`}
          style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 6, paddingVertical: 6, borderRadius: RADIUS.control, opacity: unassigned() ? 0.72 : 1 }}
        >
          <UiIcon name={isExpanded() ? "chevron-down" : "chevron-right"} size={11} color={p().inkSubtle} strokeWidth={1.8} />
          <UiIcon name="folder-open" size={12} color={isActive() ? p().primary : p().inkMuted} strokeWidth={1.7} />
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: isActive() ? "700" : "600", color: isActive() ? p().ink : p().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {entry.label}
          </Text>
          <If when={isActive()}>
            <View testID="swarm-tree-active-project-dot" style={{ width: 5, height: 5, borderRadius: RADIUS.pill, backgroundColor: p().primary, flexShrink: 0 }} />
          </If>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], flexShrink: 0 }}>
            {String(group()?.planCount ?? 0)}
          </Text>
        </View>
      );
    }

    const run = () => lookup().runsById.get(entry.id)?.run;
    const isSelected = () => selectedItemId() === entry.id;
    return (
      <View
        testID={run() ? `research-plan-select-${run()!.planId}` : entry.id}
        style={{
          marginLeft: 12,
          paddingLeft: 10,
          paddingRight: 8,
          paddingVertical: 6,
          borderLeftWidth: 1,
          borderLeftColor: isSelected() ? p().primary : p().treeLine,
          borderRadius: RADIUS.control,
          backgroundColor: isSelected() ? p().surfaceHover : "transparent",
          gap: 2,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: run() ? statusDotColor(run()!.status) : p().inkSubtle, flexShrink: 0 }} />
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: isSelected() ? "600" : "400", color: isSelected() ? p().ink : p().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {run()?.title ?? entry.label}
          </Text>
        </View>
        <If when={run() !== undefined}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingLeft: 12, gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {formatRunProgress(run()!, isZh())}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: p().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {formatRelativeTime(run()!.updatedAt, isZh())}
            </Text>
          </View>
        </If>
      </View>
    );
  };

  return (
    <View testID={props.testID ?? "swarm-directory-root"} style={{ minHeight: 0, ...(props.narrow ? {} : { flexShrink: 0 }) }}>
      <If when={props.narrow}>
        {() => (
          <View testID="swarm-directory-dropdown" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Select
                testID="swarm-directory-select"
                size="sm"
                value={selectedItemId() ?? null}
                options={selectOptions()}
                onChange={(val) => {
                  const found = lookup().runsById.get(val);
                  if (found) props.onSelectRun(found.run, found.group);
                }}
                label={isZh() ? "切换项目与 Swarm 运行" : "Switch project and Swarm run"}
                placeholder={isZh() ? "选择项目或 Swarm 运行…" : "Select project or Swarm run…"}
                disabled={selectOptions().length === 0}
              />
            </View>
            <If when={props.previewActive && Boolean(props.onBackToCurrentProject)}>
              <V2Button testID="swarm-tree-back-current" variant="secondary" size="xs" onPress={() => props.onBackToCurrentProject?.()}>
                {isZh() ? "切回当前" : "Current"}
              </V2Button>
            </If>
          </View>
        )}
      </If>

      <If when={!props.narrow && props.collapsed}>
        {() => (
          <View testID="swarm-directory-tree-collapsed" style={{ paddingTop: 2, paddingRight: 4, alignItems: "center" }}>
            <V2Button testID="swarm-tree-toggle" variant="ghost" size="xs" iconOnly={true} accessibilityLabel={isZh() ? "展开项目与运行目录" : "Expand project directory"} onPress={props.onToggleCollapsed}>
              <UiIcon name="panel-left" size={14} color={p().inkMuted} strokeWidth={1.7} />
            </V2Button>
          </View>
        )}
      </If>

      <If when={!props.narrow && !props.collapsed}>
        {() => (
          <View testID="swarm-directory-tree" style={{ flex: 1, width: 236, minWidth: 236, minHeight: 0, paddingRight: 10, borderRightWidth: 1, borderRightColor: p().border, gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 6, paddingTop: 2, gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: p().inkSubtle, flex: 1, minWidth: 0, numberOfLines: 1 }}>
                {isZh() ? "项目 · 运行" : "Projects · Runs"}
              </Text>
              <If when={Boolean(props.onRefresh)}>
                <V2Button testID="swarm-tree-refresh" variant="ghost" size="xs" iconOnly={true} accessibilityLabel={isZh() ? "刷新项目运行列表" : "Refresh project runs"} onPress={() => props.onRefresh?.()}>
                  <UiIcon name="refresh-cw" size={12} color={p().inkSubtle} strokeWidth={1.7} />
                </V2Button>
              </If>
              <V2Button testID="swarm-tree-toggle" variant="ghost" size="xs" iconOnly={true} accessibilityLabel={isZh() ? "收起项目与运行目录" : "Collapse project directory"} onPress={props.onToggleCollapsed}>
                <UiIcon name="panel-left" size={13} color={p().inkSubtle} strokeWidth={1.7} />
              </V2Button>
            </View>

            <If when={props.groups.length === 0}>
              <Text testID="swarm-tree-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: p().inkSubtle, paddingHorizontal: 8, paddingVertical: 10 }}>
                {props.loading ? (isZh() ? "正在加载目录…" : "Loading directory…") : (isZh() ? "暂无 Swarm 运行记录" : "No Swarm runs yet")}
              </Text>
            </If>

            <If when={props.groups.length > 0}>
              <Tree
                testID="swarm-directory-native-tree"
                accessibilityLabel={isZh() ? "项目与 Swarm 运行目录" : "Projects and Swarm runs tree"}
                items={treeItems()}
                expanded={props.expandedGroupKeys.map(makeGroupId)}
                selected={selectedItemId()}
                reveal={true}
                onExpandedChange={(e) => handleExpandedChange(e.expanded)}
                onSelectedChange={(e) => handleTreeSelect(e.selected)}
                onAction={(e) => handleTreeSelect(e.id)}
                style={{ flex: 1, minHeight: 0 }}
                listStyle={{ gap: 2 }}
                renderItem={renderTreeEntry}
              />
            </If>
          </View>
        )}
      </If>
    </View>
  );
}
