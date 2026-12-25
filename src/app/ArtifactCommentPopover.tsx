import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor } from "../client";
import { language } from "../i18n";
import { CloseButton, fieldStyle, MetaTag, PressableRow, StatusChip, V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";

export interface MarkdownSelectionDraft {
  readonly text: string;
  readonly start?: number;
  readonly end?: number;
}

export interface ArtifactCommentSelectionBarProps {
  readonly selection: MarkdownSelectionDraft | null;
  readonly onAddComment: (selection: MarkdownSelectionDraft) => void;
  readonly onDismiss: () => void;
}

/** Formats a minimal single-line comment label (`批注 1：内容` / `Note 1: body`) with zero coordinate/selector noise. */
export function formatMinimalCommentLine(index: number, body: string, zh = language() === "zh"): string {
  const clean = body.trim().replace(/\s+/g, " ");
  return zh ? `批注 ${index}：${clean}` : `Note ${index}: ${clean}`;
}

/** Lightweight floating bar shown next to a finished Markdown/text selection (`!dragging && text.trim()`). */
export function ArtifactCommentSelectionBar(props: ArtifactCommentSelectionBarProps) {
  const zh = () => language() === "zh";
  const excerpt = () => {
    const raw = props.selection?.text.trim().replace(/\s+/g, " ") ?? "";
    return raw.length > 36 ? `“${raw.slice(0, 35)}…”` : `“${raw}”`;
  };

  return (
    <If when={Boolean(props.selection && props.selection.text.trim())}>
      <View
        testID="artifact-selection-comment-bar"
        style={{
          flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6,
          paddingHorizontal: 10, paddingVertical: 6, borderRadius: RADIUS.control,
          borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().popover,
        }}
      >
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {excerpt()}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <V2Button
            testID="artifact-selection-add-comment-btn"
            variant="primary"
            size="xs"
            onPress={() => { const sel = props.selection; if (sel) props.onAddComment(sel); }}
          >
            {zh() ? "+ 批注" : "+ Note"}
          </V2Button>
          <CloseButton testID="artifact-selection-dismiss-btn" accessibilityLabel={zh() ? "关闭" : "Dismiss"} onPress={props.onDismiss} />
        </View>
      </View>
    </If>
  );
}

export interface ArtifactCommentPopoverProps {
  readonly comments: readonly ArtifactComment[];
  readonly pendingAnchor: ArtifactCommentAnchor | null;
  readonly editingComment?: ArtifactComment | null;
  readonly activeCommentId?: string | null;
  readonly loading?: boolean;
  readonly onSaveComment: (input: { readonly id?: string; readonly anchor: ArtifactCommentAnchor; readonly body: string }) => Promise<void> | void;
  readonly onCancelDraft: () => void;
  readonly onDeleteComment: (id: string) => Promise<void> | void;
  readonly onResolveComment: (id: string, resolved: boolean) => Promise<void> | void;
  readonly onJumpToComment: (comment: ArtifactComment) => void;
  readonly onEditComment?: (comment: ArtifactComment) => void;
  readonly onSubmitDrafts: (drafts: readonly ArtifactComment[]) => void;
  readonly onStageComments?: (items: readonly ArtifactComment[]) => void;
}

/**
 * Ultra-minimal Antigravity-style artifact comments rail:
 * - Single-line collapsible list (`批注 1：内容`) with strict `flex: 1, minWidth: 0` truncation.
 * - Inline edit/create bubble opened directly by clicking numbered image pins/regions or list items.
 * - Zero noisy coordinate/draft/selector metadata clutter.
 */
export function ArtifactCommentPopover(props: ArtifactCommentPopoverProps) {
  const zh = () => language() === "zh";
  const bodyDraft = signal("");
  const saving = signal(false);
  const saveError = signal<string | null>(null);
  const collapsed = signal(false);
  const showOutdated = signal(false);

  const activeList = () => props.comments.filter((c) => c.status !== "outdated");
  const draftList = () => props.comments.filter((c) => c.status === "draft");
  const outdatedList = () => props.comments.filter((c) => c.status === "outdated");
  const hasComposer = () => props.pendingAnchor !== null || props.editingComment != null;
  const composerAnchor = (): ArtifactCommentAnchor | null => props.pendingAnchor ?? props.editingComment?.anchor ?? null;

  const editingIndex = (): number => {
    const edit = props.editingComment;
    if (!edit) return -1;
    const idx = activeList().findIndex((c) => c.id === edit.id);
    return idx >= 0 ? idx + 1 : -1;
  };

  let lastComposerKey = "";
  let saveSeq = 0;
  effect(() => {
    const edit = props.editingComment;
    const anchor = props.pendingAnchor;
    const key = edit
      ? `edit:${edit.id}`
      : anchor
        ? `new:${anchor.kind}:${anchor.startLine ?? ""}:${anchor.startOffset ?? ""}:${anchor.page ?? ""}:${anchor.x ?? ""}:${anchor.y ?? ""}:${anchor.width ?? ""}:${anchor.height ?? ""}:${anchor.selector ?? ""}:${anchor.exact ?? ""}`
        : "";
    if (key !== lastComposerKey) {
      lastComposerKey = key;
      saveSeq += 1;
      saving.set(false);
      bodyDraft.set(edit?.body ?? "");
      saveError.set(null);
    }
  });

  const handleSave = async () => {
    const anchor = composerAnchor();
    const text = bodyDraft().trim();
    if (!anchor || !text || saving()) return;
    const seq = ++saveSeq;
    saving.set(true);
    saveError.set(null);
    try {
      await props.onSaveComment({ id: props.editingComment?.id, anchor, body: text });
      if (seq === saveSeq) bodyDraft.set("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? (zh() ? "保存批注失败" : "Failed to save comment"));
      if (seq === saveSeq) saveError.set(msg);
      droneToast.push({ title: zh() ? "保存批注失败" : "Failed to save comment", description: msg, tone: "error", kind: "error" });
    } finally {
      if (seq === saveSeq) saving.set(false);
    }
  };

  const handleDeleteEditing = async () => {
    const edit = props.editingComment;
    if (!edit || saving()) return;
    bodyDraft.set("");
    props.onCancelDraft();
    await props.onDeleteComment(edit.id);
  };

  const composerTitle = () => {
    const idx = editingIndex();
    if (props.editingComment) {
      return idx > 0
        ? (zh() ? `编辑批注 ${idx}` : `Edit Note ${idx}`)
        : (zh() ? "编辑批注" : "Edit Note");
    }
    const nextIdx = activeList().length + 1;
    return zh() ? `新建批注 ${nextIdx}` : `New Note ${nextIdx}`;
  };

  return (
    <If when={props.comments.length > 0 || hasComposer()}>
      <View
        testID="artifact-comments-panel"
        style={{
          width: "100%", borderRadius: RADIUS.control, borderWidth: 1,
          borderColor: palette().border, backgroundColor: palette().surface,
          paddingHorizontal: 8, paddingVertical: 6, gap: 6,
        }}
      >
        <View testID="artifact-comments-header" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
            <V2Button
              testID="artifact-comments-collapse-toggle"
              variant="ghost"
              size="xs"
              icon={collapsed() ? "chevron-right" : "chevron-down"}
              onPress={() => collapsed.set(!collapsed())}
            >
              {zh() ? `批注 (${activeList().length})` : `Notes (${activeList().length})`}
            </V2Button>
            <If when={Boolean(props.loading)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                {zh() ? "同步中…" : "Syncing…"}
              </Text>
            </If>
          </View>
          <If when={draftList().length > 0}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
              <V2Button testID="artifact-comments-submit-all-btn" variant="primary" size="xs" onPress={() => props.onSubmitDrafts(draftList())}>
                {zh() ? `提交批注 (${draftList().length})` : `Submit (${draftList().length})`}
              </V2Button>
            </View>
          </If>
        </View>

        <If when={hasComposer() && composerAnchor() !== null}>
          <View testID="artifact-comment-composer" style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().stageCard, padding: 8, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <MetaTag tone="accent" testID="artifact-comment-composer-anchor">{composerTitle()}</MetaTag>
              <V2Button testID="artifact-comment-composer-cancel" variant="ghost" size="xs" onPress={() => { bodyDraft.set(""); props.onCancelDraft(); }}>
                {zh() ? "取消" : "Cancel"}
              </V2Button>
            </View>
            <Input
              testID="artifact-comment-composer-input"
              value={bodyDraft()}
              multiline={true}
              placeholder={zh() ? "写下修改意见…" : "Write a note…"}
              onChange={(e) => bodyDraft.set(e.value)}
              onSubmit={() => void handleSave()}
              style={{ ...fieldStyle({ multiline: true, density: "compact" }), minHeight: 48, maxHeight: 112 }}
            />
            <If when={Boolean(saveError())}>
              <Text testID="artifact-comment-save-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
                {saveError() ?? ""}
              </Text>
            </If>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center" }}>
                <If when={Boolean(props.editingComment)}>
                  <V2Button testID="artifact-comment-composer-delete" variant="ghost" size="xs" onPress={() => void handleDeleteEditing()}>
                    {zh() ? "删除" : "Delete"}
                  </V2Button>
                </If>
              </View>
              <V2Button testID="artifact-comment-composer-save" variant="primary" size="xs" busy={saving()} disabled={!bodyDraft().trim() || saving()} onPress={() => void handleSave()}>
                {zh() ? "保存" : "Save"}
              </V2Button>
            </View>
          </View>
        </If>

        <If when={!collapsed() && activeList().length > 0}>
          <Scroll style={{ maxHeight: 168 }} contentStyle={{ gap: 4 }}>
            <Each of={activeList()} key={(item) => item.id}>
              {(item, idx) => {
                const isSelected = () => props.activeCommentId === item().id;
                const isResolved = () => item().status === "resolved";
                return (
                  <View
                    testID={`artifact-comment-card-${item().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 6,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      paddingHorizontal: 8,
                      paddingVertical: 4,
                      borderColor: isSelected() ? palette().primary : palette().border,
                      backgroundColor: isSelected() ? palette().infoSurface : palette().surfaceSubtle,
                    }}
                  >
                    <PressableRow
                      testID={`artifact-comment-jump-${item().id}`}
                      radius={RADIUS.tag}
                      onPress={() => {
                        props.onJumpToComment(item());
                        props.onEditComment?.(item());
                      }}
                      style={{ flex: 1, minWidth: 0, paddingVertical: 2 }}
                    >
                      <Text
                        testID={`artifact-comment-line-${item().id}`}
                        style={{
                          flex: 1,
                          minWidth: 0,
                          fontSize: TYPOGRAPHY.fontSize.xs,
                          color: isResolved() ? palette().inkSubtle : palette().ink,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {formatMinimalCommentLine(idx() + 1, item().body, zh())}
                      </Text>
                    </PressableRow>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
                      <V2Button testID={`artifact-comment-resolve-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onResolveComment(item().id, !isResolved())}>
                        {isResolved() ? (zh() ? "重开" : "Reopen") : (zh() ? "解决" : "Done")}
                      </V2Button>
                      <V2Button testID={`artifact-comment-delete-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onDeleteComment(item().id)}>
                        {zh() ? "删" : "Del"}
                      </V2Button>
                    </View>
                  </View>
                );
              }}
            </Each>
          </Scroll>
        </If>

        <If when={!collapsed() && outdatedList().length > 0}>
          <View testID="artifact-comments-outdated-section" style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 4, gap: 4 }}>
            <V2Button
              testID="artifact-comments-outdated-toggle"
              variant="ghost"
              size="xs"
              icon={showOutdated() ? "chevron-down" : "chevron-right"}
              onPress={() => showOutdated.set(!showOutdated())}
            >
              {zh() ? `已过期批注 (${outdatedList().length})` : `Outdated (${outdatedList().length})`}
            </V2Button>
            <If when={showOutdated()}>
              <View testID="artifact-comments-outdated-list" style={{ gap: 4 }}>
                <Each of={outdatedList()} key={(item) => item.id}>
                  {(item, idx) => (
                    <View testID={`artifact-comment-outdated-${item().id}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: 8, paddingVertical: 4 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                        <StatusChip tone="warn">{zh() ? "过期" : "Old"}</StatusChip>
                        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                          {formatMinimalCommentLine(idx() + 1, item().body, zh())}
                        </Text>
                      </View>
                      <V2Button testID={`artifact-comment-outdated-delete-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onDeleteComment(item().id)}>
                        {zh() ? "删" : "Del"}
                      </V2Button>
                    </View>
                  )}
                </Each>
              </View>
            </If>
          </View>
        </If>
      </View>
    </If>
  );
}
