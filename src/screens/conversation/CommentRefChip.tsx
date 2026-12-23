import { Scroll, signal, Text, View } from "nsh";
import { Popover } from "nsh/base";
import {
  artifactBasename,
  formatAggregatedCommentPillLabel,
  formatAnchorLabel,
} from "../../app/artifact-comments-store";
import type { ArtifactCommentRef } from "../../client";
import { language } from "../../i18n";
import { popupEnd, popupStart, popupTransition } from "../../motion/popup";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { popupPaper } from "../../theme/overlay";

export interface CommentRefChipProps {
  readonly refs: readonly ArtifactCommentRef[];
  readonly onRemove?: (id: string) => void;
  readonly onClearAll?: () => void;
  readonly onJumpToComment?: (ref: ArtifactCommentRef) => void;
}

/**
 * Zero-bloat aggregated comment pill inside the composer's existing 24px chip row.
 * Renders 0px when `refs` is empty; collapses any number of comments into a single
 * compact capsule with a lightweight popover for per-item preview, jump, or removal.
 */
export function CommentRefChip(props: CommentRefChipProps) {
  const open = signal(false);
  const zh = () => language() === "zh";
  const label = () => formatAggregatedCommentPillLabel(props.refs, zh());

  return (
    <If when={props.refs.length > 0}>
      <View testID="composer-comment-ref-chip" style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
        <Popover
          open={open()}
          placement="top"
          align="start"
          offset={6}
          closeOnEscape={true}
          closeOnPressOutside={true}
          onOpenChange={(e) => open.set(e.open)}
          onCancel={() => open.set(false)}
          popupStartingStyle={popupStart(4)}
          popupEndingStyle={popupEnd()}
          popupStyle={{
            ...popupPaper(),
            ...popupTransition(),
            width: 380,
            maxWidth: 460,
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            padding: 10,
            gap: 8,
          }}
          trigger={
            <V2Button
              testID="composer-comment-ref-pill-btn"
              variant="secondary"
              size="xs"
              height={24}
              selected={open()}
              onPress={() => open.set(!open())}
            >
              {label()}
            </V2Button>
          }
        >
          <View testID="composer-comment-ref-popover" style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                {zh()
                  ? `待发送批注引用 (${props.refs.length})`
                  : `Attached comments (${props.refs.length})`}
              </Text>
              <If when={Boolean(props.onClearAll)}>
                <V2Button
                  testID="composer-comment-ref-clear-all"
                  variant="ghost"
                  size="xs"
                  onPress={() => {
                    open.set(false);
                    props.onClearAll?.();
                  }}
                >
                  {zh() ? "清空" : "Clear"}
                </V2Button>
              </If>
            </View>

            <Scroll style={{ maxHeight: 260 }} contentStyle={{ gap: 6 }}>
              <Each of={props.refs} key={(item) => item.id}>
                {(item) => (
                  <View
                    testID={`composer-comment-ref-item-${item().id}`}
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().surfaceSubtle,
                      padding: 8,
                      gap: 4,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.dense,
                            fontWeight: "600",
                            color: palette().ink,
                            numberOfLines: 1,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {artifactBasename(item().relativePath)}
                        </Text>
                        <MetaTag>{formatAnchorLabel(item().anchor, zh())}</MetaTag>
                        <If when={Boolean(item().reanchored)}>
                          <MetaTag tone="accent">{zh() ? "已自动跟进" : "Re-anchored"}</MetaTag>
                        </If>
                        <If when={Boolean(item().outdated)}>
                          <MetaTag>{zh() ? "已过期" : "Outdated"}</MetaTag>
                        </If>
                      </View>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 2, flexShrink: 0 }}>
                        <If when={Boolean(props.onJumpToComment)}>
                          <V2Button
                            testID={`composer-comment-ref-jump-${item().id}`}
                            variant="ghost"
                            size="xs"
                            onPress={() => {
                              open.set(false);
                              props.onJumpToComment?.(item());
                            }}
                          >
                            {zh() ? "定位" : "Locate"}
                          </V2Button>
                        </If>
                        <If when={Boolean(props.onRemove)}>
                          <V2Button
                            testID={`composer-comment-ref-remove-${item().id}`}
                            variant="ghost"
                            size="xs"
                            accessibilityLabel={zh() ? "移除批注引用" : "Remove comment ref"}
                            onPress={() => props.onRemove?.(item().id)}
                          >
                            ×
                          </V2Button>
                        </If>
                      </View>
                    </View>
                    <If when={Boolean(item().anchor.exact?.trim())}>
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.dense,
                          color: palette().inkSubtle,
                          fontFamily: "monospace",
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {`“${item().anchor.exact!.trim().replace(/\s+/g, " ")}”`}
                      </Text>
                    </If>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, lineHeight: 17 }}>
                      {item().body}
                    </Text>
                  </View>
                )}
              </Each>
            </Scroll>
          </View>
        </Popover>

        <If when={Boolean(props.onClearAll)}>
          <V2Button
            testID="composer-comment-ref-clear-x"
            variant="ghost"
            size="xs"
            height={24}
            accessibilityLabel={zh() ? "清空批注引用" : "Clear comment refs"}
            onPress={() => props.onClearAll?.()}
          >
            ×
          </V2Button>
        </If>
      </View>
    </If>
  );
}

