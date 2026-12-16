import { Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { LayoutKind } from "nsh-graph";
import { fieldStyle, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  healthRoleLabel,
  type KnowledgeGraphColorMode,
  type KnowledgeGraphLegendItem,
  type KnowledgeGraphNodePayload,
  type KnowledgeGraphScope,
  type WikiHealthKind,
} from "./knowledge-graph-model";

export interface KnowledgeGraphToolbarProps {
  readonly isZh: boolean;
  readonly query: string;
  readonly onQueryChange: (next: string) => void;
  readonly visibleNodeCount: number;
  readonly visibleEdgeCount: number;
  readonly hubCount: number;
  readonly orphanCount: number;
  readonly loading: boolean;
  readonly colorMode: KnowledgeGraphColorMode;
  readonly onColorModeChange: (next: KnowledgeGraphColorMode) => void;
  readonly scope: KnowledgeGraphScope;
  readonly onScopeChange: (next: KnowledgeGraphScope) => void;
  readonly layout: LayoutKind;
  readonly onLayoutChange: (next: LayoutKind) => void;
  readonly showHulls: boolean;
  readonly onToggleHulls: () => void;
  readonly showTagLinks: boolean;
  readonly onToggleTagLinks: () => void;
  readonly activeFilterKey: string | null;
  readonly onQuickHealthFilter: (kind: WikiHealthKind) => void;
}

function PillGroup<T extends string>(props: {
  options: readonly { value: T; label: string; testID: string }[];
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View
      style={{
        flexDirection: "row", alignItems: "center", gap: 2, padding: 2,
        borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border,
        backgroundColor: palette().surfaceSubtle,
      }}
    >
      <Each of={props.options} key={(o) => o.value}>
        {(opt) => {
          const active = () => props.value === opt().value;
          return (
            <Button
              testID={opt().testID}
              onPress={() => props.onChange(opt().value)}
              style={{
                paddingHorizontal: 8, height: 22, borderRadius: RADIUS.pill,
                alignItems: "center", justifyContent: "center",
                backgroundColor: active() ? palette().primary : "transparent",
              }}
            >
              <Text style={{ fontSize: 11, fontWeight: active() ? "600" : "500", color: active() ? palette().primaryForeground : palette().inkMuted }}>
                {opt().label}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}

function ToggleChip(props: { testID: string; active: boolean; label: string; onPress: () => void }) {
  return (
    <Button
      testID={props.testID}
      onPress={props.onPress}
      style={{
        paddingHorizontal: 8, height: 26, borderRadius: RADIUS.pill, borderWidth: 1,
        borderColor: props.active ? palette().primary : palette().border,
        backgroundColor: props.active ? palette().surfaceHover : palette().surfaceSubtle,
        alignItems: "center", justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: props.active ? "600" : "500", color: props.active ? palette().primary : palette().inkMuted }}>
        {props.label}
      </Text>
    </Button>
  );
}

/** Compact single-row top control bar for KnowledgeGraphView. */
export function KnowledgeGraphToolbar(props: KnowledgeGraphToolbarProps) {
  const colorOpts = () => [
    { value: "cluster" as const, label: props.isZh ? "星团" : "Clusters", testID: "knowledge-graph-mode-cluster" },
    { value: "category" as const, label: props.isZh ? "分类" : "Category", testID: "knowledge-graph-mode-category" },
    { value: "health" as const, label: props.isZh ? "健康" : "Health", testID: "knowledge-graph-mode-health" },
  ];
  const scopeOpts = () => [
    { value: "global" as const, label: props.isZh ? "全局" : "Global", testID: "knowledge-graph-scope-global" },
    { value: "local-1" as const, label: props.isZh ? "1跳" : "1-Hop", testID: "knowledge-graph-scope-local-1" },
    { value: "local-2" as const, label: props.isZh ? "2跳" : "2-Hop", testID: "knowledge-graph-scope-local-2" },
  ];
  const layoutOpts = () => [
    { value: "force" as const, label: props.isZh ? "力导" : "Force", testID: "knowledge-graph-layout-force" },
    { value: "circular" as const, label: props.isZh ? "环形" : "Ring", testID: "knowledge-graph-layout-circular" },
    { value: "hierarchical" as const, label: props.isZh ? "层级" : "Tree", testID: "knowledge-graph-layout-hierarchical" },
  ];

  return (
    <View
      testID="knowledge-graph-toolbar"
      style={{
        flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between",
        gap: 8, paddingHorizontal: 12, paddingVertical: 8,
        borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surface,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, flexShrink: 1 }}>
        <Input
          testID="knowledge-graph-search"
          value={props.query}
          placeholder={props.isZh ? "搜索节点或标签…" : "Search nodes or tags…"}
          onChange={(e) => props.onQueryChange(e.value)}
          style={{ ...fieldStyle({ density: "compact" }), width: 156, height: 28 }}
        />
        <View
          testID="knowledge-graph-stats"
          style={{
            flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, height: 26,
            borderRadius: RADIUS.pill, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle,
          }}
        >
          <Text style={{ fontSize: 11, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
            {props.isZh ? `${props.visibleNodeCount} 节点 · ${props.visibleEdgeCount} 关联` : `${props.visibleNodeCount} nodes · ${props.visibleEdgeCount} links`}
          </Text>
          <Button
            testID="knowledge-graph-hub-chip"
            onPress={() => props.onQuickHealthFilter("hub")}
            style={{ flexDirection: "row", alignItems: "center", gap: 4, opacity: props.activeFilterKey === "hub" ? 1 : 0.88 }}
          >
            <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().graph.health.hub }} />
            <Text style={{ fontSize: 11, fontWeight: props.activeFilterKey === "hub" ? "700" : "500", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().ink }}>
              {props.isZh ? `${props.hubCount} 枢纽` : `${props.hubCount} hubs`}
            </Text>
          </Button>
          <If when={props.orphanCount > 0}>
            <Button
              testID="knowledge-graph-orphan-chip"
              onPress={() => props.onQuickHealthFilter("orphan")}
              style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
            >
              <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().graph.health.orphan }} />
              <Text style={{ fontSize: 11, fontWeight: props.activeFilterKey === "orphan" ? "700" : "500", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().destructive }}>
                {props.isZh ? `${props.orphanCount} 孤岛` : `${props.orphanCount} orphan`}
              </Text>
            </Button>
          </If>
        </View>
        <If when={props.loading}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {props.isZh ? "索引中…" : "Indexing…"}
          </Text>
        </If>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <PillGroup options={colorOpts()} value={props.colorMode} onChange={props.onColorModeChange} />
        <PillGroup options={scopeOpts()} value={props.scope} onChange={props.onScopeChange} />
        <PillGroup options={layoutOpts()} value={props.layout} onChange={props.onLayoutChange} />
        <ToggleChip testID="knowledge-graph-hulls-toggle" active={props.showHulls} label={props.isZh ? "光晕" : "Hulls"} onPress={props.onToggleHulls} />
        <ToggleChip testID="knowledge-graph-tags-toggle" active={props.showTagLinks} label={props.isZh ? "标签线" : "Tags"} onPress={props.onToggleTagLinks} />
      </View>
    </View>
  );
}

/** Bottom-left floating glass legend card with click-to-filter support. */
export function KnowledgeGraphLegend(props: {
  readonly isZh: boolean;
  readonly colorMode: KnowledgeGraphColorMode;
  readonly items: readonly KnowledgeGraphLegendItem[];
  readonly activeFilterKey: string | null;
  readonly onToggleFilter: (id: string) => void;
  readonly onClearFilter: () => void;
}) {
  const heading = () =>
    props.colorMode === "health"
      ? (props.isZh ? "Karpathy Wiki 体检" : "Wiki Health")
      : props.colorMode === "category"
        ? (props.isZh ? "目录分类" : "Categories")
        : (props.isZh ? "主题星团" : "Topic Clusters");

  return (
    <View
      testID="knowledge-graph-legend"
      style={{
        ...surfaceProps("floating"), position: "absolute", left: 12, bottom: 12,
        minWidth: 164, maxWidth: 236, borderRadius: RADIUS.overlay, borderWidth: 1,
        paddingHorizontal: 10, paddingVertical: 8, gap: 5,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontSize: 10.5, fontWeight: "600", color: palette().inkSubtle }}>{heading()}</Text>
        <If when={props.activeFilterKey !== null}>
          <Button testID="knowledge-graph-legend-clear" onPress={props.onClearFilter}>
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: palette().primary }}>
              {props.isZh ? "全部" : "All"}
            </Text>
          </Button>
        </If>
      </View>
      <Each of={props.items.slice(0, 6)} key={(item) => item.id}>
        {(item) => {
          const active = () => props.activeFilterKey === item().id;
          const dimmed = () => props.activeFilterKey !== null && !active();
          return (
            <Button
              testID={`knowledge-graph-legend-${item().id}`}
              onPress={() => props.onToggleFilter(item().id)}
              style={{
                flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8,
                paddingHorizontal: 6, paddingVertical: 3, borderRadius: RADIUS.tag,
                backgroundColor: active() ? palette().surfaceHover : "transparent",
                opacity: dimmed() ? 0.52 : 1,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
                <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: item().color, flexShrink: 0 }} />
                <Text style={{ fontSize: 11.5, fontWeight: active() ? "600" : "400", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {item().label}
                </Text>
              </View>
              <Text style={{ fontSize: 11, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                {String(item().count)}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}

/** Bottom-right floating glass viewport zoom & fit bar. */
export function KnowledgeGraphZoomBar(props: {
  readonly isZh: boolean;
  readonly onZoomOut: () => void;
  readonly onFit: () => void;
  readonly onZoomIn: () => void;
}) {
  return (
    <View
      testID="knowledge-graph-zoom-bar"
      style={{
        ...surfaceProps("floating"), position: "absolute", right: 12, bottom: 12,
        borderRadius: RADIUS.overlay, borderWidth: 1, padding: 3,
        flexDirection: "row", alignItems: "center", gap: 2,
      }}
    >
      <V2Button testID="knowledge-graph-zoom-out" variant="ghost" size="xs" onPress={props.onZoomOut}>−</V2Button>
      <V2Button testID="knowledge-graph-fit-btn" variant="ghost" size="xs" onPress={props.onFit}>
        {props.isZh ? "适应" : "Fit"}
      </V2Button>
      <V2Button testID="knowledge-graph-zoom-in" variant="ghost" size="xs" onPress={props.onZoomIn}>+</V2Button>
    </View>
  );
}

/** Top-right floating glass node inspector card (never overlaps bottom legend or zoom bar). */
export function KnowledgeGraphDetailCard(props: {
  readonly isZh: boolean;
  readonly node: KnowledgeGraphNodePayload;
  readonly scope: KnowledgeGraphScope;
  readonly onToggleLocalScope: () => void;
  readonly onOpenNote: (path: string) => void;
  readonly onCiteNote?: (node: KnowledgeGraphNodePayload) => void;
  readonly onDismiss: () => void;
}) {
  const roleColor = () => palette().graph.health[props.node.health];
  const roleText = () => {
    const base = healthRoleLabel(props.node.health, props.isZh);
    if (props.node.inDegree > 0) return props.isZh ? `${base} · 被引用 ${props.node.inDegree} 次` : `${base} · ${props.node.inDegree} backlinks`;
    if (props.node.outDegree > 0) return props.isZh ? `${base} · 出链 ${props.node.outDegree}` : `${base} · ${props.node.outDegree} outlinks`;
    return base;
  };

  return (
    <View
      testID="knowledge-graph-detail-card"
      style={{
        ...surfaceProps("floating"), position: "absolute", top: 12, right: 12,
        width: 268, borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().borderStrong,
        padding: 12, gap: 7,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 5, flex: 1, minWidth: 0 }}>
          <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: roleColor() }} />
          <Text style={{ fontSize: 11, fontWeight: "600", color: roleColor(), numberOfLines: 1 }}>
            {roleText()}
          </Text>
        </View>
        <Button testID="knowledge-graph-detail-close" onPress={props.onDismiss} style={{ paddingHorizontal: 4 }}>
          <Text style={{ fontSize: 13, color: palette().inkSubtle }}>×</Text>
        </Button>
      </View>

      <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink, numberOfLines: 2 }}>
        {props.node.title}
      </Text>
      <Text style={{ fontSize: 11, color: palette().inkSubtle, numberOfLines: 1 }}>
        {props.isZh
          ? `${props.node.clusterName} · ${props.node.linkCount} 条关联`
          : `${props.node.clusterName} · ${props.node.linkCount} links`}
      </Text>

      <If when={props.node.tags.length > 0}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          <Each of={props.node.tags.slice(0, 4)} key={(t) => t}>
            {(tag) => <MetaTag>{`#${tag()}`}</MetaTag>}
          </Each>
        </View>
      </If>

      <If when={Boolean(props.node.summary)}>
        <Text style={{ fontSize: 11.5, color: palette().inkMuted, lineHeight: 16, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {props.node.summary}
        </Text>
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
        <V2Button testID="knowledge-graph-focus-1hop-btn" variant="ghost" size="xs" onPress={props.onToggleLocalScope}>
          {props.scope === "local-1" ? (props.isZh ? "返回全局" : "Global") : (props.isZh ? "聚焦 1跳" : "1-Hop")}
        </V2Button>
        <If when={props.node.kind === "note"}>
          <V2Button testID="knowledge-graph-open-btn" variant="secondary" size="xs" onPress={() => props.onOpenNote(props.node.path)}>
            {props.isZh ? "打开笔记" : "Open"}
          </V2Button>
        </If>
        <If when={props.node.kind === "note" && Boolean(props.onCiteNote)}>
          <V2Button testID="knowledge-graph-cite-btn" variant="primary" size="xs" onPress={() => props.onCiteNote?.(props.node)}>
            {props.isZh ? "引用进对话" : "Cite"}
          </V2Button>
        </If>
      </View>
    </View>
  );
}

/** Centered empty / zero-match overlay card with one-click filter reset. */
export function KnowledgeGraphEmptyState(props: {
  readonly isZh: boolean;
  readonly hasAnyNodes: boolean;
  readonly onResetFilters: () => void;
}) {
  return (
    <View
      testID="knowledge-graph-empty-state"
      style={{
        position: "absolute", top: 0, right: 0, bottom: 0, left: 0,
        alignItems: "center", justifyContent: "center", pointerEvents: "box-none",
      }}
    >
      <View
        style={{
          ...surfaceProps("floating"), maxWidth: 296, paddingHorizontal: 16, paddingVertical: 14,
          borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().borderStrong,
          alignItems: "center", gap: 8,
        }}
      >
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
          {props.hasAnyNodes
            ? (props.isZh ? "未找到匹配的知识节点" : "No matching knowledge nodes")
            : (props.isZh ? "暂无可展示的知识图谱" : "No knowledge nodes yet")}
        </Text>
        <Text style={{ fontSize: 11.5, color: palette().inkMuted, textAlign: "center", lineHeight: 16 }}>
          {props.hasAnyNodes
            ? (props.isZh ? "当前搜索词、图例过滤或局部邻域条件下没有可见节点。" : "No nodes match the current search, legend filter, or local scope.")
            : (props.isZh ? "在知识库中新建笔记或添加 [[双链]] 后即可生成星团图谱。" : "Create notes or add [[wikilinks]] to populate the graph.")}
        </Text>
        <If when={props.hasAnyNodes}>
          <V2Button testID="knowledge-graph-empty-reset" variant="secondary" size="xs" onPress={props.onResetFilters}>
            {props.isZh ? "重置筛选" : "Reset filters"}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
