import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { EmptyState } from "../../primitives/Frames";
import type { ViewRef } from "nsh";
import { List, Text, View } from "nsh";
import { Button, Input, Tree, type TreeEntry, type TreeItem } from "nsh/base";
import type { KnowledgeDocument, KnowledgeNode } from "../../client";
import { Switch, TREE_INDENT, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { extractSearchSnippet, flattenNotesWithFolder } from "./notes";
import { kt } from "./strings";

export interface KnowledgeTreeProps {
  nodes: readonly KnowledgeNode[];
  expandedIds: readonly string[];
  selectedPath: string | null;
  searchQuery: string;
  searchResults: readonly KnowledgeDocument[];
  onSearchChange: (query: string) => void;
  onExpandedChange: (ids: string[]) => void;
  onSelectPath: (path: string) => void;
  createButtonRef?: (button: ViewRef) => void;
  onCreateNote?: () => void;
  showHidden?: boolean;
  showHiddenDisabled?: boolean;
  onShowHiddenChange?: (next: boolean) => void;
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

export function collectTopFolderIds(nodes: readonly KnowledgeNode[]): string[] {
  return nodes.filter((n) => n.kind === "folder").map((n) => n.id);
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

export { flattenNotesWithFolder as flattenNotes };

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

  return (
    <View
      testID={props.testID ?? "knowledge-tree-pane"}
      style={{
        flex: 1,
        backgroundColor: "transparent",
        borderRightWidth: 1,
        borderRightColor: palette().border,
        paddingRight: 10,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <V2Button
          buttonRef={props.createButtonRef}
          testID="knowledge-new-note-btn"
          variant="secondary"
          size="xs"
          onPress={() => props.onCreateNote?.()}
        >
          {kt("kb.btnNewNote")}
        </V2Button>
        <If when={!isSearching() && allFolderIds().length > 0}>
          <V2Button
            variant="ghost"
            size="sm"
            icon="chevrons-up-down"
            testID="knowledge-toggle-folders"
            onPress={() => props.onExpandedChange(allExpanded() ? [] : allFolderIds())}
          >
            {allExpanded() ? kt("kb.collapseAll") : kt("kb.expandAll")}
          </V2Button>
        </If>
      </View>

      {/* Live Search Input */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input
          testID="knowledge-search-input"
          value={props.searchQuery}
          placeholder={kt("kb.searchPlaceholder")}
          onChange={(e) => props.onSearchChange(e.value)}
          focusVisibleStyle={inputFocusStyle()}
          style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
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
        <View style={{ flex: 1, minHeight: 0, gap: 6 }} testID="knowledge-search-results">
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {kt("kb.searchResults", { count: props.searchResults.length })}
          </Text>
          <If when={props.searchResults.length === 0}>
            <EmptyState density="compact" title={kt("kb.searchEmpty")} />
          </If>
          <If when={props.searchResults.length > 0}>
            <List
              testID="knowledge-search-results-list"
              each={props.searchResults}
              keyExtractor={(doc) => doc.path}
              estimatedItemSize={68}
              style={{ flex: 1, minHeight: 0 }}
              contentStyle={{ gap: 2, paddingBottom: 4 }}
            >
              {(doc) => {
                const isActive = () => props.selectedPath === doc().path;
                const snippet = () => extractSearchSnippet(doc().content, props.searchQuery);
                return (
                  <Button
                    testID={`knowledge-search-hit-${doc().path}`}
                    selected={isActive()}
                    onPress={() => props.onSelectPath(doc().path)}
                    style={{
                      paddingHorizontal: SPACE.sm,
                      paddingVertical: SPACE.sm,
                      borderRadius: RADIUS.control,
                      borderBottomWidth: 1,
                      borderBottomColor: palette().border,
                      backgroundColor: isActive() ? palette().surfaceHover : "transparent",
                      gap: SPACE.xxs,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: isActive() ? "600" : "500",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {doc().title}
                    </Text>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontFamily: "monospace",
                        color: palette().inkSubtle,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {doc().path}
                    </Text>
                    <If when={snippet().length > 0}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: palette().inkMuted,
                          numberOfLines: 2,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {snippet()}
                      </Text>
                    </If>
                  </Button>
                );
              }}
            </List>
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
          style={{ flex: 1, minHeight: 0 }}
          listStyle={{ gap: SPACE.xxs }}
          renderItem={(entry: TreeEntry) => {
            const isExpanded = () => props.expandedIds.includes(entry.id);
            const isSelected = () => !entry.folder && nodeMap().get(entry.id)?.path === props.selectedPath;
            const guideLevels = Array.from({ length: entry.depth }, (_, i) => i);
            return (
              <View
                testID={`knowledge-node-${entry.id}`}
                style={{
                  position: "relative",
                  minHeight: CONTROL_HEIGHT.sm,
                  justifyContent: "center",
                  paddingLeft: SPACE.sm + entry.depth * TREE_INDENT,
                  paddingRight: SPACE.sm,
                  paddingVertical: SPACE.smOptical,
                  borderRadius: RADIUS.control,
                  backgroundColor: isSelected() ? palette().surfaceHover : "transparent",
                  gap: SPACE.xxs,
                }}
              >
                <Each of={guideLevels} key={(lvl) => `g-${lvl}`}>
                  {(lvl) => (
                    <View
                      testID={`knowledge-tree-guide-${entry.id}-${lvl()}`}
                      style={{
                        position: "absolute",
                        left: SPACE.sm + SPACE.smOptical + lvl() * TREE_INDENT,
                        top: 0,
                        bottom: 0,
                        width: 1,
                        backgroundColor: palette().treeLine,
                        pointerEvents: "none",
                      }}
                    />
                  )}
                </Each>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                  <View
                    testID={`knowledge-node-arrow-${entry.id}`}
                    style={{ width: 12, height: 12, alignItems: "center", justifyContent: "center", flexShrink: 0 }}
                  >
                    <If
                      when={entry.folder}
                      else={<UiIcon name="file-text" size={11} color={palette().inkSubtle} strokeWidth={1.6} />}
                    >
                      <UiIcon
                        name={isExpanded() ? "chevron-down" : "chevron-right"}
                        size={11}
                        color={palette().inkSubtle}
                        strokeWidth={1.8}
                      />
                    </If>
                  </View>
                  <If when={entry.folder}>
                    <UiIcon
                      name={isExpanded() ? "folder-open" : "folder"}
                      size={12}
                      color={palette().inkMuted}
                      strokeWidth={1.6}
                    />
                  </If>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: entry.folder || isSelected() ? "600" : "400",
                      color: entry.folder || isSelected() ? palette().ink : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {entry.label}
                  </Text>
                </View>
              </View>
            );
          }}
        />
      </If>

      {/* Low-noise footer toggle for hidden/system notes */}
      <If when={props.onShowHiddenChange !== undefined}>
        <View
          style={{
            paddingTop: 8,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Switch
            testID="knowledge-show-hidden"
            label={kt("kb.showHidden")}
            checked={Boolean(props.showHidden)}
            disabled={Boolean(props.showHiddenDisabled)}
            onCheckedChange={(v) => props.onShowHiddenChange?.(v)}
          />
        </View>
      </If>
    </View>
  );
}
