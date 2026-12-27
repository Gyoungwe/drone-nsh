import { effect, signal, Text, View } from "nsh";
import type {
  KnowledgeProposalPreview,
  MemoryProposal,
  ProjectSpace,
  ResolveKnowledgeProposalOptions,
  ResolveProposalOptions,
} from "../../client/types";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, InsetScrollArea, MetaTag, StatusChip, V2Button } from "../../primitives";
import { editorialTitleStyle, palette, SPACE, TYPOGRAPHY } from "../../theme";
import {
  isK3PendingProposal,
  type KnowledgeChangeSetProposal,
  type KnowledgeProposalHistoryItem,
  type KnowledgeProposalTier,
  type KnowledgeUndoResult,
} from "../knowledge/KnowledgeChangeSetView";

export interface InspectorProposalsPanelProps {
  readonly modeKey?: string;
  /** @deprecated Memory proposals are decoupled from the Knowledge inspector and ignored here. */
  readonly memoryProposals?: readonly MemoryProposal[];
  /** @deprecated Ignored; memory proposals live exclusively in the Memory workflow. */
  readonly onResolveMemoryProposal?: (
    id: string,
    action: "accept_project" | "accept_global" | "dismiss",
    options?: ResolveProposalOptions,
  ) => void;
  readonly knowledgeProposals?: readonly KnowledgeChangeSetProposal[];
  readonly knowledgeHistory?: readonly KnowledgeProposalHistoryItem[];
  readonly defaultPreviewProposalId?: string;
  readonly onOpenChangeSetView?: () => void;
  readonly onOpenNote?: (path: string) => void;
  readonly onUndoKnowledgeProposal?: (
    item: KnowledgeProposalHistoryItem,
  ) => Promise<KnowledgeUndoResult | boolean> | void;
  readonly onPreviewKnowledgeProposal?: (
    id: string,
    projectCwd?: string,
  ) => Promise<KnowledgeProposalPreview>;
  readonly onResolveKnowledgeProposal?: (
    id: string,
    decision: "accept" | "reject",
    options?: ResolveKnowledgeProposalOptions,
  ) => Promise<boolean> | void;
  readonly proposalError?: string | null;
  readonly onClearProposalError?: () => void;
  readonly projects?: readonly ProjectSpace[];
  readonly activeProjectCwd?: string;
  readonly workspacePath?: string;
}

const MAX_RECENT_HISTORY = 5;