export interface MessageCommentRefsStripProps {
  readonly refs?: readonly ArtifactCommentRef[];
  readonly onJumpToComment?: (ref: ArtifactCommentRef) => void;
  readonly testID?: string;
}

/**
 * Ultra-compact collapsible comment-ref strip for user message bubbles.
 * Never renders raw XML; collapses by default into a single summary toggle.
 */
export function MessageCommentRefsStrip(props: MessageCommentRefsStripProps) {
  const expanded = signal(false);
  const zh = () => language() === "zh";
  const refs = () => props.refs ?? [];

  const summaryText = () => {
    const list = refs();
    if (list.length === 0) return "";
    const files = [...new Set(list.map((r) => artifactBasename(r.relativePath)))];
    const fileLabel = files.length === 1 ? files[0]! : (zh() ? `${files.length} 个文件` : `${files.length} files`);
    const arrow = expanded() ? "▾" : "▸";
    return zh()
      ? `💬 附带 ${list.length} 条产物批注 · ${fileLabel} ${arrow}`
      : `💬 ${list.length} artifact ${list.length === 1 ? "comment" : "comments"} · ${fileLabel} ${arrow}`;
  };

  return (
    <If when={refs().length > 0}>
      <View testID={props.testID ?? "message-comment-refs-strip"} style={{ gap: 6, marginTop: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <V2Button
            testID="message-comment-refs-toggle"
            variant="secondary"
            size="xs"
            height={24}
            selected={expanded()}
            onPress={() => expanded.set(!expanded())}
          >
            {summaryText()}
          </V2Button>
        </View>

        <If when={expanded()}>
          <View
            testID="message-comment-refs-expanded"
            style={{
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: 8,
              gap: 6,
            }}
          >
            <Each of={refs()} key={(item) => item.id}>
              {(item) => (
                <View
                  testID={`message-comment-ref-row-${item().id}`}
                  style={{ gap: 2, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: palette().border }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink }}>
                        {artifactBasename(item().relativePath)}
                      </Text>
                      <MetaTag>{formatAnchorLabel(item().anchor, zh())}</MetaTag>
                      <If when={Boolean(item().reanchored)}>
                        <MetaTag tone="accent">{zh() ? "已自动跟进" : "Re-anchored"}</MetaTag>
                      </If>
                    </View>
                    <If when={Boolean(props.onJumpToComment)}>
                      <V2Button
                        testID={`message-comment-ref-jump-${item().id}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => props.onJumpToComment?.(item())}
                      >
                        {zh() ? "定位" : "Locate"}
                      </V2Button>
                    </If>
                  </View>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, lineHeight: 17 }}>
                    {item().body}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </If>
      </View>
    </If>
  );
}
