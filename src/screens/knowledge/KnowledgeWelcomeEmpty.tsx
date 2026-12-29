import { Text, View } from "nsh";
import type { KnowledgeNode } from "../../client";
import { language } from "../../i18n";
import { PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { kt } from "./strings";

export interface KnowledgeWelcomeEmptyProps {
  readonly nodes?: readonly KnowledgeNode[];
  readonly onSelectPath?: (path: string) => void;
  readonly onCreateNote?: () => void;
  readonly onOpenGraph?: () => void;
}

export interface RecentKnowledgeNoteItem {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly folder: string;
  readonly updatedAt: number;
}

type NodeWithMtime = KnowledgeNode & { readonly updatedAt?: number; readonly mtime?: number };

function readNodeUpdatedAt(node: KnowledgeNode): number {
  const rec = node as NodeWithMtime;
  if (typeof rec.updatedAt === "number" && Number.isFinite(rec.updatedAt)) return rec.updatedAt;
  if (typeof rec.mtime === "number" && Number.isFinite(rec.mtime)) return rec.mtime;
  return 0;
}

/** Collect all notes from the tree and return the top `limit` most recently edited notes. */
export function pickRecentKnowledgeNotes(
  nodes: readonly KnowledgeNode[] | undefined,
  limit = 3,
): RecentKnowledgeNoteItem[] {
  if (!nodes?.length || limit <= 0) return [];
  const flat: Array<RecentKnowledgeNoteItem & { order: number }> = [];
  let order = 0;
  const walk = (list: readonly KnowledgeNode[], folder: string) => {
    for (const node of list) {
      if (node.kind === "note") {
        flat.push({ id: node.id, path: node.path, title: node.title, folder, updatedAt: readNodeUpdatedAt(node), order: order++ });
      } else if (node.children?.length) {
        walk(node.children, folder ? `${folder} / ${node.title}` : node.title);
      }
    }
  };
  walk(nodes, "");
  flat.sort((a, b) => (b.updatedAt !== a.updatedAt ? b.updatedAt - a.updatedAt : a.order - b.order));
  return flat.slice(0, limit).map(({ order: _order, ...item }) => item);
}

/**
 * Compact, warm editorial welcome card rendered when no knowledge note is selected.
 */
export function KnowledgeWelcomeEmpty(props: KnowledgeWelcomeEmptyProps) {
  const isZh = () => language() === "zh";
  const recentNotes = () => pickRecentKnowledgeNotes(props.nodes, 3);

  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 20 }}>
      <View
        testID="knowledge-welcome-empty"
        style={{ ...surfaceProps("card"), width: "100%", maxWidth: 440, borderRadius: RADIUS.panel, borderWidth: 1, padding: SPACE.xl, gap: SPACE.lg }}
      >
        <View style={{ gap: SPACE.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
            <UiIcon name="book-open" size={15} color={palette().inkMuted} strokeWidth={1.6} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: "600", color: palette().ink }}>
              {isZh() ? "研究知识与笔记" : "Research Notes & Knowledge"}
            </Text>
          </View>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {kt("kb.emptySelection")}
          </Text>
        </View>

        <If
          when={recentNotes().length > 0}
          else={
            <Text testID="knowledge-welcome-starter-hint" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
              {isZh()
                ? "当前知识库还没有笔记。点击下方「新建笔记」开始记录实验思路，或打开知识图谱预览结构。"
                : "No notes in this vault yet. Create your first note below or open the knowledge graph."}
            </Text>
          }
        >
          <View testID="knowledge-welcome-recent-list" style={{ gap: 4 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkSubtle }}>
              {isZh() ? "最近编辑" : "Recently Edited"}
            </Text>
            <Each of={recentNotes()} key={(item) => item.path}>
              {(item, idx) => (
                <PressableRow
                  testID={`knowledge-welcome-recent-${idx()}`}
                  radius={RADIUS.control}
                  onPress={() => props.onSelectPath?.(item().path)}
                  style={{
                    flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8,
                    paddingHorizontal: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: palette().border,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
                    <UiIcon name="file-text" size={13} color={palette().inkSubtle} strokeWidth={1.6} />
                    <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {item().title}
                    </Text>
                  </View>
                  <If when={item().folder.length > 0}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, maxWidth: 140, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {item().folder}
                    </Text>
                  </If>
                </PressableRow>
              )}
            </Each>
          </View>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <If when={Boolean(props.onCreateNote)}>
            <V2Button testID="knowledge-welcome-new-note" variant="ghost" size="sm" icon="plus" onPress={() => props.onCreateNote?.()}>
              {isZh() ? "新建笔记" : "New Note"}
            </V2Button>
          </If>
          <If when={Boolean(props.onOpenGraph)}>
            <V2Button testID="knowledge-welcome-open-graph" variant="ghost" size="sm" icon="layers" onPress={() => props.onOpenGraph?.()}>
              {isZh() ? "打开知识图谱" : "Open Knowledge Graph"}
            </V2Button>
          </If>
        </View>
      </View>
    </View>
  );
}
