import { Text, View } from "nsh";
import { artifactBasename } from "../../app/artifact-comments-store";
import type { ArtifactCommentAnchor, ArtifactCommentRef } from "../../client";
import { language } from "../../i18n";
import { LabelTooltip, PressableRow, UiIcon, type UiIconName } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export interface CommentRefChipProps {
  readonly refs: readonly ArtifactCommentRef[];
  readonly onRemove?: (id: string) => void;
  readonly onClearAll?: () => void;
  readonly onJumpToComment?: (ref: ArtifactCommentRef) => void;
}

/** Picks a compact vector icon for an Antigravity-style numbered comment or quote citation chip. */
export function commentChipIconName(anchor: ArtifactCommentAnchor): UiIconName {
  return anchor.kind === "image_pin" || anchor.kind === "image_region" || anchor.kind === "image"
    ? "map-pin"
    : "message-square";
}

/**
 * Formats a concise, path-free tooltip for a numbered citation chip (`批注 1 · fig.png：body` or `引用 1 · notes.md · L3：excerpt`).
 * Strictly strips all directory segments so no `/Users/...` or `C:\...` path ever leaks to UI.
 */
export function formatCommentChipTooltip(
  ref: ArtifactCommentRef,
  index: number,
  zh = language() === "zh",
): string {
  const shortName = artifactBasename(ref.relativePath).replace(/^\/+/, "");
  const cleanBody = ref.body.trim().replace(/\s+/g, " ");
  const snippet = cleanBody.length > 48 ? `${cleanBody.slice(0, 47)}…` : cleanBody;
  const isQuote = ref.id.startsWith("quote-");
  const prefix = isQuote ? (zh ? `引用 ${index}` : `Quote ${index}`) : (zh ? `批注 ${index}` : `Note ${index}`);
  const lineTag =
    isQuote && ref.anchor.startLine != null
      ? ref.anchor.endLine != null && ref.anchor.endLine !== ref.anchor.startLine
        ? ` · L${ref.anchor.startLine}–L${ref.anchor.endLine}`
        : ` · L${ref.anchor.startLine}`
      : "";
  if (shortName) {
    return zh ? `${prefix} · ${shortName}${lineTag}：${snippet}` : `${prefix} · ${shortName}${lineTag}: ${snippet}`;
  }
  return zh ? `${prefix}${lineTag}：${snippet}` : `${prefix}${lineTag}: ${snippet}`;
}

/**
 * Antigravity-style minimal numbered hyperlink citation chips inside the conversation composer.
 * Auto-populated as draft comments are saved; renders zero absolute paths and jumps directly
 * to the referenced artifact & anchor on click, with a compact inline `×` remove button.
 */
export function CommentRefChip(props: CommentRefChipProps) {
  const zh = () => language() === "zh";

  return (
    <If when={props.refs.length > 0}>
      <View
        testID="composer-comment-ref-chip"
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4 }}
      >
        <Each of={props.refs} key={(item) => item.id}>
          {(item, idx) => (
            <View
              testID={`composer-comment-ref-item-${item().id}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                height: 22,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().chips.paper.bg,
                paddingLeft: SPACE.smOptical,
                paddingRight: props.onRemove ? SPACE.xs : SPACE.sm,
                gap: SPACE.xxs,
              }}
            >
              <PressableRow
                testID={`composer-comment-ref-jump-${item().id}`}
                radius={RADIUS.pill}
                tooltip={<LabelTooltip label={formatCommentChipTooltip(item(), idx() + 1, zh())} />}
                accessibilityLabel={formatCommentChipTooltip(item(), idx() + 1, zh())}
                onPress={() => props.onJumpToComment?.(item())}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.xs,
                  paddingRight: SPACE.xxs,
                }}
              >
                <UiIcon
                  name={commentChipIconName(item().anchor)}
                  size={11}
                  color={palette().accent}
                  strokeWidth={1.9}
                />
                <Text
                  testID={`composer-comment-ref-num-${item().id}`}
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontWeight: "700",
                    color: palette().chips.paper.fg,
                    textDecorationLine: "underline",
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {String(idx() + 1)}
                </Text>
              </PressableRow>

              <If when={Boolean(props.onRemove)}>
                <PressableRow
                  testID={`composer-comment-ref-remove-${item().id}`}
                  radius={RADIUS.pill}
                  accessibilityLabel={zh() ? "移除批注引用" : "Remove comment ref"}
                  onPress={() => props.onRemove?.(item().id)}
                  style={{
                    width: 16,
                    height: 16,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.9} />
                </PressableRow>
              </If>
            </View>
          )}
        </Each>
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
 * Antigravity-style inline numbered hyperlink citation chips inside sent user message bubbles.
 * Zero absolute paths; clicking any numbered badge immediately opens the artifact and focuses the anchor.
 */
export function MessageCommentRefsStrip(props: MessageCommentRefsStripProps) {
  const zh = () => language() === "zh";
  const refs = () => props.refs ?? [];

  return (
    <If when={refs().length > 0}>
      <View
        testID={props.testID ?? "message-comment-refs-strip"}
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, marginTop: 4 }}
      >
        <Each of={refs()} key={(item) => item.id}>
          {(item, idx) => (
            <PressableRow
              testID={`message-comment-ref-jump-${item().id}`}
              radius={RADIUS.pill}
              tooltip={<LabelTooltip label={formatCommentChipTooltip(item(), idx() + 1, zh())} />}
              accessibilityLabel={formatCommentChipTooltip(item(), idx() + 1, zh())}
              onPress={() => props.onJumpToComment?.(item())}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.xs,
                height: 22,
                paddingHorizontal: SPACE.sm,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: palette().borderStrong,
                backgroundColor: palette().chips.paper.bg,
              }}
            >
              <UiIcon
                name={commentChipIconName(item().anchor)}
                size={11}
                color={palette().accent}
                strokeWidth={1.9}
              />
              <Text
                testID={`message-comment-ref-num-${item().id}`}
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontWeight: "700",
                  color: palette().chips.paper.fg,
                  textDecorationLine: "underline",
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {String(idx() + 1)}
              </Text>
            </PressableRow>
          )}
        </Each>
      </View>
    </If>
  );
}
