import { filterJobsForProject } from "../../app/job-project-scope";
import { effect, keymap, signal, Text, View } from "nsh";
import { Command, type CommandEntry, type CommandGroup } from "nsh/base";
import type { DroneClient, ProjectSpace, SessionSummary, WorkspaceEntry } from "../../client";
import { language } from "../../i18n";
import { BloubInsectAvatar, EditorialModal, UiIcon } from "../../primitives";
import { EmptyState } from "../../primitives/Frames";
import { droneToast } from "../../primitives/ToastHost";
import { INSECT_COLORS, palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import {
  buildCommandCatalog,
  buildObjectCommandItems,
  consolidateCommandGroups,
  dispatchCommandAction,
  type CommandAssetActions,
  type CommandAssetSources,
  type CommandEntityKind,
  type CommandPaletteActions,
  type CommandSpec,
  type ScreenId,
} from "./command-catalog";
import { cmdT } from "./strings";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  actions: CommandPaletteActions;
  activeScreen?: ScreenId;
  activeBotId?: InsectId;
  client?: DroneClient;
  sessions?: readonly SessionSummary[];
  projects?: readonly ProjectSpace[];
  workspaceFiles?: readonly WorkspaceEntry[];
  activeCwd?: string;
  assetActions?: CommandAssetActions;
  testID?: string;
}

const SCRIPT_EXT_RE = /\.(r|py|sh|nf|wdl|smk|pl|awk|sql|ts|tsx|js|mjs)$/i;

export function flattenKnowledgeTree(
  nodes: readonly { path: string; title?: string; name?: string; kind: string; children?: readonly any[] }[],
  out: { path: string; title: string }[] = [],
): { path: string; title: string }[] {
  for (const node of nodes) {
    if (node.kind === "note" || node.kind === "file") {
      const rawTitle = node.title || node.name || node.path.split("/").pop() || node.path;
      out.push({ path: node.path, title: rawTitle.replace(/\.md$/i, "") });
    } else if (Array.isArray(node.children)) {
      flattenKnowledgeTree(node.children, out);
    }
    if (out.length >= 24) break;
  }
  return out;
}

export function normalizeCommandRemoteScripts(res: unknown): { path: string; name: string }[] {
  const rawList: unknown[] = Array.isArray(res)
    ? res
    : Array.isArray((res as { files?: unknown[] } | null)?.files)
      ? (res as { files: unknown[] }).files
      : Array.isArray((res as { paths?: unknown[] } | null)?.paths)
        ? (res as { paths: unknown[] }).paths
        : [];
  const out: { path: string; name: string }[] = [];
  for (const entry of rawList) {
    const path = typeof entry === "string" ? entry : typeof (entry as { path?: unknown } | null)?.path === "string" ? (entry as { path: string }).path : "";
    if (!path || !SCRIPT_EXT_RE.test(path)) continue;
    const name =
      typeof (entry as { name?: unknown } | null)?.name === "string" && (entry as { name: string }).name
        ? (entry as { name: string }).name
        : path.split("/").pop() || path;
    out.push({ path, name });
  }
  return out;
}

function entityBadgeStyle(kind: CommandEntityKind | undefined): { bg: string; fg: string; labelZh: string; labelEn: string } | null {
  const p = palette();
  if (kind === "note") return { ...p.chips.note, labelZh: "笔记", labelEn: "Note" };
  if (kind === "paper") return { ...p.chips.paper, labelZh: "文献", labelEn: "Paper" };
  if (kind === "script") return { ...p.chips.script, labelZh: "脚本", labelEn: "Script" };
  if (kind === "session") return { bg: p.surfaceSubtle, fg: p.primary, labelZh: "会话", labelEn: "Chat" };
  if (kind === "project") return { bg: p.surfaceSubtle, fg: p.inkMuted, labelZh: "项目", labelEn: "Project" };
  if (kind === "job") return { bg: p.warnSurface, fg: p.warn, labelZh: "作业", labelEn: "Job" };
  return null;
}

/**
 * Object-level Cmd+K Global Neural Hub built on `EditorialModal` + `nsh/base` `<Command>`.
 * Aggregates Commands + Active Sessions + Projects + Knowledge Notes + Literature Papers + Bio Scripts + Compute Jobs.
 * Supports `Enter` (open), `Shift+Enter` (insert `@` citation + toast), and `Opt+Enter` (open in right split).
 */
