import { popupStart, popupEnd, popupTransition } from "../../motion/popup";
import { popupPaper } from "../../theme/overlay";
import { signal, Text, View } from "nsh";
import { Button, HoverCard, type MarkdownExtension, type TextViewCustomNode } from "nsh/base";
import { resolveReadableArtifactPath } from "../../app/artifact-path-resolver";
import type { DroneClient } from "../../client";
import { isLibraryScriptPath } from "../../app/use-global-asset-index";
import { language } from "../../i18n";
import { palette, RADIUS, SPACE, TYPOGRAPHY, type SemanticChipTone } from "../../theme";
import {
  type BareFilenameResolver,
  CHAT_PATH_EXT_PATTERN,
  isBareFilename,
  isSafeChatPathCandidate,
  parseChatPathCandidate,
  stripLineAnchorFromPath,
} from "./chat-path-links";

export type InlineEntityKind = "note" | "paper" | "script" | "file";

export interface InlineEntityRef {
  readonly id: string;
  readonly kind: InlineEntityKind;
  readonly label: string;
  readonly target: string;
  readonly raw: string;
}

interface HoverDetail {
  readonly title: string;
  readonly subtitle?: string;
  readonly summary?: string;
  readonly stat?: string;
  readonly path?: string;
}

const PATH_SEG_CHARS = "[^\\s\"'<>()\\[\\]{}*?`:,;\\\\/，。、；：（）【】《》“”‘’]";
const PATH_LINE_SUFFIX = "(?::\\d+(?::\\d+)?|#L\\d+(?:C\\d+)?(?:-L?\\d+(?:C\\d+)?)?)?";
const UNQUOTED_WORKSPACE_PATH = `(?:\\/|~\\/|\\.\\/|[A-Za-z]:[\\\\/])?(?:${PATH_SEG_CHARS}+\\/)*${PATH_SEG_CHARS}+\\.(?:${CHAT_PATH_EXT_PATTERN})${PATH_LINE_SUFFIX}`;

/** Rust-regex compatible `TextView` inline extensions for `[[Note]]`, `[Author, Year]`, and workspace paths. */
export const INLINE_ENTITY_EXTENSIONS: MarkdownExtension[] = [
  { name: "wiki_note", pattern: "\\[\\[([^\\]\\n]{1,80})\\]\\]" },
  {
    name: "paper_cite",
    pattern: "\\[([A-Z][A-Za-z\\-']+(?:\\s+et\\s+al\\.)?(?:\\s*&\\s*[A-Z][A-Za-z\\-']+)?,\\s*(?:19|20)\\d{2}[a-z]?)\\]",
  },
  {
    name: "workspace_path",
    pattern: `(${UNQUOTED_WORKSPACE_PATH})`,
  },
];

const WIKI_RE = /\[\[([^\]\n]{1,80})\]\]/g;
const CITE_RE = /\[([A-Z][A-Za-z\-']+(?:\s+et\s+al\.)?(?:\s*&\s*[A-Z][A-Za-z\-']+)?,\s*(?:19|20)\d{2}[a-z]?)\](?!\()/g;
const BACKTICK_PATH_RE = /`([^\n\r`]{1,512})`/g;
const PATH_RE = new RegExp(
  `(?<!${PATH_SEG_CHARS}|[:/\\\\])(${UNQUOTED_WORKSPACE_PATH})(?![A-Za-z0-9_.\\-])`,
  "g",
);

function stripFencedCode(md: string): string {
  return md.replace(/```[\s\S]*?```/g, " ");
}

function classifyPathKind(path: string): InlineEntityKind {
  if (isLibraryScriptPath(path) || /\.(?:R|r|py|sh|nf)$/.test(path)) return "script";
  return "file";
}

function parseWikiTarget(rawInner: string): { target: string; label: string } {
  const [targetPart, aliasPart] = rawInner.split("|");
  const target = (targetPart ?? rawInner).trim();
  const label = (aliasPart ?? target.split("/").pop() ?? target).trim();
  return { target, label };
}

/** Deterministic extraction of `[[Note]]`, `[Author, Year]`, and workspace paths from assistant markdown. */
export function extractInlineEntities(markdown: string): InlineEntityRef[] {
  if (!markdown) return [];
  const cleaned = stripFencedCode(markdown);
  const seen = new Set<string>();
  const out: InlineEntityRef[] = [];

  const push = (entity: InlineEntityRef) => {
    const key = `${entity.kind}:${entity.target.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(entity);
  };

  for (const m of cleaned.matchAll(WIKI_RE)) {
    const inner = m[1]?.trim();
    if (!inner) continue;
    const { target, label } = parseWikiTarget(inner);
    const kind: InlineEntityKind = isLibraryScriptPath(target) ? "script" : "note";
    push({ id: `${kind}:${target}`, kind, label, target, raw: m[0] });
  }

  for (const m of cleaned.matchAll(CITE_RE)) {
    const cite = m[1]?.trim();
    if (!cite) continue;
    push({ id: `paper:${cite}`, kind: "paper", label: cite, target: cite, raw: m[0] });
  }

  const withoutWiki = cleaned.replace(WIKI_RE, " ");
  const withoutBacktickPaths = withoutWiki.replace(BACKTICK_PATH_RE, (_full, inner: string) => {
    const parsed = parseChatPathCandidate(inner, { allowSpaces: true });
    if (parsed) {
      const kind = classifyPathKind(parsed.path);
      const label = parsed.path.split(/[\\/]/).pop() || parsed.path;
      push({ id: `${kind}:${parsed.path}`, kind, label, target: parsed.path, raw: inner.trim() });
    }
    return " ";
  });

  for (const m of withoutBacktickPaths.matchAll(PATH_RE)) {
    const parsed = parseChatPathCandidate(m[1] ?? "", { allowSpaces: false });
    if (!parsed) continue;
    const kind = classifyPathKind(parsed.path);
    const label = parsed.path.split(/[\\/]/).pop() || parsed.path;
    push({ id: `${kind}:${parsed.path}`, kind, label, target: parsed.path, raw: m[1]!.trim() });
  }

  return out;
}

