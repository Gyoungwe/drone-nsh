import { effect, signal, Text, View } from "nsh";
import { isConflictError, type MemoryActivityEntry, type MemoryArchiveEntry } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatLocalShortDateTime, resolveMemoryUndoConflictMessage, stripRawConflictCode } from "./knowledge-undo-helpers";

export type { MemoryActivityEntry, MemoryArchiveEntry };

export interface MemoryUndoResult {
  readonly undone?: boolean;
  readonly conflict?: boolean;
  readonly message?: string;
}

export interface MemoryActivityTimelineProps {
  readonly activities: readonly MemoryActivityEntry[];
  readonly archive: readonly MemoryArchiveEntry[];
  readonly busyId?: string | null;
  readonly onUndoActivity: (activityId: string) => MemoryUndoResult | void | Promise<MemoryUndoResult | void>;
  readonly onUndoGroup: (undoGroupId: string) => MemoryUndoResult | void | Promise<MemoryUndoResult | void>;
  readonly onRestoreArchive: (archiveId: string, projectCwd?: string) => void | Promise<void>;
  readonly testID?: string;
}

export interface ActivityTimelineNode {
  readonly kind: "group" | "single";
  readonly key: string;
  readonly targetId: string;
  readonly origin: MemoryActivityEntry["origin"];
  readonly createdAt: string;
  readonly entries: readonly MemoryActivityEntry[];
  readonly summary: string;
  readonly undone: boolean;
  readonly reversible: boolean;
}

export function formatBatchSummary(entries: readonly MemoryActivityEntry[], zh: boolean): string {
  const merged = entries.filter((e) => e.action === "consolidate" || e.action === "supersede").length;
  const archived = entries.filter((e) => e.action === "archive").length;
  const added = entries.filter((e) => e.action === "add" || e.action === "promote_core").length;
  const parts: string[] = [];
  if (merged > 0) parts.push(zh ? `合并 ${merged} 条` : `merged ${merged}`);
  if (archived > 0) parts.push(zh ? `归档 ${archived} 条` : `archived ${archived}`);
  if (added > 0) parts.push(zh ? `新增 ${added} 条` : `added ${added}`);
  if (parts.length === 0) parts.push(zh ? `整理 ${entries.length} 条` : `updated ${entries.length}`);
  const label = entries[0]?.origin === "sleep_tidy" ? (zh ? "睡眠保洁" : "Sleep tidy") : (zh ? "批量整理" : "Batch update");
  const localDt = entries[0]?.createdAt ? formatLocalShortDateTime(entries[0].createdAt) : "";
  const hhmm = /^\d{4}-\d{2}-\d{2} (\d{2}:\d{2})$/.exec(localDt)?.[1] ?? "";
  return zh ? `${hhmm ? `${hhmm} ` : ""}${label}：${parts.join("、")}` : `${hhmm ? `${hhmm} ` : ""}${label}: ${parts.join(", ")}`;
}

export function groupMemoryActivities(entries: readonly MemoryActivityEntry[], zh = true): ActivityTimelineNode[] {
  const groups = new Map<string, MemoryActivityEntry[]>();
  for (const e of entries) {
    if (!e.undoGroupId) continue;
    const list = groups.get(e.undoGroupId);
    if (list) list.push(e);
    else groups.set(e.undoGroupId, [e]);
  }
  const out: ActivityTimelineNode[] = [];
  const emitted = new Set<string>();
  for (const e of entries) {
    if (e.undoGroupId) {
      if (emitted.has(e.undoGroupId)) continue;
      emitted.add(e.undoGroupId);
      const list = groups.get(e.undoGroupId) ?? [e];
      out.push({
        kind: "group", key: `group:${e.undoGroupId}`, targetId: e.undoGroupId,
        origin: list[0]?.origin ?? e.origin, createdAt: list[0]?.createdAt ?? e.createdAt,
        entries: list, summary: formatBatchSummary(list, zh),
        undone: list.every((item) => Boolean(item.undoneAt)),
        reversible: list.some((item) => item.reversible && !item.undoneAt),
      });
    } else {
      out.push({
        kind: "single", key: e.activityId, targetId: e.activityId,
        origin: e.origin, createdAt: e.createdAt, entries: [e], summary: e.summary,
        undone: Boolean(e.undoneAt), reversible: e.reversible && !e.undoneAt,
      });
    }
  }
  return out;
}

