import { effect, keymap, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor } from "../client";
import { language } from "../i18n";
import { fieldStyle, inputFocusStyle, PressableRow, V2Button } from "../primitives";
import { droneToast } from "../primitives/ToastHost";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { popupPaper } from "../theme/overlay";
import { computeFloatingCardTopBelowAnchor, computeFloatingOverlayTop } from "./ArtifactCommentPopover";

export interface ArtifactFloatingCommentCardProps {
  readonly pendingAnchor: ArtifactCommentAnchor | null;
  readonly editingComment?: ArtifactComment | null;
  readonly clusterComments?: readonly ArtifactComment[];
  readonly anchorTopY?: number;
  readonly anchorHeight?: number;
  readonly containerHeight?: number;
  readonly rightOffset?: number;
  readonly onSaveComment: (input: { readonly id?: string; readonly anchor: ArtifactCommentAnchor; readonly body: string }) => Promise<void> | void;
  readonly onCancelDraft: () => void;
  readonly onDeleteComment: (id: string) => Promise<void> | void;
  readonly onSelectClusterComment?: (comment: ArtifactComment) => void;
}

/**
 * In-place floating comment card (Create & Edit unified) matching reference screenshots 2 & 4:
 * - Zero bottom comment list; floats over the artifact preview right beside the anchor/margin bubble.
 * - Create mode: input (`输入评论`) + `取消` + primary pill `添加评论`.
 * - Edit mode: pre-filled input + left `删除` + right `取消` + primary pill `保存评论`.
 * - Click outside backdrop or press `Esc` dismisses cleanly.
 */
