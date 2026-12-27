import { SystemOs } from "drone-host-nshm";
import { kt } from "./strings";
import type { KnowledgeDocument, KnowledgeNode } from "../../client";

const header = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m;
const reserved = /^(?:system|setup|automation|checklist|templates?|indexes|index|navigation|dashboard|attachments?|generated|auto-generated|系统|模板|索引|导航)(?:\/|$)/i;
const BARE_HIDDEN_TAGS = new Set(["system", "template", "index"]);
const HIDDEN_FOLDERS = new Set([
  "indexes", "templates", "template", "templater", "attachments", "attachment",
  "_templates", "_index", "_system", "_meta", "system", "meta", "assets", "images",
  "00-system", "00-templates", "99-templates",
  "模板", "笔记模板", "附件", "索引", "系统",
]);

function isHiddenFolder(name: string): boolean {
  return name.startsWith(".") || HIDDEN_FOLDERS.has(name.toLowerCase());
}

// Only inspect top-level metadata, never prose, examples or a later thematic break.
function metadata(content: string) {
  const match = header.exec(content);
  return match?.index === 0 ? match[1] ?? "" : "";
}

// Align bare system/template/index tags and drone/* namespace with backend knowledge-helpers.ts.
function systemTag(token: string) {
  const tag = token.replace(/^#+/, "").trim();
  if (!tag) return false;
  if (BARE_HIDDEN_TAGS.has(tag.toLowerCase())) return true;
  return /^drone\//i.test(tag) && reserved.test(tag.slice(6));
}

function internalFields(yaml: string) {
  let list = false;
  let tags = false;
  for (const line of yaml.split(/\r?\n/)) {
    const field = /^(class|type|status|tags):\s*(.*)$/i.exec(line);
    if (field) {
      list = true;
      tags = field[1]?.toLowerCase() === "tags";
    }
    else if (!line.trim() || /^\s*#/.test(line)) continue;
    else if (!/^\s*-\s+/.test(line)) list = false;
    if (!list) continue;
    const value = field ? field[2]! : line.replace(/^\s*-\s+/, "");
    if (value.replace(/\s+#\s.*$/, "").split(/[,\[\]]/).some(token => {
      const key = token.trim().replaceAll(/^["']?#?|["']$/g, "");
      return tags ? systemTag(key) : reserved.test(key);
    })) return true;
  }
  return false;
}

export function visibleNote(path: string, title: string, tags: readonly string[] = [], content = "") {
  const yaml = metadata(content);
  if (internalFields(yaml) || tags.some(systemTag)) return false;
  const parts = path.replaceAll("\\", "/").split("/");
  const base = parts.pop()!.replace(/\.md$/i, "");
  if (parts.some(isHiddenFolder)) return false;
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
      if (isHiddenFolder(node.title)) continue;
      const children = visibleTree(node.children ?? [], docs);
      if (children.length) result.push({ ...node, children });
    } else {
      const doc = docs.get(node.path);
      if (visibleNote(node.path, node.title, node.tags, doc?.content) && (!doc || visibleDocument(doc))) result.push(node);
    }
  }
  return result;
}

export function stripDuplicateH1(markdown: string, title?: string): string {
  const normalizedTitle = (title ?? "").trim().toLowerCase();
  if (!normalizedTitle) return markdown;
  const lines = markdown.split(/\r?\n/);
  let firstNonEmpty = 0;
  while (firstNonEmpty < lines.length && !lines[firstNonEmpty]!.trim()) {
    firstNonEmpty += 1;
  }
  if (firstNonEmpty >= lines.length) return markdown;
  const match = /^ {0,3}#\s+(.+?)\s*#*\s*$/.exec(lines[firstNonEmpty]!);
  if (!match) return markdown;
  if (match[1]!.trim().toLowerCase() !== normalizedTitle) return markdown;
  lines.splice(firstNonEmpty, 1);
  while (firstNonEmpty < lines.length && !lines[firstNonEmpty]!.trim()) {
    lines.splice(firstNonEmpty, 1);
  }
  return lines.join("\n");
}

export function extractSearchSnippet(content: string, query: string): string {
  const body = noteBody(content);
  const q = query.trim().toLowerCase();
  const lines = body
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .filter(Boolean);
  if (!lines.length) return "";
  const hit = q ? lines.find((line) => line.toLowerCase().includes(q)) : lines[0];
  const chosen = (hit ?? lines[0] ?? "").replaceAll(/\s+/g, " ").trim();
  return chosen.length > 72 ? `${chosen.slice(0, 72)}…` : chosen;
}

export function sections(raw: string, root = "", current = "", stripTitle?: string) {
  const items = [{ title: "", depth: 0, markdown: "" }];
  let fence = "";
  const rendered = stripTitle
    ? stripDuplicateH1(readingMarkdown(raw, root, current), stripTitle)
    : readingMarkdown(raw, root, current);
  for (const line of rendered.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker && !fence) fence = marker;
    else if (marker?.startsWith(fence) && line.trim() === marker) fence = "";
    const heading = !fence && /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) items.push({ title: heading[2]!, depth: heading[1]!.length, markdown: "" });
    items.at(-1)!.markdown += line + "\n";
  }
  return items.filter(item => item.markdown.trim());
}

