import { effect, signal, Text, untracked, View } from "nsh";
import type {
  KnowledgeBatchResolveItem,
  KnowledgeBatchResolveOutcome as KnowledgeBatchItemResult,
  KnowledgeProposalHistoryItem,
  KnowledgeProposalTier,
} from "../../client/memory-lifecycle-client";
import type { KnowledgeProposal, KnowledgeProposalPreview, ResolveKnowledgeProposalOptions } from "../../client/types";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { Checkbox, InlineBanner, InsetScrollArea, MetaTag, PressableRow, Segmented, StatusChip, V2Button } from "../../primitives";
import { accentSoft, isCompactWindow, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { DiffPreviewCard } from "./DiffPreviewCard";

export type { KnowledgeBatchItemResult, KnowledgeBatchResolveItem, KnowledgeProposalHistoryItem, KnowledgeProposalTier };
export interface KnowledgeChangeSetProposal extends KnowledgeProposal { readonly tier?: KnowledgeProposalTier; readonly batchId?: string; }
export interface KnowledgeUndoResult { readonly ok: boolean; readonly conflict?: boolean; readonly code?: string; readonly error?: string; }
export interface KnowledgeChangeSetGroup { readonly batchId: string; readonly items: readonly KnowledgeChangeSetProposal[]; }

export function isK3PendingProposal(proposal: KnowledgeChangeSetProposal): boolean {
  return proposal.status === "pending" && (proposal.tier === undefined || proposal.tier === "K3");
}

export function groupChangeSets(proposals: readonly KnowledgeChangeSetProposal[]): readonly KnowledgeChangeSetGroup[] {
  const groups = new Map<string, KnowledgeChangeSetProposal[]>();
  for (const item of proposals) {
    if (!isK3PendingProposal(item)) continue;
    const key = item.batchId?.trim() || `single:${item.id}`;
    const list = groups.get(key);
    if (list) list.push(item); else groups.set(key, [item]);
  }
  return Array.from(groups.entries()).map(([batchId, items]) => ({ batchId, items }));
}

export interface KnowledgeChangeSetViewProps {
  readonly proposals: readonly KnowledgeChangeSetProposal[];
  readonly history?: readonly KnowledgeProposalHistoryItem[];
  readonly stageWidth: number;
  readonly initialView?: "pending" | "history";
  readonly onBack?: () => void;
  readonly onPreviewProposal?: (id: string, projectCwd?: string) => Promise<KnowledgeProposalPreview>;
  readonly onResolveProposal?: (id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions) => Promise<boolean> | void;
  readonly onResolveBatch?: (items: readonly KnowledgeBatchResolveItem[]) => Promise<readonly KnowledgeBatchItemResult[]>;
  readonly onUndoProposal?: (item: KnowledgeProposalHistoryItem) => Promise<KnowledgeUndoResult | boolean> | void;
  readonly onOpenNote?: (path: string) => void;
  readonly testID?: string;
}

type ReviewerView = "pending" | "history";

export function KnowledgeChangeSetView(props: KnowledgeChangeSetViewProps) {
  const zh = () => language() === "zh";
  const viewMode = signal<ReviewerView>(props.initialView ?? "pending");
  const selectedIds = signal<ReadonlySet<string>>(new Set());
  const activeId = signal<string | null>(null);
  const busy = signal(false);
  const previews = signal<Readonly<Record<string, KnowledgeProposalPreview>>>({});
  const previewLoading = signal(false);
  const itemConflicts = signal<Readonly<Record<string, string>>>({});
  const undoingId = signal<string | null>(null);
  const historyConflicts = signal<Readonly<Record<string, string>>>({});
  const undoneIds = signal<ReadonlySet<string>>(new Set());

  const k3Items = () => props.proposals.filter(isK3PendingProposal);
  const groups = () => groupChangeSets(props.proposals);
  const historyItems = () => props.history ?? [];
  const isWide = () => props.stageWidth >= 720;
  const isCompact = () => isCompactWindow(props.stageWidth);
  let previewSeq = 0;
  let seenProposalIds = new Set<string>();
  let disposed = false;
  effect(() => () => { disposed = true; previewSeq++; });

  effect(() => {
    const list = k3Items();
    const validIds = new Set(list.map((p) => p.id));
    untracked(() => {
      const currentActive = activeId();
      if (!currentActive || !validIds.has(currentActive)) activeId.set(list[0]?.id ?? null);
      const prevSel = selectedIds();
      const nextSel = new Set<string>();
      for (const id of prevSel) { if (validIds.has(id)) nextSel.add(id); }
      for (const p of list) {
        if (!seenProposalIds.has(p.id)) nextSel.add(p.id);
      }
      seenProposalIds = validIds;
      const changed = nextSel.size !== prevSel.size || Array.from(nextSel).some((id) => !prevSel.has(id));
      if (changed) selectedIds.set(nextSel);
      if (list.length === 0 && historyItems().length > 0 && viewMode() === "pending") {
        viewMode.set("history");
      }
    });
  });

  effect(() => {
    const id = activeId();
    const list = k3Items();
    const fetcher = props.onPreviewProposal;
    if (!id || !fetcher) return;
    const item = list.find((p) => p.id === id);
    const cacheKey = item ? `${item.id}:${item.proposalHash}` : "";
    if (!item || untracked(() => Boolean(previews()[cacheKey]))) return;
    const seq = ++previewSeq;
    queueMicrotask(() => {
      if (disposed || seq !== previewSeq) return;
      previewLoading.set(true);
      void fetcher(item.id, item.sourceProjectCwd)
        .then((res) => { if (!disposed && seq === previewSeq) previews.set({ ...untracked(() => previews()), [cacheKey]: res }); })
        .catch(() => undefined)
        .finally(() => { if (!disposed && seq === previewSeq) previewLoading.set(false); });
    });
    return () => { previewSeq++; };
  });

  const activeProposal = () => k3Items().find((p) => p.id === activeId()) ?? k3Items()[0] ?? null;
  const activePreview = () => { const item = activeProposal(); return item ? previews()[`${item.id}:${item.proposalHash}`] ?? null : null; };
  const allSelected = () => k3Items().length > 0 && selectedIds().size === k3Items().length;
  const toggleSelectAll = (checked: boolean) => selectedIds.set(checked ? new Set(k3Items().map((p) => p.id)) : new Set());
  const toggleItem = (id: string, checked: boolean) => {
    const next = new Set(selectedIds());
    if (checked) next.add(id); else next.delete(id);
    selectedIds.set(next);
  };

  const runBatch = async (targets: readonly KnowledgeChangeSetProposal[], decision: "accept" | "reject") => {
    if (busy() || targets.length === 0) return;
    busy.set(true);
    try {
      if (props.onResolveBatch) {
        const results = await props.onResolveBatch(targets.map((t) => ({ id: t.id, proposalHash: t.proposalHash, decision, projectCwd: t.sourceProjectCwd })));
        if (disposed) return;
        const nextConflicts = { ...itemConflicts() };
        const nextSel = new Set(selectedIds());
        for (const r of results) {
          if (r.ok) { delete nextConflicts[r.id]; nextSel.delete(r.id); }
          else nextConflicts[r.id] = r.code === "CONFLICT" || r.status === "conflict" ? (r.error || (zh() ? "笔记已被修改，存在冲突" : "Note changed — conflict")) : (r.error || (zh() ? "处理失败" : "Failed"));
        }
        itemConflicts.set(nextConflicts);
        selectedIds.set(nextSel);
      } else if (props.onResolveProposal) {
        const nextConflicts = { ...itemConflicts() };
        const nextSel = new Set(selectedIds());
        for (const t of targets) {
          try {
            const res = await props.onResolveProposal(t.id, decision, { proposalHash: t.proposalHash, projectCwd: t.sourceProjectCwd });
            if (disposed) return;
            if (res === false) nextConflicts[t.id] = zh() ? "笔记已被修改或处理失败" : "Note changed or action failed";
            else { delete nextConflicts[t.id]; nextSel.delete(t.id); }
          } catch (err) {
            if (disposed) return;
            nextConflicts[t.id] = actionError(err, "笔记已被修改，存在冲突", "Note changed — conflict");
          }
        }
        itemConflicts.set(nextConflicts);
        selectedIds.set(nextSel);
      }
    } catch (err) {
      if (!disposed) {
        const msg = actionError(err, "批量处理失败，请检查笔记状态后重试。", "Batch action failed; check note state and retry.");
        const nextConflicts = { ...itemConflicts() };
        for (const t of targets) nextConflicts[t.id] = msg;
        itemConflicts.set(nextConflicts);
      }
    } finally { if (!disposed) busy.set(false); }
  };

  const handleUndo = async (item: KnowledgeProposalHistoryItem) => {
    if (!props.onUndoProposal || undoingId() !== null) return;
    undoingId.set(item.id);
    try {
      const res = await props.onUndoProposal(item);
      if (disposed) return;
      const isConflict = typeof res === "object" && res !== null && (res.conflict || res.code === "CONFLICT");
      const isOk = res === true || (typeof res === "object" && res !== null && res.ok);
      if (isConflict) {
        historyConflicts.set({ ...historyConflicts(), [item.id]: (typeof res === "object" && res?.error) || (zh() ? "笔记在入库后被手动编辑，已取消自动回滚" : "Note edited after apply; undo blocked") });
      } else if (isOk) {
        const next = new Set(undoneIds()); next.add(item.id); undoneIds.set(next);
      } else {
        historyConflicts.set({ ...historyConflicts(), [item.id]: (typeof res === "object" && res?.error) || (zh() ? "回滚失败，请检查笔记状态。" : "Undo failed; check note status.") });
      }
    } catch (err) {
      if (!disposed) historyConflicts.set({ ...historyConflicts(), [item.id]: actionError(err, "回滚失败，请检查笔记是否已被修改。", "Undo failed; check if the note changed.") });
    } finally { if (!disposed) undoingId.set(null); }
  };

  const tierLabel = (t: KnowledgeProposalTier) => t === "K1" ? (zh() ? "K1 新建" : "K1 New") : t === "K2" ? (zh() ? "K2 追加" : "K2 Append") : (zh() ? "K3 已采纳" : "K3 Applied");
  const shouldRender = () => k3Items().length > 0 || viewMode() === "history" || historyItems().length > 0;

  return (
    <If when={shouldRender()}>
      <View testID={props.testID ?? "knowledge-changeset-view"} style={{ flex: 1, minHeight: 0, gap: SPACE.md }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingBottom: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, maxWidth: "100%" }}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm, minWidth: 0, flexShrink: 1, maxWidth: "100%" }}>
            <If when={viewMode() === "pending" && k3Items().length > 0}>
              <Checkbox testID="changeset-select-all" checked={allSelected()} onCheckedChange={toggleSelectAll} label={zh() ? "全选" : "Select all"} />
              <Text testID="changeset-selected-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkMuted }}>
                {zh() ? `已选 ${selectedIds().size} / ${k3Items().length} 篇` : `${selectedIds().size} / ${k3Items().length} selected`}
              </Text>
            </If>
            <If when={historyItems().length > 0 || viewMode() === "history"}>
              <View style={{ minWidth: 0, flexShrink: 1, maxWidth: "100%" }}>
                <Segmented<ReviewerView>
                  testID="changeset-view-tabs" size="sm" label={zh() ? "变更审阅视图" : "ChangeSet view"} value={viewMode()} onChange={(v) => viewMode.set(v)}
                  options={[
                    { value: "pending", label: isCompact() ? (zh() ? "待审" : "Pending") : (zh() ? "待审变更" : "Pending"), count: k3Items().length, testID: "changeset-tab-pending" },
                    { value: "history", label: isCompact() ? (zh() ? "近期历史" : "History") : (zh() ? "近期自动沉淀与已采纳历史" : "Recent History"), count: historyItems().length, testID: "changeset-tab-history" },
                  ]}
                />
              </View>
            </If>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, minWidth: 0, flexShrink: 1, maxWidth: "100%" }}>
            <If when={viewMode() === "pending" && k3Items().length > 0}>
              <V2Button testID="changeset-batch-accept" size="xs" variant="primary" disabled={busy() || selectedIds().size === 0} busy={busy()} onPress={() => void runBatch(k3Items().filter((p) => selectedIds().has(p.id)), "accept")}>{zh() ? "采纳所选" : "Accept Selected"}</V2Button>
              <V2Button testID="changeset-batch-reject" size="xs" variant="ghost" disabled={busy() || selectedIds().size === 0} onPress={() => void runBatch(k3Items().filter((p) => selectedIds().has(p.id)), "reject")}>{zh() ? "忽略所选" : "Ignore Selected"}</V2Button>
            </If>
            <If when={Boolean(props.onBack)}>
              <V2Button testID="changeset-back-btn" size="xs" variant="ghost" onPress={props.onBack}>{zh() ? "返回笔记" : "Back to Notes"}</V2Button>
            </If>
          </View>
        </View>

        <If when={viewMode() === "pending" && k3Items().length > 0}>
          <View testID="changeset-split-body" style={{ flex: 1, minHeight: 0, flexDirection: isWide() ? "row" : "column", gap: SPACE.md }}>
            <InsetScrollArea testID="changeset-file-list" style={{ width: isWide() ? 312 : "100%", flexShrink: 0 }} contentStyle={{ gap: SPACE.sm }}>
              <Each of={groups()} key={(g) => g.batchId}>
                {(group) => (
                  <View testID={`changeset-group-${group().batchId}`} style={{ gap: SPACE.xs }}>
                    <If when={group().items.length > 1}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", fontVariant: [...TYPOGRAPHY.tabularNums], color: palette().inkSubtle }}>
                        {zh() ? `变更集 · ${group().items.length} 篇` : `ChangeSet · ${group().items.length} files`}
                      </Text>
                    </If>
                    <Each of={group().items} key={(p) => p.id}>
                      {(item) => (
                        <View testID={`changeset-item-${item().id}`} style={{ paddingVertical: SPACE.sm, paddingHorizontal: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: activeProposal()?.id === item().id ? accentSoft() : "transparent", borderRadius: RADIUS.control, gap: SPACE.xs }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                            <Checkbox testID={`changeset-check-${item().id}`} checked={selectedIds().has(item().id)} onCheckedChange={(c) => toggleItem(item().id, c)} accessibilityLabel={item().targetPath} />
                            <PressableRow testID={`changeset-select-${item().id}`} style={{ flex: 1, minWidth: 0, paddingVertical: SPACE.xxs }} onPress={() => activeId.set(item().id)}>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{item().targetPath}</Text>
                            </PressableRow>
                            <MetaTag tone="warn">{zh() ? "正文改写" : "Rewrite"}</MetaTag>
                          </View>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>{item().summary}</Text>
                          <If when={Boolean(itemConflicts()[item().id])}>
                            <StatusChip testID={`changeset-conflict-${item().id}`} tone="err">{itemConflicts()[item().id] ?? ""}</StatusChip>
                          </If>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                            <V2Button testID={`changeset-accept-${item().id}`} size="xs" variant="secondary" disabled={busy()} onPress={() => void runBatch([item()], "accept")}>{zh() ? "采纳" : "Accept"}</V2Button>
                            <V2Button testID={`changeset-reject-${item().id}`} size="xs" variant="ghost" disabled={busy()} onPress={() => void runBatch([item()], "reject")}>{zh() ? "忽略" : "Ignore"}</V2Button>
                          </View>
                        </View>
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </InsetScrollArea>

            <View testID="changeset-diff-pane" style={{ flex: 1, minWidth: 0, minHeight: 280 }}>
              <If when={Boolean(activeProposal())}>
                <DiffPreviewCard
                  testID="changeset-diff-card" path={activeProposal()?.targetPath ?? ""}
                  before={activePreview()?.currentMarkdown ?? ""} after={activePreview()?.proposedMarkdown ?? activeProposal()?.diffPreview ?? ""}
                  applying={busy() || previewLoading()}
                  applyLabel={zh() ? "采纳此篇" : "Accept Note"}
                  resetLabel={zh() ? "忽略此篇" : "Ignore Note"}
                  onApply={() => { const cur = activeProposal(); if (cur) void runBatch([cur], "accept"); }}
                  onReset={() => { const cur = activeProposal(); if (cur) void runBatch([cur], "reject"); }}
                />
              </If>
            </View>
          </View>
        </If>

        <If when={viewMode() === "history" && historyItems().length === 0}>
          <View testID="changeset-history-empty" style={{ paddingVertical: SPACE.xxl, alignItems: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {zh() ? "暂无近期自动沉淀或已采纳记录" : "No recent auto-saved or applied history"}
            </Text>
          </View>
        </If>

        <If when={viewMode() === "history" && historyItems().length > 0}>
          <InsetScrollArea testID="changeset-history-list" contentStyle={{ gap: SPACE.xs }}>
            <Each of={historyItems()} key={(h) => h.id}>
              {(item) => (
                <View testID={`changeset-history-item-${item().id}`} style={{ paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.xs }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <MetaTag tone={item().tier === "K1" ? "accent" : "default"}>{tierLabel(item().tier)}</MetaTag>
                      <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{item().title}</Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                      <If when={Boolean(props.onOpenNote) && !undoneIds().has(item().id) && Boolean(item().relPath ?? item().targetPath)}>
                        <V2Button testID={`changeset-history-open-${item().id}`} size="xs" variant="ghost" onPress={() => props.onOpenNote?.(item().relPath ?? item().targetPath ?? "")}>{zh() ? "打开" : "Open"}</V2Button>
                      </If>
                      <If when={item().status !== "reverted" && item().status !== "rejected" && !item().undoneAt && item().reversible !== false && !undoneIds().has(item().id) && Boolean(props.onUndoProposal)}>
                        <V2Button testID={`changeset-history-undo-${item().id}`} size="xs" variant="secondary" disabled={undoingId() !== null} busy={undoingId() === item().id} onPress={() => void handleUndo(item())}>
                          {item().tier === "K1" ? (zh() ? "撤销删除" : "Undo Delete") : (zh() ? "一键回滚" : "Rollback")}
                        </V2Button>
                      </If>
                      <If when={undoneIds().has(item().id) || item().status === "reverted" || Boolean(item().undoneAt)}>
                        <StatusChip tone="idle">{zh() ? "已撤销" : "Reverted"}</StatusChip>
                      </If>
                    </View>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>{item().relPath ?? item().targetPath ?? ""}</Text>
                  <If when={Boolean(historyConflicts()[item().id])}>
                    <InlineBanner testID={`changeset-history-conflict-${item().id}`} tone="warn" title={zh() ? "检测到并发修改冲突" : "Edit Conflict"}>{historyConflicts()[item().id] ?? ""}</InlineBanner>
                  </If>
                </View>
              )}
            </Each>
          </InsetScrollArea>
        </If>
      </View>
    </If>
  );
}
