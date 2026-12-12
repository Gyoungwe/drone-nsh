import type { KnowledgeNode } from "../../client";

export function visibleNote(path: string, title: string) {
  return !/(^|\/)(?:templates?|templater|模板|笔记模板)(\/|$)/i.test(path) && !/<%|\{\{title\}\}/i.test(title);
}

export function visibleTree(nodes: readonly KnowledgeNode[]): KnowledgeNode[] {
  return nodes
    .filter((n) => visibleNote(n.path, n.title))
    .map((n) => (n.children ? { ...n, children: visibleTree(n.children) } : n));
}

// Keep raw Markdown intact for editing, diff and writeback.
export function readingMarkdown(raw: string) {
  return raw
    .replace(/^\uFEFF?---[ \t]*\r?\n[\s\S]*?^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m, (match, offset) =>
      offset === 0 ? "" : match,
    )
    .replace(
      /\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\n\x60]*\x60|\[\[([^\]\n]+)\]\]/g,
      (match, body?: string) => {
        if (!body) return match;
        const [target, alias] = body.split("|");
        const name = target!.split("#")[0]!.trim();
        if (!name) return match;
        const label = alias?.trim() || name.split("/").pop() || name;
        return (
          "[" +
          label.replace(/[[\]\\]/g, "\\$&") +
          "](#wiki-" +
          encodeURIComponent(name).replace(/\)/g, "%29").replace(/\(/g, "%28") +
          ")"
        );
      },
    );
}

export function linkedNote(url: string, nodes: readonly KnowledgeNode[], current: string) {
  if (!url.startsWith("#wiki-")) return;
  let target: string;
  try {
    target = decodeURIComponent(url.slice(6)).replace(/\.md$/i, "").toLowerCase();
  } catch {
    return;
  }
  const notes: KnowledgeNode[] = [];
  function visit(group: readonly KnowledgeNode[]) {
    for (const node of group) {
      if (node.kind === "note") notes.push(node);
      if (node.children) visit(node.children);
    }
  }
  visit(nodes);
  const relative = current.slice(0, current.lastIndexOf("/") + 1).toLowerCase() + target;
  const path = (n: KnowledgeNode) => n.path.replace(/\.md$/i, "").toLowerCase();
  return (
    notes.find((n) => path(n) === target) ??
    notes.find((n) => path(n) === relative) ??
    notes.find((n) => path(n).endsWith("/" + target)) ??
    notes.find((n) => n.title.toLowerCase() === target)
  )?.path;
}
