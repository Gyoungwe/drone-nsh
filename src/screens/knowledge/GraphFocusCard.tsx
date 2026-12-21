import { effect, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import { RevealCard } from "../../motion";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, surfaceProps, TYPOGRAPHY } from "../../theme";
import {
  healthRoleLabel,
  type KnowledgeGraphNodePayload,
  type KnowledgeGraphScope,
} from "./knowledge-graph-model";

export interface GraphFocusCardProps {
  readonly isZh: boolean;
  readonly node: KnowledgeGraphNodePayload | null;
  readonly scope: KnowledgeGraphScope;
  readonly onToggleLocalScope: () => void;
  readonly onOpenNote: (path: string) => void;
  readonly onCiteNote?: (node: KnowledgeGraphNodePayload) => void;
  readonly onDismiss: () => void;
}

/**
 * Top-right solid floating node inspector card anchored to sticky selection.
 * Uses `RevealCard` + `floatingSolid` (0 dynamic blur) and stays mounted across node switches.
 */
export function GraphFocusCard(props: GraphFocusCardProps) {
  const cachedNode = signal<KnowledgeGraphNodePayload | null>(props.node);

  effect(() => {
    const next = props.node;
    if (next !== null) cachedNode.set(next);
  });

  const activeNode = () => props.node ?? cachedNode();

  const roleColor = () => {
    const n = activeNode();
    return n ? palette().graph.health[n.health] : palette().inkSubtle;
  };

  const roleText = () => {
    const n = activeNode();
    if (!n) return "";
    const base = healthRoleLabel(n.health, props.isZh);
    if (n.inDegree > 0) {
      return props.isZh ? `${base} · 被引用 ${n.inDegree} 次` : `${base} · ${n.inDegree} backlinks`;
    }
    if (n.outDegree > 0) {
      return props.isZh ? `${base} · 出链 ${n.outDegree}` : `${base} · ${n.outDegree} outlinks`;
    }
    return base;
  };

  return (
    <RevealCard
      show={props.node !== null}
      axis="x"
      distance={8}
      onExited={() => {
        if (props.node === null) cachedNode.set(null);
      }}
      style={{
        position: "absolute",
        top: 12,
        right: 12,
        width: 268,
        pointerEvents: props.node !== null ? "auto" : "none",
      }}
    >
      <If when={activeNode() !== null}>
        <View
          testID="knowledge-graph-detail-card"
          style={{
            ...surfaceProps("floatingSolid"),
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            padding: 12,
            gap: 7,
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
            {activeNode()!.title}
          </Text>
          <Text style={{ fontSize: 11, color: palette().inkSubtle, numberOfLines: 1 }}>
            {props.isZh
              ? `${activeNode()!.clusterName} · ${activeNode()!.linkCount} 条关联`
              : `${activeNode()!.clusterName} · ${activeNode()!.linkCount} links`}
          </Text>

          <If when={activeNode()!.tags.length > 0}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
              <Each of={activeNode()!.tags.slice(0, 4)} key={(t) => t}>
                {(tag) => <MetaTag>{`#${tag()}`}</MetaTag>}
              </Each>
            </View>
          </If>

          <If when={Boolean(activeNode()!.summary)}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                lineHeight: 16,
                numberOfLines: 2,
                textOverflow: "ellipsis",
              }}
            >
              {activeNode()!.summary}
            </Text>
          </If>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 2 }}>
            <V2Button testID="knowledge-graph-focus-1hop-btn" variant="ghost" size="xs" onPress={props.onToggleLocalScope}>
              {props.scope === "local-1" ? (props.isZh ? "返回全局" : "Global") : (props.isZh ? "聚焦 1跳" : "1-Hop")}
            </V2Button>
            <If when={activeNode()!.kind === "note"}>
              <V2Button
                testID="knowledge-graph-open-btn"
                variant="secondary"
                size="xs"
                onPress={() => props.onOpenNote(activeNode()!.path)}
              >
                {props.isZh ? "打开笔记" : "Open"}
              </V2Button>
            </If>
            <If when={activeNode()!.kind === "note" && Boolean(props.onCiteNote)}>
              <V2Button
                testID="knowledge-graph-cite-btn"
                variant="primary"
                size="xs"
                onPress={() => props.onCiteNote?.(activeNode()!)}
              >
                {props.isZh ? "引用进对话" : "Cite"}
              </V2Button>
            </If>
          </View>
        </View>
      </If>
    </RevealCard>
  );
}

export { GraphFocusCard as KnowledgeGraphDetailCard };