export function InspectorProposalsPanel(props: InspectorProposalsPanelProps) {
  const zh = () => language() === "zh";
  const undoingId = signal<string | null>(null);
  const undoneIds = signal<ReadonlySet<string>>(new Set());
  const undoConflicts = signal<Readonly<Record<string, string>>>({});
  let disposed = false;
  let lastScope = props.activeProjectCwd ?? "";
  effect(() => () => { disposed = true; });
  effect(() => {
    const scope = props.activeProjectCwd ?? "";
    if (scope !== lastScope) {
      lastScope = scope;
      undoneIds.set(new Set());
      undoConflicts.set({});
    }
  });

  const k3Pending = () => (props.knowledgeProposals ?? []).filter(isK3PendingProposal);
  const recentHistory = () => (props.knowledgeHistory ?? []).slice(0, MAX_RECENT_HISTORY);
  const isEmpty = () => k3Pending().length === 0 && recentHistory().length === 0;

  const tierLabel = (tier: KnowledgeProposalTier) => {
    if (tier === "K1") return zh() ? "K1 新建" : "K1 New";
    if (tier === "K2") return zh() ? "K2 追加" : "K2 Append";
    return zh() ? "K3 已采纳" : "K3 Applied";
  };

  const handleUndo = async (item: KnowledgeProposalHistoryItem) => {
    if (!props.onUndoKnowledgeProposal || undoingId() !== null) return;
    undoingId.set(item.id);
    try {
      const res = await props.onUndoKnowledgeProposal(item);
      if (disposed) return;
      const isConflict = typeof res === "object" && res !== null && (res.conflict || res.code === "CONFLICT");
      const isOk = res === true || (typeof res === "object" && res !== null && res.ok);
      if (isConflict) {
        const msg =
          (typeof res === "object" && res?.error) ||
          (zh() ? "笔记已手动修改，无法自动撤销" : "Note edited since apply; undo blocked");
        undoConflicts.set({ ...undoConflicts(), [item.id]: msg });
      } else if (isOk) {
        const next = new Set(undoneIds());
        next.add(item.id);
        undoneIds.set(next);
      } else {
        const msg = (typeof res === "object" && res?.error) || (zh() ? "撤销失败，请检查笔记状态。" : "Undo failed; check note status.");
        undoConflicts.set({ ...undoConflicts(), [item.id]: msg });
      }
    } catch (err) {
      if (!disposed) {
        undoConflicts.set({
          ...undoConflicts(),
          [item.id]: actionError(err, "撤销失败，请检查笔记状态。", "Undo failed; check the note status."),
        });
      }
    } finally {
      if (!disposed) undoingId.set(null);
    }
  };

  return (
    <InsetScrollArea
      testID="inspector-knowledge-panel"
      contentStyle={{ paddingHorizontal: SPACE.md, paddingVertical: SPACE.md, gap: SPACE.md }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingBottom: SPACE.sm,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
        }}
      >
        <Text style={{ ...editorialTitleStyle("lg"), color: palette().ink }}>
          {zh() ? "知识库变更" : "Knowledge Changes"}
        </Text>
        <If when={k3Pending().length > 0}>
          <Text
            testID="inspector-k3-count"
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              fontVariant: [...TYPOGRAPHY.tabularNums],
              color: palette().accent,
            }}
          >
            {`${k3Pending().length}`}
          </Text>
        </If>
      </View>

      <If when={Boolean(props.proposalError)}>
        <InlineBanner
          testID="inspector-proposal-error"
          tone="err"
          title={zh() ? "变更处理失败" : "Change Failed"}
          actions={
            props.onClearProposalError ? (
              <V2Button testID="inspector-proposal-error-dismiss" variant="ghost" size="xs" onPress={props.onClearProposalError}>
                {zh() ? "关闭" : "Dismiss"}
              </V2Button>
            ) : undefined
          }
        >
          {props.proposalError ?? ""}
        </InlineBanner>
      </If>

      {/* Compact K3 ChangeSet Summary */}
      <If when={k3Pending().length > 0}>
        <View testID="inspector-k3-summary" style={{ gap: SPACE.sm, paddingBottom: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
              {zh() ? `待审正文改写 (${k3Pending().length} 篇)` : `Pending Rewrites (${k3Pending().length})`}
            </Text>
            <MetaTag tone="warn">{zh() ? "K3 变更集" : "K3 ChangeSet"}</MetaTag>
          </View>
          <View style={{ gap: SPACE.xs }}>
            <Each of={k3Pending().slice(0, 5)} key={(p) => p.id}>
              {(kp) => (
                <View testID={`inspector-k3-item-${kp().id}`} style={{ paddingVertical: SPACE.xs, gap: SPACE.xxs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {kp().title}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {kp().targetPath}
                  </Text>
                </View>
              )}
            </Each>
          </View>
          <If when={Boolean(props.onOpenChangeSetView)}>
            <V2Button
              testID="inspector-open-changeset-btn"
              variant="primary"
              size="xs"
              onPress={props.onOpenChangeSetView}
            >
              {zh() ? "在主屏宽幅审阅 Diff →" : "Review Wide Diff →"}
            </V2Button>
          </If>
        </View>
      </If>

      {/* Compact Recent Auto-Capture & Applied History (up to 5) */}
      <If when={recentHistory().length > 0}>
        <View testID="inspector-kb-history" style={{ gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
            {zh() ? "近期自动沉淀与已采纳" : "Recent Auto-Saved & Applied"}
          </Text>
          <Each of={recentHistory()} key={(h) => h.id}>
            {(item) => (
              <View testID={`inspector-history-item-${item().id}`} style={{ paddingVertical: SPACE.sm, borderBottomWidth: 1, borderBottomColor: palette().border, gap: SPACE.xs }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                  <MetaTag tone={item().tier === "K1" ? "accent" : "default"}>{tierLabel(item().tier)}</MetaTag>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {item().title}
                  </Text>
                </View>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {item().relPath ?? item().targetPath ?? ""}
                </Text>
                <If when={Boolean(undoConflicts()[item().id])}>
                  <StatusChip testID={`inspector-history-conflict-${item().id}`} tone="warn">
                    {undoConflicts()[item().id] ?? ""}
                  </StatusChip>
                </If>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.xs }}>
                  <If when={Boolean(props.onOpenNote) && !undoneIds().has(item().id) && Boolean(item().relPath ?? item().targetPath)}>
                    <V2Button testID={`inspector-history-open-${item().id}`} variant="ghost" size="xs" onPress={() => props.onOpenNote?.(item().relPath ?? item().targetPath ?? "")}>
                      {zh() ? "打开" : "Open"}
                    </V2Button>
                  </If>
                  <If when={item().status !== "reverted" && item().status !== "rejected" && !item().undoneAt && item().reversible !== false && !undoneIds().has(item().id) && Boolean(props.onUndoKnowledgeProposal)}>
                    <V2Button
                      testID={`inspector-history-undo-${item().id}`}
                      variant="ghost"
                      size="xs"
                      disabled={undoingId() !== null}
                      busy={undoingId() === item().id}
                      onPress={() => void handleUndo(item())}
                    >
                      {zh() ? "撤销" : "Undo"}
                    </V2Button>
                  </If>
                  <If when={undoneIds().has(item().id) || item().status === "reverted" || Boolean(item().undoneAt)}>
                    <StatusChip tone="idle">{zh() ? "已撤销" : "Reverted"}</StatusChip>
                  </If>
                </View>
              </View>
            )}
          </Each>
        </View>
      </If>

      <If when={isEmpty()}>
        <View testID="inspector-kb-proposals-empty" style={{ paddingVertical: SPACE.xxl, alignItems: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "暂无待审变更或近期沉淀" : "No pending diffs or recent notes"}
          </Text>
        </View>
      </If>
    </InsetScrollArea>
  );
}
