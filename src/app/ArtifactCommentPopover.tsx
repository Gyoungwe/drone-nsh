import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor } from "../client";
import { language } from "../i18n";
import { CloseButton, fieldStyle, MetaTag, StatusChip, V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";
import { formatAnchorLabel } from "./artifact-comments-store";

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

/** Lightweight floating bar shown next to a finished Markdown selection (`!dragging && text.trim()`). */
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
        <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
          {excerpt()}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <V2Button
            testID="artifact-selection-add-comment-btn"
            variant="primary"
            size="xs"
            onPress={() => { const sel = props.selection; if (sel) props.onAddComment(sel); }}
          >
            {zh() ? "+ 批注" : "+ Comment"}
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
  readonly onSubmitDrafts: (drafts: readonly ArtifactComment[]) => void;
  readonly onStageComments: (items: readonly ArtifactComment[]) => void;
}

function statusLabel(status: ArtifactComment["status"], zh: boolean): string {
  if (status === "draft") return zh ? "草稿" : "Draft";
  if (status === "submitted") return zh ? "已提交" : "Submitted";
  if (status === "resolved") return zh ? "已解决" : "Resolved";
  return zh ? "已过期" : "Outdated";
}

/**
 * Antigravity-style right-rail artifact review comments panel.
 * Houses active comments, inline draft composer, primary one-click "提交批注 (N)" (0px composer touch),
 * secondary "引用到输入框" (single compact pill), `reanchored` badges, and collapsible outdated section.
 */
