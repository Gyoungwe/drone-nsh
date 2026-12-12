import type { KnowledgeDocument, KnowledgeNode } from "../../client";

const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;
const reserved = /^(?:system|setup|automation|checklist|templates?|indexes|index|navigation|dashboard|attachments?|generated|auto-generated|系统|模板|索引|导航)(?:\/|$)/i;
const folders = /^(?:indexes|templates?|templater|attachments?|模板|笔记模板|附件|索引|\.obsidian)$/i;

// Only inspect top-level metadata, never prose, examples or a later thematic break.
function metadata(content: string) {
  const match = header.exec(content);
  return match?.index === 0 ? match[1] ?? "" : "";
}

function internalFields(yaml: string) {
  let list = false;
  for (const line of yaml.split(/\r?\n/)) {
    const field = /^(class|type|status|tags):\s*(.*)$/i.exec(line);
    if (field) list = true;
    else if (!line.trim() || /^\s*#/.test(line)) continue;
    else if (!/^\s*-\s+/.test(line)) list = false;
    if (!list) continue;
    const value = field ? field[2]! : line.replace(/^\s*-\s+/, "");
    if (value.replace(/\s+#\s.*$/, "").split(/[,\[\]]/).some(token =>
      reserved.test(token.trim().replace(/^["']?#?|["']$/g, "")))) return true;
  }
  return false;
}

export function visibleNote(path: string, title: string, tags: readonly string[] = [], content = "") {
  const yaml = metadata(content);
  if (internalFields(yaml) || tags.some(tag => reserved.test(tag.replace(/^#/, "")))) return false;
  const parts = path.replace(/\\/g, "/").split("/");
  const base = parts.pop()!.replace(/\.md$/i, "");
  if (parts.some(p => folders.test(p))) return false;
  if (!parts.length && /^home$/i.test(base) && (/^schema:/im.test(yaml) || /pi-agent-managed:start/.test(content))) return false;
  if (/<%|\{\{(?:title|date|time)\}\}/i.test(title + base)) return false;
  if (parts.some(p => /^inbox$/i.test(p))) {
    if (/模板|(?:^|[ _-])template(?:$|[ ._-])|<%|\{\{title\}\}/i.test(base + " " + title)) return false;
    // Legacy vault setup notes lack frontmatter. Limit the fallback to Inbox.
    if ([base, title].some(name => /^(?:Obsidian (?:Vault|科研知识库管理计划|维护指南)|Research & Code Wiki|WIKI\.md |使用指南$|\d+-Projects \(empty file\))/i.test(name))) return false;
    if (/<%|\{\{(?:title|date|time)\}\}/i.test(content.slice(0, 200))) return false;
  }
  return ![title, base].some(name => /^(?:Vault\s*(?:重构完成报告|配置指南)|插件启用验证清单|Obsidian Vault 自动化管理系统|Wiki 首页|研究仪表盘|研究总览 Dashboard|Inbox Index|Excalidraw Data)/i.test(name.replace(/^[^\w\u3400-\u9fff]+/, "")));
}

export const visibleDocument = (d: KnowledgeDocument) => visibleNote(d.path, d.title, d.tags, d.content);

export function visibleTree(nodes: readonly KnowledgeNode[], docs = new Map<string, KnowledgeDocument>()): KnowledgeNode[] {
  const result: KnowledgeNode[] = [];
  for (const node of nodes) {
    if (node.kind === "folder") {
      if (folders.test(node.title)) continue;
      const children = visibleTree(node.children ?? [], docs);
      if (children.length) result.push({ ...node, children });
    } else {
      const doc = docs.get(node.path);
      if (visibleNote(node.path, node.title, node.tags, doc?.content) && (!doc || visibleDocument(doc))) result.push(node);
    }
  }
  return result;
}

export function sections(raw: string, root = "", current = "") {
  const items = [{ title: "", depth: 0, markdown: "" }];
  let fence = "";
  for (const line of readingMarkdown(raw, root, current).split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
    const heading = !fence && /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) items.push({ title: heading[2]!, depth: heading[1]!.length, markdown: "" });
    items[items.length - 1]!.markdown += line + "\n";
  }
  return items.filter(item => item.markdown.trim());
}

function imageUrl(src: string, root: string, current: string) {
  if (!root || /^(?:[a-z]+:|\/)/i.test(src)) return src;
  try {
    src = decodeURIComponent(src);
  } catch {
    return "";
  }
  const parts = /^attachments\//i.test(src) ? [] : current.split("/").slice(0, -1);
  for (const part of src.split("/")) {
    if (part === "..") {
      if (!parts.length) return "";
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return "file://" + (root + "/" + parts.join("/")).split("/").map(p => encodeURIComponent(p).replace(/\)/g, "%29").replace(/\(/g, "%28")).join("/");
}

export function noteBody(raw: string) {
  return raw.replace(header, (match, _metadata, offset) => offset === 0 ? "" : match);
}

// Keep raw Markdown intact for editing, diff and writeback.
export function readingMarkdown(raw: string, root = "", current = "") {
  return noteBody(raw)
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => "![" + alt + "](" + imageUrl(src, root, current) + ")")
    .replace(
      /\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\n\x60]*\x60|!?\[\[([^\]\n]+)\]\]/g,
      (match, body?: string) => {
        if (!body) return match;
        const [target, alias] = body.split("|");
        const name = target!.split("#")[0]!.trim();
        if (match.startsWith("!") && /\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(name)) {
          const path = name.includes("/") ? name : "Attachments/" + name;
          return "![" + name + "](" + imageUrl(path, root, current) + ")";
        }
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

export interface NoteContext {
  path: string;
  outline: { title: string; depth: number; jump: () => void }[];
  backlinks: KnowledgeNode[];
  related: KnowledgeNode[];
  open: (path: string) => void;
}

export function relations(doc: KnowledgeDocument, tree: KnowledgeNode[], candidates: KnowledgeDocument[]) {
  const notes: KnowledgeNode[] = [];
  function visit(nodes: readonly KnowledgeNode[]) {
    for (const n of nodes) {
      if (n.kind === "note") notes.push(n);
      else visit(n.children ?? []);
    }
  }
  visit(tree);
  const links = (d: KnowledgeDocument) => new Set(
    Array.from(readingMarkdown(d.content).matchAll(/\]\((#wiki-[^)]+)\)/g), m => linkedNote(m[1]!, tree, d.path)),
  );
  const incoming = new Set(candidates.filter(d => d.path !== doc.path && visibleDocument(d) && links(d).has(doc.path)).map(d => d.path));
  const outgoing = links(doc);
  return {
    backlinks: notes.filter(n => incoming.has(n.path)),
    related: notes.filter(n => n.path !== doc.path && (outgoing.has(n.path) || n.tags?.some(tag => doc.tags.includes(tag)))).slice(0, 12),
  };
}