function remoteUrl(src: string) {
  const url = src.startsWith("//") ? "https:" + src : src;
  return /^https?:\/\/[^\s\\/?#@]+(?:[/?#][^\s\\]*)?$/i.test(url) ? url : undefined;
}

export function remoteImageLink(link: string) {
  if (!link.startsWith("#image-")) return;
  try { return remoteUrl(decodeURIComponent(link.slice(7))); } catch { return; }
}

function imageMarkdown(alt: string, raw: string, root: string, current: string) {
  const src = raw.trim().replace(/^<([^>]+)>$/, "$1");
  const remote = remoteUrl(src);
  const label = alt.replaceAll(/[!\[\]\\<>]/g, "");
  if (remote) {
    const encoded = encodeURIComponent(remote).replaceAll("(", "%28").replaceAll(")", "%29");
    return "[" + kt("kb.loadImage") + (label ? " · " + label : "") + "](#image-" + encoded + ")";
  }
  const blocked = kt("kb.blockedImage");
  if (!root) return blocked;
  let path: string;
  try { path = decodeURIComponent(src); } catch { return blocked; }
  if (/^\/|[:\\\x00-\x1f]/.test(path) || !/\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(path)) return blocked;
  const parts: string[] = [];
  const base = /^attachments\//i.test(path) ? [] : current.split("/").slice(0, -1);
  for (const part of [...base, ...path.split("/")]) {
    if (part === "..") {
      if (!parts.length) return blocked;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  const file = SystemOs.vaultImage(root, parts.join("/"));
  if (!file) return blocked;
  const url = file.split("/").map(p => encodeURIComponent(p).replaceAll(")", "%29").replaceAll("(", "%28")).join("/");
  return "![" + label + "](file://" + url + ")";
}

export function noteBody(raw: string) {
  return raw.replace(header, (match, _metadata, offset) => offset === 0 ? "" : match);
}

// Keep raw Markdown intact for editing, diff and writeback.
export function readingMarkdown(raw: string, root = "", current = "") {
  // Consume each image opener once. Unsupported reference/HTML forms must not
  // fall through to TextView's own image resolution or prefetch.
  return noteBody(raw).replaceAll(
      /!\[([^\[\]\n]*)\]\(([^)\n]*)\)|!?\[\[([^\]\n]+)\]\]|!\[|<img\b|\x60\x60\x60[\s\S]*?\x60\x60\x60|\x60[^\n\x60]*\x60/gi,
      (match, alt?: string, src?: string, body?: string) => {
        if (src !== undefined) return imageMarkdown(alt ?? "", src, root, current);
        if (!body) {
          if (match.startsWith("\x60")) return match;
          return match === "![" ? "！[" : "&lt;img";
        }
        const [target, alias] = body.split("|");
        const name = target!.split("#")[0]!.trim();
        if (match.startsWith("!") && /\.(?:png|jpe?g|gif|webp|svg|avif)$/i.test(name)) {
          const path = name.includes("/") ? name : "Attachments/" + name;
          return imageMarkdown(alias || name.split("/").pop() || "", path, root, current);
        }
        if (!name) return match;
        const label = alias?.trim() || name.split("/").pop() || name;
        return (
          "[" +
          label.replaceAll(/[[\]\\]/g, "\\$&") +
          "](#wiki-" +
          encodeURIComponent(name).replaceAll(")", "%29").replaceAll("(", "%28") +
          ")"
        );
      },
    );
}

/** Flattens every note node in a knowledge tree into a single ordered array (iterative & cycle-safe). */
export function flattenNotes(nodes: readonly KnowledgeNode[]): KnowledgeNode[] {
  const out: KnowledgeNode[] = [];
  const visited = new WeakSet<KnowledgeNode>();
  const stack: KnowledgeNode[] = [];
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (node) stack.push(node);
  }
  while (stack.length > 0) {
    const node = stack.pop()!;
    if (visited.has(node)) continue;
    visited.add(node);
    if (node.kind === "note") out.push(node);
    const children = node.children;
    if (children?.length) {
      for (let i = children.length - 1; i >= 0; i -= 1) {
        const child = children[i];
        if (child) stack.push(child);
      }
    }
  }
  return out;
}

/** Flattens a knowledge tree into `{ node, folderLabel }` entries joined with `" / "` (iterative & cycle-safe). */
export function flattenNotesWithFolder(
  nodes: readonly KnowledgeNode[],
  folderPrefix = "",
): Array<{ node: KnowledgeNode; folderLabel: string }> {
  const out: Array<{ node: KnowledgeNode; folderLabel: string }> = [];
  const visited = new WeakSet<KnowledgeNode>();
  const stack: Array<{ node: KnowledgeNode; prefix: string }> = [];
  for (let i = nodes.length - 1; i >= 0; i -= 1) {
    const node = nodes[i];
    if (node) stack.push({ node, prefix: folderPrefix });
  }
  while (stack.length > 0) {
    const { node, prefix } = stack.pop()!;
    if (visited.has(node)) continue;
    visited.add(node);
    if (node.kind === "note") {
      out.push({ node, folderLabel: prefix });
    } else if (node.children?.length) {
      const nextPrefix = prefix ? `${prefix} / ${node.title}` : node.title;
      for (let i = node.children.length - 1; i >= 0; i -= 1) {
        const child = node.children[i];
        if (child) stack.push({ node: child, prefix: nextPrefix });
      }
    }
  }
  return out;
}

export function linkedNote(url: string, nodes: readonly KnowledgeNode[], current: string) {
  if (!url.startsWith("#wiki-")) return;
  let target: string;
  try {
    target = decodeURIComponent(url.slice(6)).replace(/\.md$/i, "").toLowerCase();
  } catch {
    return;
  }
  const notes = flattenNotes(nodes);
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

export function relations(doc: KnowledgeDocument, tree: KnowledgeNode[], candidates: KnowledgeDocument[], showHidden = false) {
  const notes = flattenNotes(tree);
  const links = (d: KnowledgeDocument) => new Set(
    Array.from(readingMarkdown(d.content).matchAll(/\]\((#wiki-[^)]+)\)/g), m => linkedNote(m[1]!, tree, d.path)),
  );
  const incoming = new Set(candidates.filter(d => d.path !== doc.path && (showHidden || visibleDocument(d)) && links(d).has(doc.path)).map(d => d.path));
  const outgoing = links(doc);
  return {
    backlinks: notes.filter(n => incoming.has(n.path)),
    related: notes.filter(n => n.path !== doc.path && (outgoing.has(n.path) || n.tags?.some(tag => doc.tags.includes(tag)))).slice(0, 12),
  };
}
