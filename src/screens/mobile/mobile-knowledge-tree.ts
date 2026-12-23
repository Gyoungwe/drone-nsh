import type { KnowledgeNode } from "../../client";
import { flattenNotesWithFolder } from "../knowledge/notes";
import { isHiddenEntryName } from "../shell/hidden-files";

export interface FlatNoteItem {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly folder: string;
  readonly tags: readonly string[];
}

export interface FilteredKnowledgeTree {
  readonly nodes: KnowledgeNode[];
  readonly hiddenCount: number;
}

export interface MobileKnowledgeRow {
  readonly key: string;
  readonly node: KnowledgeNode;
  readonly depth: number;
  readonly expanded: boolean;
  readonly childCount: number;
}

function isHiddenKnowledgeNode(node: KnowledgeNode): boolean {
  return isHiddenEntryName(node.path) || isHiddenEntryName(node.title);
}

export function filterKnowledgeTree(
  nodes: readonly KnowledgeNode[],
  showHidden: boolean,
): FilteredKnowledgeTree {
  let hiddenCount = 0;
  const out: KnowledgeNode[] = [];
  for (const node of nodes) {
    if (isHiddenKnowledgeNode(node)) {
      hiddenCount += 1;
      if (!showHidden) continue;
    }
    if (node.kind === "folder") {
      const childRes = filterKnowledgeTree(node.children ?? [], showHidden);
      hiddenCount += childRes.hiddenCount;
      out.push({ ...node, children: childRes.nodes });
    } else {
      out.push(node);
    }
  }
  return { nodes: out, hiddenCount };
}

export function flattenVisibleTree(
  nodes: readonly KnowledgeNode[],
  expandedMap: Record<string, boolean>,
): MobileKnowledgeRow[] {
  const rows: MobileKnowledgeRow[] = [];
  const walk = (list: readonly KnowledgeNode[], depth: number) => {
    for (const node of list) {
      const isFolder = node.kind === "folder";
      const children = node.children ?? [];
      const expanded = isFolder && Boolean(expandedMap[node.path]);
      rows.push({
        key: node.path || node.id,
        node,
        depth,
        expanded,
        childCount: children.length,
      });
      if (expanded && children.length > 0) {
        walk(children, depth + 1);
      }
    }
  };
  walk(nodes, 0);
  return rows;
}

export function flattenMobileNotes(nodes: readonly KnowledgeNode[]): FlatNoteItem[] {
  return flattenNotesWithFolder(nodes).map(({ node, folderLabel }) => ({
    id: node.id,
    path: node.path,
    title: node.title,
    folder: folderLabel,
    tags: node.tags ?? [],
  }));
}