export function ArtifactCommentPopover(props: ArtifactCommentPopoverProps) {
  const zh = () => language() === "zh";
  const bodyDraft = signal("");
  const saving = signal(false);
  const saveError = signal<string | null>(null);
  const showOutdated = signal(false);

  const activeList = () => props.comments.filter((c) => c.status !== "outdated");
  const draftList = () => props.comments.filter((c) => c.status === "draft");
  const outdatedList = () => props.comments.filter((c) => c.status === "outdated");
  const hasComposer = () => props.pendingAnchor !== null || props.editingComment != null;
  const composerAnchor = (): ArtifactCommentAnchor | null => props.pendingAnchor ?? props.editingComment?.anchor ?? null;
  let lastComposerKey = "";
  effect(() => {
    const edit = props.editingComment;
    const anchor = props.pendingAnchor;
    const key = edit ? `edit:${edit.id}` : anchor ? `new:${anchor.kind}:${anchor.startLine ?? ""}:${anchor.startOffset ?? ""}:${anchor.page ?? ""}:${anchor.x ?? ""}:${anchor.y ?? ""}:${anchor.width ?? ""}:${anchor.height ?? ""}:${anchor.selector ?? ""}:${anchor.exact ?? ""}` : "";
    if (key !== lastComposerKey) {
      lastComposerKey = key;
      bodyDraft.set(edit?.body ?? "");
      saveError.set(null);
    }
  });

  const handleSave = async () => {
    const anchor = composerAnchor();
    const text = bodyDraft().trim();
    if (!anchor || !text || saving()) return;
    saving.set(true);
    saveError.set(null);
    try {
      await props.onSaveComment({ id: props.editingComment?.id, anchor, body: text });
      bodyDraft.set("");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? (zh() ? "保存批注失败" : "Failed to save comment"));
      saveError.set(msg);
      droneToast.push({ title: zh() ? "保存批注失败" : "Failed to save comment", description: msg, tone: "error", kind: "error" });
    } finally {
      saving.set(false);
    }
  };

  return (
    <If when={props.comments.length > 0 || hasComposer()}>
      <View
        testID="artifact-comments-panel"
        style={{
          width: "100%", borderRadius: RADIUS.control, borderWidth: 1,
          borderColor: palette().border, backgroundColor: palette().surface, padding: 10, gap: 8,
        }}
      >
        <View testID="artifact-comments-header" style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
              {zh() ? `产物批注 (${activeList().length})` : `Comments (${activeList().length})`}
            </Text>
            <If when={Boolean(props.loading)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{zh() ? "同步中…" : "Syncing…"}</Text>
            </If>
          </View>
          <If when={draftList().length > 0}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <V2Button testID="artifact-comments-stage-all-btn" variant="secondary" size="xs" onPress={() => props.onStageComments(draftList())}>
                {zh() ? "引用到输入框" : "Quote to Input"}
              </V2Button>
              <V2Button testID="artifact-comments-submit-all-btn" variant="primary" size="xs" onPress={() => props.onSubmitDrafts(draftList())}>
                {zh() ? `提交批注 (${draftList().length})` : `Submit (${draftList().length})`}
              </V2Button>
            </View>
          </If>
        </View>

        <If when={hasComposer() && composerAnchor() !== null}>
          <View testID="artifact-comment-composer" style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: palette().stageCard, padding: 8, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <MetaTag tone="accent" testID="artifact-comment-composer-anchor">{formatAnchorLabel(composerAnchor()!, zh())}</MetaTag>
              <V2Button testID="artifact-comment-composer-cancel" variant="ghost" size="xs" onPress={() => { bodyDraft.set(""); props.onCancelDraft(); }}>
                {zh() ? "取消" : "Cancel"}
              </V2Button>
            </View>
            <If when={Boolean(composerAnchor()?.exact?.trim())}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontFamily: "monospace", numberOfLines: 2, textOverflow: "ellipsis" }}>
                {`“${composerAnchor()!.exact!.trim()}”`}
              </Text>
            </If>
            <Input
              testID="artifact-comment-composer-input"
              value={bodyDraft()}
              multiline={true}
              placeholder={zh() ? "写下修改意见或批注…" : "Write review comment…"}
              onChange={(e) => bodyDraft.set(e.value)}
              onSubmit={() => void handleSave()}
              style={{ ...fieldStyle({ multiline: true, density: "compact" }), minHeight: 52, maxHeight: 120 }}
            />
            <If when={Boolean(saveError())}>
              <Text testID="artifact-comment-save-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
                {saveError() ?? ""}
              </Text>
            </If>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 6 }}>
              <V2Button testID="artifact-comment-composer-save" variant="primary" size="xs" busy={saving()} disabled={!bodyDraft().trim() || saving()} onPress={() => void handleSave()}>
                {zh() ? "保存批注" : "Save"}
              </V2Button>
            </View>
          </View>
        </If>

        <If when={activeList().length > 0}>
          <Scroll style={{ maxHeight: 240 }} contentStyle={{ gap: 6 }}>
            <Each of={activeList()} key={(item) => item.id}>
              {(item) => {
                const isSelected = () => props.activeCommentId === item().id;
                const isResolved = () => item().status === "resolved";
                return (
                  <View
                    testID={`artifact-comment-card-${item().id}`}
                    style={{
                      borderRadius: RADIUS.control, borderWidth: 1, padding: 8, gap: 4,
                      borderColor: isSelected() ? palette().primary : palette().border,
                      backgroundColor: isSelected() ? palette().infoSurface : palette().surfaceSubtle,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 4 }}>
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, flex: 1 }}>
                        <V2Button testID={`artifact-comment-jump-${item().id}`} variant="ghost" size="xs" onPress={() => props.onJumpToComment(item())}>
                          {formatAnchorLabel(item().anchor, zh())}
                        </V2Button>
                        <StatusChip tone={item().status === "resolved" ? "ok" : item().status === "submitted" ? "working" : "idle"}>
                          {statusLabel(item().status, zh())}
                        </StatusChip>
                        <If when={Boolean(item().reanchored)}>
                          <MetaTag tone="accent" testID={`artifact-comment-reanchored-${item().id}`}>{zh() ? "已自动跟进" : "Re-anchored"}</MetaTag>
                        </If>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
                        <V2Button testID={`artifact-comment-stage-${item().id}`} variant="ghost" size="xs" onPress={() => props.onStageComments([item()])}>{zh() ? "引用" : "Quote"}</V2Button>
                        <V2Button testID={`artifact-comment-resolve-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onResolveComment(item().id, !isResolved())}>
                          {isResolved() ? (zh() ? "重开" : "Reopen") : (zh() ? "解决" : "Resolve")}
                        </V2Button>
                        <V2Button testID={`artifact-comment-delete-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onDeleteComment(item().id)}>{zh() ? "删" : "Del"}</V2Button>
                      </View>
                    </View>
                    <If when={Boolean(item().anchor.exact?.trim())}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontFamily: "monospace", numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {`“${item().anchor.exact!.trim().replace(/\s+/g, " ")}”`}
                      </Text>
                    </If>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: isResolved() ? palette().inkSubtle : palette().ink, lineHeight: 17 }}>
                      {item().body}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </Scroll>
        </If>

        <If when={outdatedList().length > 0}>
          <View testID="artifact-comments-outdated-section" style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 6, gap: 6 }}>
            <V2Button
              testID="artifact-comments-outdated-toggle"
              variant="ghost"
              size="xs"
              icon={showOutdated() ? "chevron-down" : "chevron-right"}
              onPress={() => showOutdated.set(!showOutdated())}
            >
              {zh()
                ? `已过期批注 (${outdatedList().length})`
                : `Outdated comments (${outdatedList().length})`}
            </V2Button>
            <If when={showOutdated()}>
              <View testID="artifact-comments-outdated-list" style={{ gap: 6 }}>
                <Each of={outdatedList()} key={(item) => item.id}>
                  {(item) => (
                    <View testID={`artifact-comment-outdated-${item().id}`} style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, padding: 8, gap: 3 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <MetaTag>{formatAnchorLabel(item().anchor, zh())}</MetaTag>
                          <StatusChip tone="warn">{zh() ? "已过期" : "Outdated"}</StatusChip>
                        </View>
                        <V2Button testID={`artifact-comment-outdated-delete-${item().id}`} variant="ghost" size="xs" onPress={() => void props.onDeleteComment(item().id)}>{zh() ? "删除" : "Delete"}</V2Button>
                      </View>
                      <If when={Boolean(item().anchor.exact?.trim())}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontFamily: "monospace" }}>{`“${item().anchor.exact!.trim()}”`}</Text>
                      </If>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 16 }}>{item().body}</Text>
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
