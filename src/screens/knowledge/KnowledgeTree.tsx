import { Scroll, Text, View } from "nsh";
import { Button, Input, Tree, type TreeEntry, type TreeItem } from "nsh/base";
import type { KnowledgeDocument, KnowledgeNode, KnowledgeVaultInfo } from "../../client";
import { CountBadge, MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { kt } from "./strings";

export interface KnowledgeTreeProps {
  nodes: readonly KnowledgeNode[];
  expandedIds: readonly string[];
  selectedPath: string | null;
  searchQuery: string;
  searchResults: readonly KnowledgeDocument[];
  searching?: boolean;
  activeVault?: KnowledgeVaultInfo | null;
  tidyRunning?: boolean;
  onSearchChange: (query: string) => void;
  onExpandedChange: (ids: string[]) => void;
  onSelectPath: (path: string) => void;
  onCreateNote?: () => void;
  onOpenVaultManager?: () => void;
  onRunTidy?: () => void;
  testID?: string;
}

export function collectFolderIds(nodes: readonly KnowledgeNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.kind === "folder") {
      out.push(n.id);
      if (n.children?.length) out.push(...collectFolderIds(n.children));
    }
  }
  return out;
}

export function countNotes(nodes: readonly KnowledgeNode[]): number {
  return nodes.reduce(
    (sum, n) => sum + (n.kind === "note" ? 1 : 0) + (n.children?.length ? countNotes(n.children) : 0),
    0,
  );
}

export function findFirstNotePath(nodes: readonly KnowledgeNode[]): string | null {
  for (const n of nodes) {
    if (n.kind === "note") return n.path;
    if (n.children?.length) {
      const hit = findFirstNotePath(n.children);
      if (hit) return hit;
    }
  }
  return null;
}

function indexNodesById(
  nodes: readonly KnowledgeNode[],
  map = new Map<string, KnowledgeNode>(),
): Map<string, KnowledgeNode> {
  for (const n of nodes) {
    map.set(n.id, n);
    if (n.children?.length) indexNodesById(n.children, map);
  }
  return map;
}

function toTreeItems(nodes: readonly KnowledgeNode[]): TreeItem[] {
  return nodes.map((n) => ({
    id: n.id,
    label: n.title,
    expandable: n.kind === "folder",
    children: n.children?.length ? toTreeItems(n.children) : undefined,
  }));
}

/**
 * Left knowledge vault navigation:
 * Compact action bar (+ New Note / Bind or Switch Vault / Run kb-tidy) +
 * live search + NSH native virtualized `<Tree>`.
 */