export function inlineEntityFromCustomNode(node: TextViewCustomNode): InlineEntityRef | null {
  const g1 = node.attributes?.["1"]?.trim() || node.text?.trim() || "";
  if (!g1) return null;
  if (node.name === "wiki_note") {
    const { target, label } = parseWikiTarget(g1);
    const kind: InlineEntityKind = isLibraryScriptPath(target) ? "script" : "note";
    return { id: `${kind}:${target}`, kind, label, target, raw: node.text ?? `[[${g1}]]` };
  }
  if (node.name === "paper_cite") {
    return { id: `paper:${g1}`, kind: "paper", label: g1, target: g1, raw: node.text ?? `[${g1}]` };
  }
  if (node.name === "workspace_path") {
    const parsed = parseChatPathCandidate(g1, { allowSpaces: false });
    if (!parsed) return null;
    const kind = classifyPathKind(parsed.path);
    return {
      id: `${kind}:${parsed.path}`,
      kind,
      label: parsed.path.split(/[\\/]/).pop() || parsed.path,
      target: parsed.path,
      raw: g1,
    };
  }
  return null;
}

function entityChipTone(kind: InlineEntityKind): SemanticChipTone {
  const p = palette();
  if (kind === "note") return p.chips.note;
  if (kind === "paper") return p.chips.paper;
  if (kind === "script") return p.chips.script;
  return { bg: p.surfaceSubtle, fg: p.inkMuted };
}

function entityKindMeta(kind: InlineEntityKind, zh: boolean): { glyph: string; label: string } {
  switch (kind) {
    case "note": return { glyph: "◈", label: zh ? "知识笔记" : "Knowledge Note" };
    case "paper": return { glyph: "▤", label: zh ? "文献引用" : "Paper Citation" };
    case "script": return { glyph: "⌘", label: zh ? "生信脚本" : "Script" };
    default: return { glyph: "▫", label: zh ? "工作区文件" : "Workspace File" };
  }
}

async function resolveHoverDetail(entity: InlineEntityRef, client?: DroneClient, cwd?: string): Promise<HoverDetail> {
  const zh = language() === "zh";
  if (entity.kind === "note" && client?.knowledge) {
    try {
      const doc = (await client.knowledge.search(entity.target))[0];
      if (doc) {
        let backlinksCount: number | undefined;
        try { backlinksCount = client.knowledge.relations ? (await client.knowledge.relations(doc.path)).backlinks.length : undefined; } catch {}
        const summary = doc.content.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#"));
        return {
          title: doc.title || entity.label,
          subtitle: doc.path,
          summary: summary?.slice(0, 140),
          stat: backlinksCount !== undefined ? (zh ? `${backlinksCount} 条反向链接` : `${backlinksCount} backlinks`) : undefined,
          path: doc.path,
        };
      }
    } catch {}
  }
  if (entity.kind === "paper" && client?.literature) {
    try {
      const authorQuery = entity.target.replace(/\s+et\s+al\.?/i, "").split(",")[0]?.trim() || entity.target;
      const paper = (await client.literature.search(authorQuery))[0];
      if (paper) {
        let annoCount: number | undefined;
        try { annoCount = client.literature.listAnnotations ? (await client.literature.listAnnotations(paper.id)).length : undefined; } catch {}
        return {
          title: paper.title,
          subtitle: [paper.authors, paper.year ? String(paper.year) : "", paper.journal].filter(Boolean).join(" · "),
          summary: (paper.abstractZh || paper.abstractEn || "").slice(0, 150) || undefined,
          stat: annoCount !== undefined ? (zh ? `${annoCount} 条批注` : `${annoCount} annotations`) : paper.doi || undefined,
          path: paper.managedPath || paper.sourcePath || paper.previewPath,
        };
      }
    } catch {}
  }
  const resolvedPath = resolveImmediateEntityPath(entity, cwd);
  return { title: entity.label, subtitle: resolvedPath, summary: zh ? "点击在右侧分栏展开预览对照" : "Click to preview in right rail", path: resolvedPath };
}