const FRONTMATTER_KEY_RE = /(?:name|description|type|scope|layer|tags|locked|updatedAt|createdAt|id|origin)\s*:/gi;

function extractFrontmatterField(header: string, key: "name" | "description"): string {
  const re = new RegExp(`(?:^|[\\r\\n\\s])${key}\\s*:\\s*([^\\r\\n]+)`, "i");
  const match = header.match(re);
  if (!match?.[1]) return "";
  let value = match[1];
  const nextKey = value.search(/\s+(?:name|description|type|scope|layer|tags|locked|updatedAt|createdAt|id|origin)\s*:/i);
  if (nextKey >= 0) value = value.slice(0, nextKey);
  const sepIdx = value.indexOf("---");
  if (sepIdx >= 0) value = value.slice(0, sepIdx);
  return value.trim().replace(/^["']|["']$/g, "").trim();
}

function looksLikeRawFilename(value: string): boolean {
  const s = value.trim();
  if (!s) return true;
  if (/\.md$/i.test(s)) return true;
  return /^[a-z0-9-]+(?:_[a-z0-9-]+){1,}$/i.test(s);
}

/**
 * Strip YAML frontmatter (multiline `---...---` or single-line concatenated `name:...description:...type:...---`)
 * from an archived memory entry and return a clean human title and <= 90-char plain-text excerpt.
 */
export function parseArchiveEntryDisplay(
  entry: Pick<MemoryArchiveEntry, "title" | "originalFile" | "originalContent">,
): { readonly title: string; readonly excerpt: string } {
  const raw = (entry.originalContent ?? "").trim();
  let header = "";
  let body = raw;

  const fencedMulti = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---(?:\s*\r?\n|\s*)([\s\S]*)$/);
  const fencedInline = !fencedMulti ? raw.match(/^---\s*([\s\S]*?)---\s*([\s\S]*)$/) : null;
  const unfencedToSep = !fencedMulti && !fencedInline
    ? raw.match(/^((?:name|description|type|scope|layer|tags|locked|updatedAt|createdAt|id|origin)\s*:[\s\S]*?)---\s*([\s\S]*)$/i)
    : null;

  if (fencedMulti) {
    header = fencedMulti[1] ?? "";
    body = fencedMulti[2] ?? "";
  } else if (fencedInline) {
    header = fencedInline[1] ?? "";
    body = fencedInline[2] ?? "";
  } else if (unfencedToSep) {
    header = unfencedToSep[1] ?? "";
    body = unfencedToSep[2] ?? "";
  } else if (/^(?:name|description|type)\s*:/i.test(raw)) {
    const lines = raw.split(/\r?\n/);
    const headerLines: string[] = [];
    let idx = 0;
    while (idx < lines.length && /^(?:---\s*$|(?:name|description|type|scope|layer|tags|locked|updatedAt|createdAt|id|origin)\s*:)/i.test(lines[idx]!.trim())) {
      headerLines.push(lines[idx]!);
      idx++;
    }
    header = headerLines.join("\n");
    body = lines.slice(idx).join("\n");
  }

  const fmName = header ? extractFrontmatterField(header, "name") : "";
  const fmDesc = header ? extractFrontmatterField(header, "description") : "";
  const cleanedBody = body
    .replace(/---+/g, " ")
    .replace(FRONTMATTER_KEY_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
  const excerptSource = cleanedBody || fmDesc.replace(/---+/g, " ").replace(/\s+/g, " ").trim();
  const excerpt = excerptSource.length > 90 ? `${excerptSource.slice(0, 90)}…` : excerptSource;

  const rawTitle = (entry.title ?? "").trim();
  const fallbackFile = (entry.originalFile ?? "").replace(/\.md$/i, "").replace(/_/g, " ").trim();
  const title = fmName && looksLikeRawFilename(rawTitle)
    ? fmName
    : (rawTitle && !looksLikeRawFilename(rawTitle) ? rawTitle : (fmName || fallbackFile || entry.originalFile));

  return { title, excerpt };
}

function archiveReasonLabel(reason: string, zh: boolean): string {
  switch (reason) {
    case "superseded": return zh ? "已替代" : "Superseded";
    case "consolidated": return zh ? "已合并" : "Consolidated";
    case "expired": return zh ? "已过期" : "Expired";
    case "user_forgot": return zh ? "已遗忘" : "Forgotten";
    case "user_undo": return zh ? "已撤销" : "Undone";
    default: return zh ? "已归档" : "Archived";
  }
}

/** Section 3 of SharedMemoryPane: Recent auto-captures, sleep-tidy batch undo, and archive restore. */
export function MemoryActivityTimeline(props: MemoryActivityTimelineProps) {
  const isZh = () => language() === "zh";
  const expanded = signal<boolean>(false);
  const archiveOpen = signal<boolean>(false);
  const conflictNotice = signal<string | null>(null);
  const localBusyId = signal<string | null>(null);
  let disposed = false;
  effect(() => () => { disposed = true; });

  const nodes = () => groupMemoryActivities(props.activities, isZh());
  const latestBatch = () => nodes().find((n) => n.kind === "group" && n.reversible);
  const isBusyFor = (id?: string | null) => Boolean(id && (props.busyId === id || localBusyId() === id));

  const runUndo = async (id: string, fn: () => MemoryUndoResult | void | Promise<MemoryUndoResult | void>) => {
    if (isBusyFor(id)) return;
    localBusyId.set(id);
    conflictNotice.set(null);
    try {
      const res = await fn();
      if (disposed) return;
      if (res?.conflict) {
        conflictNotice.set(resolveMemoryUndoConflictMessage(isZh(), res.message));
      } else if (res && res.undone === false) {
        conflictNotice.set(stripRawConflictCode(res.message) || (isZh() ? "撤销操作失败，请重试。" : "Undo failed. Please try again."));
      }
    } catch (err) {
      if (!disposed) {
        conflictNotice.set(
          isConflictError(err)
            ? resolveMemoryUndoConflictMessage(isZh())
            : actionError(err, "撤销操作失败，请重试。", "Undo failed. Please try again."),
        );
      }
    } finally {
      if (!disposed && localBusyId() === id) localBusyId.set(null);
    }
  };

  const handleRestore = async (archiveId: string, projectCwd?: string) => {
    if (isBusyFor(archiveId)) return;
    localBusyId.set(archiveId);
    conflictNotice.set(null);
    try {
      await props.onRestoreArchive(archiveId, projectCwd);
    } catch (err) {
      if (!disposed) conflictNotice.set(actionError(err, "恢复归档记忆失败，请重试。", "Failed to restore archived memory."));
    } finally {
      if (!disposed && localBusyId() === archiveId) localBusyId.set(null);
    }
  };

  const headline = () => {
    const batch = latestBatch();
    if (batch) return batch.summary;
    return props.activities[0]?.summary ?? (isZh() ? "暂无近期自动记住或整理动态" : "No recent auto-capture or tidy activity");
  };

  return (
    <View testID={props.testID ?? "memory-activity-timeline"} style={{ paddingBottom: SPACE.md, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.sm }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, borderRadius: RADIUS.control, backgroundColor: palette().surfaceSubtle }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 180 }}>
          <V2Button testID="memory-activity-toggle-btn" variant="ghost" size="xs" icon={expanded() ? "chevron-down" : "chevron-right"} onPress={() => expanded.set(!expanded())}>
            {isZh() ? "近期动态" : "Recent Activity"}
          </V2Button>
          <Text testID="memory-activity-headline" style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {headline()}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
          <If when={Boolean(latestBatch())}>
            <V2Button testID="memory-activity-undo-latest-batch" variant="secondary" size="xs" icon="undo-2" disabled={isBusyFor(latestBatch()?.targetId)} onPress={() => { const b = latestBatch(); if (b) void runUndo(b.targetId, () => props.onUndoGroup(b.targetId)); }}>
              {isZh() ? "撤销整批" : "Undo Batch"}
            </V2Button>
          </If>
          <V2Button testID="memory-archive-toggle-btn" variant="ghost" size="xs" icon="archive" selected={archiveOpen()} onPress={() => archiveOpen.set(!archiveOpen())}>
            {isZh() ? `归档历史 (${props.archive.length})` : `Archive (${props.archive.length})`}
          </V2Button>
        </View>
      </View>

      <If when={conflictNotice() !== null}>
        <InlineBanner testID="memory-activity-conflict-banner" tone="warn" title={conflictNotice() ?? ""} />
      </If>

      <If when={expanded() && nodes().length > 0}>
        <View testID="memory-activity-list">
          <Each of={nodes()} key={(n) => n.key}>
            {(node) => (
              <View testID={`memory-activity-node-${node().key}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingVertical: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
                  <MetaTag tone={node().kind === "group" ? "accent" : "default"}>
                    {node().kind === "group"
                      ? (isZh() ? "整批整理" : "Batch")
                      : node().origin === "sleep_tidy"
                        ? (isZh() ? "睡眠保洁" : "Sleep")
                        : node().origin === "user_manual"
                          ? (isZh() ? "手动操作" : "Manual")
                          : (isZh() ? "自动记住" : "Auto")}
                  </MetaTag>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{node().summary}</Text>
                </View>
                <If when={node().reversible}>
                  <V2Button testID={node().kind === "group" ? `memory-undo-group-${node().targetId}` : `memory-undo-activity-${node().targetId}`} variant="ghost" size="xs" icon="undo-2" disabled={isBusyFor(node().targetId)} onPress={() => void runUndo(node().targetId, () => (node().kind === "group" ? props.onUndoGroup(node().targetId) : props.onUndoActivity(node().targetId)))}>
                    {node().kind === "group" ? (isZh() ? "撤销整批" : "Undo Batch") : (isZh() ? "撤销" : "Undo")}
                  </V2Button>
                </If>
                <If when={node().undone}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{isZh() ? "已撤销" : "Undone"}</Text>
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={archiveOpen()}>
        <View testID="memory-archive-drawer" style={{ gap: SPACE.xs, paddingTop: SPACE.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="archive" size={13} color={palette().inkMuted} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {isZh() ? "归档历史（可一键恢复为活跃记忆）" : "Archive History (One-click Restore)"}
            </Text>
          </View>
          <If when={props.archive.length === 0}>
            <Text testID="memory-archive-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {isZh() ? "暂无已归档或被替代的历史记忆。" : "No archived or superseded memories yet."}
            </Text>
          </If>
          <Each of={props.archive} key={(a) => a.archiveId}>
            {(entry) => {
              const display = () => parseArchiveEntryDisplay(entry());
              return (
                <View testID={`memory-archive-item-${entry().archiveId}`} style={{ paddingVertical: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border, gap: SPACE.xs }}>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 160 }}>
                      <MetaTag tone="default">{archiveReasonLabel(entry().reason, isZh())}</MetaTag>
                      <Text testID={`memory-archive-title-${entry().archiveId}`} style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, flexShrink: 1, numberOfLines: 1, textOverflow: "ellipsis" }}>{display().title}</Text>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle, flexShrink: 0 }}>{formatLocalShortDateTime(entry().replacedAt)}</Text>
                    </View>
                    <V2Button testID={`memory-archive-restore-${entry().archiveId}`} variant="secondary" size="xs" disabled={isBusyFor(entry().archiveId)} onPress={() => void handleRestore(entry().archiveId, entry().projectCwd)}>
                      {isZh() ? "恢复为活跃记忆" : "Restore"}
                    </V2Button>
                  </View>
                  <If when={display().excerpt.length > 0}>
                    <Text testID={`memory-archive-excerpt-${entry().archiveId}`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>{display().excerpt}</Text>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>
    </View>
  );
}