export function KnowledgeTree(props: KnowledgeTreeProps) {
  const nodeMap = () => indexNodesById(props.nodes);
  const allFolderIds = () => collectFolderIds(props.nodes);
  const isSearching = () => props.searchQuery.trim().length > 0;
  const allExpanded = () =>
    allFolderIds().length > 0 && allFolderIds().every((id) => props.expandedIds.includes(id));

  const selectedNodeId = (): string | null => {
    if (!props.selectedPath) return null;
    for (const [id, n] of nodeMap().entries()) {
      if (n.kind === "note" && n.path === props.selectedPath) return id;
    }
    return null;
  };

  const handleSelectId = (id: string) => {
    const node = nodeMap().get(id);
    if (node?.kind === "note") props.onSelectPath(node.path);
  };

  const hasActions = () =>
    Boolean(props.onCreateNote || props.onOpenVaultManager || props.onRunTidy);

  return (
    <View
      testID={props.testID ?? "knowledge-tree-pane"}
      style={{
        flex: 1,
        backgroundColor: palette().surface,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 12,
        gap: 10,
      }}
    >
      {/* Header: Title + Note Count + Expand/Collapse */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 }}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.md,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.activeVault?.name ?? kt("kb.title")}
          </Text>
          <CountBadge count={countNotes(props.nodes)} testID="knowledge-note-count" />
        </View>
        <If when={!isSearching() && allFolderIds().length > 0}>
          <V2Button
            variant="ghost"
            size="xs"
            testID="knowledge-toggle-folders"
            onPress={() => props.onExpandedChange(allExpanded() ? [] : allFolderIds())}
          >
            {allExpanded() ? kt("kb.collapseAll") : kt("kb.expandAll")}
          </V2Button>
        </If>
      </View>

      {/* Compact Vault Action Bar */}
      <If when={hasActions()}>
        <View
          testID="knowledge-tree-actions"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          <If when={Boolean(props.onCreateNote)}>
            <V2Button
              testID="knowledge-new-note-btn"
              variant="secondary"
              size="xs"
              onPress={() => props.onCreateNote?.()}
            >
              {kt("kb.btnNewNote")}
            </V2Button>
          </If>
          <If when={Boolean(props.onOpenVaultManager)}>
            <V2Button
              testID="knowledge-vault-btn"
              variant="ghost"
              size="xs"
              onPress={() => props.onOpenVaultManager?.()}
            >
              {kt("kb.btnBindVault")}
            </V2Button>
          </If>
          <If when={Boolean(props.onRunTidy)}>
            <V2Button
              testID="knowledge-tidy-btn"
              variant="ghost"
              size="xs"
              disabled={props.tidyRunning}
              busy={props.tidyRunning}
              onPress={() => props.onRunTidy?.()}
            >
              {props.tidyRunning ? kt("kb.btnTidying") : kt("kb.btnRunTidy")}
            </V2Button>
          </If>
        </View>
      </If>

      {/* Live Search Input */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input
          testID="knowledge-search-input"
          value={props.searchQuery}
          placeholder={kt("kb.searchPlaceholder")}
          onChange={(e) => props.onSearchChange(e.value)}
          style={{
            flex: 1,
            height: 32,
            paddingHorizontal: 10,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().canvas,
            color: palette().ink,
            fontSize: TYPOGRAPHY.fontSize.sm,
          }}
        />
        <If when={isSearching()}>
          <V2Button
            variant="ghost"
            size="xs"
            testID="knowledge-search-clear"
            onPress={() => props.onSearchChange("")}
          >
            {kt("kb.searchClear")}
          </V2Button>
        </If>
      </View>

      <If when={isSearching()}>
        <View style={{ flex: 1, gap: 8 }} testID="knowledge-search-results">
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {kt("kb.searchResults", { count: props.searchResults.length })}
          </Text>
          <If when={props.searchResults.length === 0}>
            <View style={{ paddingVertical: 20, alignItems: "center" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkMuted }}>
                {kt("kb.searchEmpty")}
              </Text>
            </View>
          </If>
          <If when={props.searchResults.length > 0}>
            <Scroll style={{ flex: 1 }} contentStyle={{ gap: 6 }}>
              <Each of={props.searchResults} key={(doc) => doc.path}>
                {(doc) => {
                  const isActive = () => props.selectedPath === doc().path;
                  return (
                    <Button
                      testID={`knowledge-search-hit-${doc().path}`}
                      selected={isActive()}
                      onPress={() => props.onSelectPath(doc().path)}
                      style={{
                        padding: 10,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: isActive() ? palette().borderStrong : palette().border,
                        backgroundColor: isActive() ? palette().surfaceHover : palette().canvas,
                        gap: 4,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          fontWeight: isActive() ? "600" : "500",
                          color: palette().ink,
                        }}
                      >
                        {doc().title}
                      </Text>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                        {doc().path}
                      </Text>
                      <If when={doc().tags.length > 0}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: 2 }}>
                          <Each of={doc().tags} key={(tag) => tag}>
                            {(tag) => <MetaTag>{tag()}</MetaTag>}
                          </Each>
                        </View>
                      </If>
                    </Button>
                  );
                }}
              </Each>
            </Scroll>
          </If>
        </View>
      </If>

      <If when={!isSearching()}>
        <Tree
          testID="knowledge-native-tree"
          accessibilityLabel={kt("kb.treeLabel")}
          items={toTreeItems(props.nodes)}
          expanded={[...props.expandedIds]}
          selected={selectedNodeId()}
          reveal={true}
          onExpandedChange={(e) => props.onExpandedChange(e.expanded)}
          onSelectedChange={(e) => handleSelectId(e.selected)}
          onAction={(e) => handleSelectId(e.id)}
          style={{ flex: 1 }}
          listStyle={{ gap: 2 }}
          renderItem={(entry: TreeEntry) => {
            const node = nodeMap().get(entry.id);
            const isExpanded = props.expandedIds.includes(entry.id);
            const isSelected = !entry.folder && node?.path === props.selectedPath;
            const tags = node?.tags ?? [];
            return (
              <View
                testID={`knowledge-node-${entry.id}`}
                style={{
                  paddingLeft: 8 + entry.depth * 14,
                  paddingRight: 8,
                  paddingVertical: 7,
                  borderRadius: RADIUS.control,
                  backgroundColor: isSelected ? palette().surfaceHover : "transparent",
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={{ fontSize: 10, color: palette().inkSubtle, width: 12 }}>
                    {entry.folder ? (isExpanded ? "▾" : "▸") : "·"}
                  </Text>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: entry.folder || isSelected ? "600" : "400",
                      color: entry.folder || isSelected ? palette().ink : palette().inkMuted,
                    }}
                  >
                    {entry.label}
                  </Text>
                </View>
                <If when={!entry.folder && tags.length > 0}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, paddingLeft: 18 }}>
                    <Each of={tags} key={(tag) => tag}>
                      {(tag) => <MetaTag>{tag()}</MetaTag>}
                    </Each>
                  </View>
                </If>
              </View>
            );
          }}
        />
      </If>
    </View>
  );
}