/** Synchronously resolves a clickable path for an entity even before hover detail finishes loading. */
export function resolveImmediateEntityPath(entity: InlineEntityRef, cwd?: string): string {
  if (entity.kind === "file" || entity.kind === "script") {
    const { path } = stripLineAnchorFromPath(entity.target);
    const resolved = resolveReadableArtifactPath(path, { sessionCwd: cwd });
    return resolved.ok && resolved.path ? resolved.path : path;
  }
  return entity.target;
}

export interface InlineEntityChipProps {
  readonly entity: InlineEntityRef;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly onOpenEntity?: (entity: InlineEntityRef, resolvedPath?: string) => void;
}

export function InlineEntityChip(props: InlineEntityChipProps) {
  const detail = signal<HoverDetail | null>(null);
  const loading = signal(false);
  let loaded = false;

  const ensureDetail = () => {
    if (loaded) return;
    loaded = true;
    loading.set(true);
    void resolveHoverDetail(props.entity, props.client, props.cwd)
      .then((res) => { detail.set(res); loading.set(false); })
      .catch(() => { loading.set(false); });
  };

  const zh = () => language() === "zh";
  const tone = () => entityChipTone(props.entity.kind);
  const meta = () => entityKindMeta(props.entity.kind, zh());

  const handleOpenPress = () => {
    const targetPath = detail()?.path || resolveImmediateEntityPath(props.entity, props.cwd);
    props.onOpenEntity?.(props.entity, targetPath);
  };

  return (
    <HoverCard
      openDelay={220}
      closeDelay={180}
      placement="top"
      align="start"
      offset={6}
      onOpen={ensureDetail}
      popupStartingStyle={popupStart(4)}
      popupEndingStyle={popupEnd()}
      popupStyle={{
        ...popupPaper(), ...popupTransition(),
        width: 280,
        maxWidth: 320,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        padding: SPACE.mdOptical,
        gap: SPACE.smOptical,
      }}
      trigger={
        <Button
          testID={`inline-entity-chip-${props.entity.id}`}
          onPress={handleOpenPress}
          style={{
            paddingHorizontal: SPACE.smOptical,
            paddingVertical: SPACE.xxs,
            borderRadius: RADIUS.tag,
            backgroundColor: tone().bg,
            borderWidth: 1,
            borderColor: palette().border,
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.xs,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: tone().fg }}>{meta().glyph}</Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: tone().fg }}>{props.entity.label}</Text>
        </Button>
      }
    >
      <View testID={`inline-entity-hover-${props.entity.id}`} style={{ gap: SPACE.xs }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: tone().fg }}>{`${meta().glyph} ${meta().label}`}</Text>
          <If when={Boolean(detail()?.stat)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{detail()?.stat ?? ""}</Text>
          </If>
        </View>
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
          {detail()?.title ?? props.entity.label}
        </Text>
        <If when={Boolean(detail()?.subtitle)}>
          <Text style={{ fontSize: 11, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {detail()?.subtitle ?? ""}
          </Text>
        </If>
        <If when={loading() && !detail()}>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{zh() ? "正在加载摘要…" : "Loading preview…"}</Text>
        </If>
        <If when={Boolean(detail()?.summary)}>
          <Text style={{ fontSize: 12, lineHeight: 17, color: palette().inkMuted, numberOfLines: 3, textOverflow: "ellipsis" }}>
            {detail()?.summary ?? ""}
          </Text>
        </If>
        <Button
          testID={`inline-entity-open-${props.entity.id}`}
          onPress={handleOpenPress}
          style={{
            marginTop: SPACE.xxs,
            alignSelf: "flex-start",
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.xs,
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
            borderWidth: 1,
            borderColor: palette().border,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: "500", color: palette().primary }}>
            {zh() ? "在右栏打开对照 ›" : "Open in right rail ›"}
          </Text>
        </Button>
      </View>
    </HoverCard>
  );
}

export function renderInlineEntityCustomNode(
  node: TextViewCustomNode,
  options: {
    readonly client?: DroneClient;
    readonly cwd?: string;
    readonly bareFilenameResolver?: BareFilenameResolver;
    readonly onOpenEntity?: (entity: InlineEntityRef, resolvedPath?: string) => void;
  },
) {
  let entity = inlineEntityFromCustomNode(node);
  if (!entity) return <Text style={{ color: palette().ink }}>{node.text ?? ""}</Text>;
  if ((entity.kind === "file" || entity.kind === "script") && options.bareFilenameResolver && isBareFilename(entity.target)) {
    const resolved = options.bareFilenameResolver.resolve(entity.target);
    if (!resolved || !isSafeChatPathCandidate(resolved, true)) return <Text style={{ color: palette().ink }}>{node.text ?? ""}</Text>;
    entity = { ...entity, id: `${entity.kind}:${resolved}`, target: resolved };
  }
  return <InlineEntityChip entity={entity} client={options.client} cwd={options.cwd} onOpenEntity={options.onOpenEntity} />;
}