export function ArtifactFloatingCommentCard(props: ArtifactFloatingCommentCardProps) {
  const zh = () => language() === "zh";
  const bodyDraft = signal("");
  const saving = signal(false);
  const saveError = signal<string | null>(null);
  const isComposing = signal(false);
  const layerWidth = signal<number | null>(null);

  const isOpen = () => props.pendingAnchor !== null || props.editingComment != null;
  const isEditing = () => props.editingComment != null;
  const composerAnchor = (): ArtifactCommentAnchor | null =>
    props.pendingAnchor ?? props.editingComment?.anchor ?? null;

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
      isComposing.set(false);
      bodyDraft.set(edit?.body ?? "");
      saveError.set(null);
    }
  });

  effect(() => {
    if (!isOpen()) return;
    return keymap.bind(
      {
        escape: () => {
          bodyDraft.set("");
          props.onCancelDraft();
        },
        "mod+enter": () => {
          if (!isComposing()) void handleSave();
        },
      },
      { when: "always", overFocused: true },
    );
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

  const clusterList = () => props.clusterComments ?? [];
  const clusterIndex = () => {
    const edit = props.editingComment;
    return edit ? clusterList().findIndex((c) => c.id === edit.id) : -1;
  };
  const stepCluster = (delta: -1 | 1) => {
    const list = clusterList();
    if (list.length < 2) return;
    const next = list[(Math.max(0, clusterIndex()) + delta + list.length) % list.length];
    if (next) props.onSelectClusterComment?.(next);
  };

  const estimatedCardHeight = () => (isEditing() && clusterList().length > 1 ? 156 : 128);
  const cardTop = () =>
    props.anchorHeight !== undefined
      ? computeFloatingCardTopBelowAnchor({
          anchorTopY: props.anchorTopY,
          anchorHeight: props.anchorHeight,
          containerHeight: props.containerHeight ?? 420,
          overlayHeight: estimatedCardHeight(),
          gap: 8,
          padding: 8,
        })
      : computeFloatingOverlayTop(props.anchorTopY, props.containerHeight ?? 420, estimatedCardHeight(), 10);

  const cardHorizLayout = () => {
    const preferredRight = props.rightOffset ?? 42;
    const w = layerWidth();
    if (!w || w <= 0) return { right: preferredRight, width: 312, maxWidth: "84%" as const };
    const pad = 8;
    const availWithPreferred = w - preferredRight - pad;
    if (availWithPreferred >= 220) {
      return { right: preferredRight, width: Math.min(312, Math.floor(availWithPreferred)), maxWidth: undefined };
    }
    const width = Math.max(120, Math.min(312, Math.floor(w - pad * 2)));
    const right = Math.max(pad, Math.min(preferredRight, Math.floor(w - width - pad)));
    return { right, width, maxWidth: undefined };
  };

  return (
    <If when={isOpen() && composerAnchor() !== null}>
      <View
        testID="artifact-floating-comment-layer"
        onLayout={(e) => {
          const w = e.bounds?.size?.width;
          if (w && w > 0) layerWidth.set(w);
        }}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      >
        <PressableRow
          testID="artifact-floating-comment-backdrop"
          radius={RADIUS.none}
          accessibilityLabel={zh() ? "关闭评论弹窗" : "Close comment popover"}
          onPress={() => { bodyDraft.set(""); props.onCancelDraft(); }}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />

        <View
          testID="artifact-comment-composer"
          style={{
            position: "absolute",
            top: cardTop(),
            right: cardHorizLayout().right,
            width: cardHorizLayout().width,
            ...(cardHorizLayout().maxWidth ? { maxWidth: cardHorizLayout().maxWidth } : {}),
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            padding: 10,
            gap: 8,
            ...popupPaper(),
          }}
        >
          <If when={isEditing() && clusterList().length > 1}>
            <View testID="artifact-comment-cluster-nav" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${Math.max(1, clusterIndex() + 1)} / ${clusterList().length}`}
              </Text>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <V2Button testID="artifact-comment-cluster-prev" variant="ghost" size="xs" accessibilityLabel={zh() ? "上一条批注" : "Previous comment"} onPress={() => stepCluster(-1)}>‹</V2Button>
                <V2Button testID="artifact-comment-cluster-next" variant="ghost" size="xs" accessibilityLabel={zh() ? "下一条批注" : "Next comment"} onPress={() => stepCluster(1)}>›</V2Button>
              </View>
            </View>
          </If>

          <Input focusVisibleStyle={inputFocusStyle()}
            testID="artifact-comment-composer-input"
            autoFocus={true}
            value={bodyDraft()}
            multiline={true}
            submitBehavior="submit"
            placeholder={zh() ? "输入评论" : "Add a comment"}
            onChange={(e) => bodyDraft.set(e.value)}
            onCompositionChange={(e) => isComposing.set(e.composing)}
            onSubmit={() => {
              if (!isComposing()) void handleSave();
            }}
            style={{
              ...fieldStyle({ multiline: true, density: "compact" }),
              backgroundColor: palette().surfaceSubtle,
              borderRadius: RADIUS.control,
              minHeight: 38,
              maxHeight: 112,
            }}
          />

          <If when={Boolean(saveError())}>
            <Text testID="artifact-comment-save-error" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
              {saveError() ?? ""}
            </Text>
          </If>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <If when={isEditing()}>
                <V2Button testID="artifact-comment-composer-delete" variant="ghost" size="xs" onPress={() => void handleDeleteEditing()}>
                  {zh() ? "删除" : "Delete"}
                </V2Button>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <V2Button
                testID="artifact-comment-composer-cancel"
                variant="ghost"
                size="xs"
                onPress={() => { bodyDraft.set(""); props.onCancelDraft(); }}
              >
                {zh() ? "取消" : "Cancel"}
              </V2Button>
              <PressableRow
                testID="artifact-comment-composer-save"
                radius={RADIUS.control}
                disabled={!bodyDraft().trim() || saving()}
                accessibilityLabel={isEditing() ? (zh() ? "保存评论" : "Save comment") : (zh() ? "添加评论" : "Add comment")}
                onPress={() => void handleSave()}
                style={{
                  height: 28,
                  paddingHorizontal: SPACE.md,
                  borderRadius: RADIUS.control,
                  backgroundColor: palette().primary,
                  opacity: !bodyDraft().trim() || saving() ? 0.45 : 1,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().primaryForeground }}>
                  {isEditing()
                    ? (zh() ? "保存评论" : "Save comment")
                    : (zh() ? "添加评论" : "Add comment")}
                </Text>
              </PressableRow>
            </View>
          </View>
        </View>
      </View>
    </If>
  );
}