export function CommandPalette(props: CommandPaletteProps) {
  const query = signal("");
  const highlightedId = signal<string | null>(null);
  const remoteNotes = signal<{ path: string; title: string; summary?: string }[]>([]);
  const remotePapers = signal<{ id: string; title: string; authors?: string[]; year?: number; pdfPath?: string }[]>([]);
  const remoteScripts = signal<{ path: string; name: string }[]>([]);
  const remoteJobs = signal<{ id: string; name: string; status: string; hostLabel?: string }[]>([]);
  const isZh = () => language() === "zh";
  let fetchSeq = 0;

  effect(() => {
    const seq = ++fetchSeq;
    if (!props.open) {
      query.set("");
      highlightedId.set(null);
      remoteJobs.set([]);
      remoteScripts.set([]);
      return;
    }
    const client = props.client;
    if (!client) return;
    remoteJobs.set([]);
    remoteScripts.set([]);

    void client.knowledge?.tree?.().then((res) => {
      if (seq !== fetchSeq) return;
      const tree = Array.isArray(res) ? res : (res as { tree?: any[] })?.tree ?? [];
      remoteNotes.set(flattenKnowledgeTree(tree));
    }).catch(() => {});

    void client.literature?.list?.().then((res) => {
      if (seq !== fetchSeq) return;
      const items = (res as { items?: any[] })?.items ?? (Array.isArray(res) ? res : []);
      remotePapers.set(items.map((p: any) => ({
        id: String(p.id ?? p.key ?? p.title ?? ""),
        title: String(p.title ?? "Untitled"),
        authors: Array.isArray(p.authors)
          ? p.authors
          : typeof p.authors === "string" && p.authors.trim()
            ? [p.authors.trim()]
            : undefined,
        year: typeof p.year === "number" ? p.year : undefined,
        pdfPath:
          (typeof p.managedPath === "string" && p.managedPath) ||
          (typeof p.sourcePath === "string" && p.sourcePath) ||
          (typeof p.previewPath === "string" && p.previewPath) ||
          (typeof p.pdfPath === "string" && p.pdfPath) ||
          undefined,
      })));
    }).catch(() => {});

    const activeCwd = props.activeCwd?.trim() || "";
    if (activeCwd) {
      void client.ops?.listJobs?.({ projectDir: activeCwd }).then((res) => {
        if (seq !== fetchSeq) return;
        const rawJobs = (res as { jobs?: any[] })?.jobs ?? (Array.isArray(res) ? res : []);
        const jobs = filterJobsForProject(rawJobs, activeCwd, props.sessions ?? [], props.projects ?? []);
        remoteJobs.set(jobs.map((j: any) => ({
          id: String(j.id ?? ""),
          name: String(j.name ?? j.command ?? j.id ?? "Job"),
          status: String(j.state ?? j.status ?? "unknown"),
          hostLabel:
            typeof j.hostLabel === "string"
              ? j.hostLabel
              : typeof j.hostId === "string"
                ? j.hostId
                : undefined,
        })));
      }).catch(() => {});
    }

    const searchFiles = client.workspace?.searchFiles;
    if (typeof searchFiles === "function" && props.activeCwd) {
      void searchFiles(props.activeCwd, "", 30).then((res) => {
        if (seq !== fetchSeq) return;
        remoteScripts.set(normalizeCommandRemoteScripts(res));
      }).catch(() => {});
    }

    return () => {
      fetchSeq += 1;
    };
  });

  const localScripts = (): { path: string; name: string }[] => {
    const merged = remoteScripts();
    if (merged.length > 0) return merged;
    return (props.workspaceFiles ?? [])
      .filter((f) => f.kind === "file" && SCRIPT_EXT_RE.test(f.name))
      .map((f) => ({ path: f.path, name: f.name }));
  };

  const catalog = (): CommandSpec[] => {
    const base = buildCommandCatalog(props.actions, {
      activeScreen: props.activeScreen,
      activeBotId: props.activeBotId,
    });
    const sources: CommandAssetSources = {
      sessions: props.sessions,
      projects: props.projects,
      notes: remoteNotes(),
      papers: remotePapers(),
      scripts: localScripts(),
      jobs: remoteJobs(),
    };
    const objects = buildObjectCommandItems(sources, props.assetActions ?? {}, isZh());
    return consolidateCommandGroups([...base, ...objects]);
  };

  const lookupById = (id: string | null): CommandSpec | undefined =>
    id ? catalog().find((item) => item.id === id) : undefined;

  const closePalette = () => {
    query.set("");
    highlightedId.set(null);
    props.onClose();
  };

  const handleSelect = (event: { id: string }) => {
    const target = lookupById(event.id);
    closePalette();
    dispatchCommandAction(target, "open");
  };

  effect(() => {
    if (!props.open) return;
    return keymap.bind(
      {
        "shift+enter": () => {
          const target = lookupById(highlightedId());
          if (!target?.onCite) return;
          closePalette();
          dispatchCommandAction(target, "cite");
          droneToast.push({
            title: isZh() ? `已引用 @${target.label}` : `Cited @${target.label}`,
            description: isZh() ? "已插入当前科研对话上下文。" : "Inserted into current conversation.",
            tone: "success",
          });
        },
        "alt+enter": () => {
          const target = lookupById(highlightedId());
          if (!target?.onOpenRightSplit) return;
          closePalette();
          dispatchCommandAction(target, "split");
          droneToast.push({
            title: isZh() ? `已在右侧分屏打开「${target.label}」` : `Opened "${target.label}" in right split`,
            tone: "info",
            kind: "confirm",
          });
        },
      },
      { when: "always", overFocused: true },
    );
  });

  const renderGroup = (group: CommandGroup) => (
    <View style={{ paddingHorizontal: SPACE.mdOptical, paddingTop: SPACE.sm, paddingBottom: SPACE.xs }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkSubtle }}>
        {group.heading}
      </Text>
    </View>
  );

  const renderItem = (entry: CommandEntry) => {
    const spec = lookupById(entry.id);
    const insectColor = spec?.insectId ? INSECT_COLORS[spec.insectId] : null;
    const badge = entityBadgeStyle(spec?.entityKind);

    return (
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.mdOptical, width: "100%" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
          <If when={insectColor !== null}>
            <BloubInsectAvatar id={spec?.insectId ?? "bee"} size={20} liveEyes={false} />
          </If>
          <If when={badge !== null}>
            <View style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: badge?.bg ?? palette().surfaceSubtle, flexShrink: 0 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: badge?.fg ?? palette().inkMuted }}>
                {badge ? (isZh() ? badge.labelZh : badge.labelEn) : ""}
              </Text>
            </View>
          </If>
          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: entry.checked ? "600" : "400", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {entry.label}
            </Text>
            <If when={Boolean(spec?.subtitle)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {spec?.subtitle ?? ""}
              </Text>
            </If>
          </View>
          <If when={entry.checked}>
            <UiIcon name="check" size={12} color={palette().ok} strokeWidth={2} />
          </If>
        </View>
        <If when={Boolean(entry.shortcutLabel)}>
          <View style={{ borderRadius: RADIUS.tag, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {entry.shortcutLabel ?? ""}
            </Text>
          </View>
        </If>
      </View>
    );
  };

  return (
    <EditorialModal
      open={props.open}
      title={cmdT("modalTitle")}
      badgeText="⌘K"
      size="md"
      animation="none"
      testID={props.testID ?? "command-palette-modal"}
      onClose={closePalette}
    >
      <If when={props.open}>
      <Command
        testID="command-palette-root"
        items={catalog()}
        query={query()}
        searchable={true}
        filterable={true}
        autoFocus={true}
        separator={true}
        placeholder={isZh() ? "搜索指令、会话、项目、笔记、论文、脚本或算力作业…" : "Search commands, sessions, projects, notes, papers, scripts, jobs…"}
        accessibilityLabel={cmdT("listAria")}
        searchAccessibilityLabel={cmdT("searchAria")}
        onQueryChange={(e) => query.set(e.query)}
        onHighlightChange={(e) => highlightedId.set(e.highlighted)}
        onSelect={handleSelect}
        onCancel={closePalette}
        renderGroup={renderGroup}
        renderItem={renderItem}
        searchBarStyle={{
          backgroundColor: palette().surfaceSubtle,
          borderColor: palette().border,
          flexDirection: "row",
          alignItems: "center",
          borderRadius: RADIUS.control,
          borderWidth: 1,
          paddingHorizontal: 10,
          minHeight: 36,
          gap: 8,
        }}
        searchPrefix={<Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>⌘</Text>}
        searchStyle={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, placeholderColor: palette().inkSubtle, paddingVertical: SPACE.smOptical }}
        listStyle={{ maxHeight: 360, marginTop: SPACE.sm }}
        itemStyle={{ paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, color: palette().ink, fontSize: TYPOGRAPHY.fontSize.sm }}
        separatorStyle={{ height: 1, backgroundColor: palette().border, marginVertical: SPACE.xs }}
        empty={<EmptyState density="compact" testID="command-palette-empty" title={cmdT("emptyTitle")} hint={cmdT("emptyHint")} />}
        footer={
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
              {isZh() ? "↵ 跳转 · ⇧↵ 插入 @ 引用 · ⌥↵ 右栏分屏 · Esc 关闭" : "↵ Open · ⇧↵ Cite @ · ⌥↵ Right Split · Esc Close"}
            </Text>
          </View>
        }
      />
      </If>
    </EditorialModal>
  );
}
