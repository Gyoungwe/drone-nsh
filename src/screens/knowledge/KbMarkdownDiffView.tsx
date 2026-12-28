import { computed, Scroll, Text, View } from "nsh";
import type { TextViewStyles } from "nsh/base";
import { InlineBanner, UiIcon, V2Button } from "../../primitives";
import { createEditorialMarkdownStyles, palette, RADIUS, SPACE, TYPOGRAPHY, type SemanticPalette } from "../../theme";
import { MarkdownBody } from "../conversation/MarkdownBody";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "../ops/doc-preview";
import {
  buildMarkdownDiffModel,
  type MarkdownDiffBlock,
  type MarkdownDiffModel,
} from "./kb-diff-markdown-model";
import { kt } from "./strings";

export interface KbMarkdownDiffViewProps {
  readonly before: string;
  readonly after: string;
  /** Optional precomputed model to avoid recomputing when parent already derived it. */
  readonly model?: MarkdownDiffModel;
  /** Callback to switch to the raw unified diff view (shown in truncation banner). */
  readonly onSwitchToRaw?: () => void;
  /** When true, renders inline without its own Scroll container (for stacked cards). */
  readonly embedded?: boolean;
  readonly testID?: string;
}

function createDiffMarkdownStyles(p: SemanticPalette, kind: "context" | "added" | "removed"): TextViewStyles {
  const base = createEditorialMarkdownStyles(p);
  const compactRoot = {
    ...base.root,
    gap: SPACE.sm,
  };
  const compactParagraph = {
    ...base.paragraph,
    marginBottom: SPACE.xs,
  };
  if (kind !== "removed") {
    return {
      ...base,
      root: compactRoot,
      paragraph: compactParagraph,
    };
  }
  return {
    ...base,
    root: {
      ...compactRoot,
      color: p.inkMuted,
    },
    paragraph: {
      ...compactParagraph,
      color: p.inkMuted,
      textDecorationLine: "line-through",
    },
    listItemContent: {
      ...base.listItemContent,
      color: p.inkMuted,
      textDecorationLine: "line-through",
    },
    heading1: { ...base.heading1, color: p.inkMuted, textDecorationLine: "line-through" },
    heading2: { ...base.heading2, color: p.inkMuted, textDecorationLine: "line-through" },
    heading3: { ...base.heading3, color: p.inkMuted, textDecorationLine: "line-through" },
    heading4: { ...base.heading4, color: p.inkMuted, textDecorationLine: "line-through" },
  };
}

function blockContainerStyle(p: SemanticPalette, kind: MarkdownDiffBlock["kind"]) {
  if (kind === "added") {
    return {
      backgroundColor: p.okSurface,
      borderLeftWidth: 2,
      borderLeftColor: p.ok,
      borderRadius: RADIUS.tag,
      paddingHorizontal: SPACE.md,
      paddingVertical: SPACE.sm,
      minWidth: 0,
      maxWidth: "100%" as const,
    };
  }
  if (kind === "removed") {
    return {
      backgroundColor: p.destructiveSurface,
      borderLeftWidth: 2,
      borderLeftColor: p.destructive,
      borderRadius: RADIUS.tag,
      paddingHorizontal: SPACE.md,
      paddingVertical: SPACE.sm,
      minWidth: 0,
      maxWidth: "100%" as const,
    };
  }
  return {
    backgroundColor: "transparent",
    paddingHorizontal: SPACE.md,
    paddingVertical: SPACE.xs,
    opacity: 0.88,
    minWidth: 0,
    maxWidth: "100%" as const,
  };
}

/**
 * Rich Markdown diff renderer for Knowledge Base proposals and note previews.
 * Renders semantic added/removed/context Markdown blocks using Warm Alabaster paper-and-ink tokens.
 */
export function KbMarkdownDiffView(props: KbMarkdownDiffViewProps) {
  const model = computed<MarkdownDiffModel>(
    () => props.model ?? buildMarkdownDiffModel(props.before, props.after),
  );

  const renderBlocks = () => (
    <View style={{ width: "100%", gap: SPACE.sm, minWidth: 0, maxWidth: "100%" }}>
      <If when={model().truncated}>
        <InlineBanner
          testID="diff-rendered-truncated-banner"
          tone="warn"
          title={kt("kb.diffTruncatedTitle")}
          actions={
            props.onSwitchToRaw ? (
              <V2Button
                testID="diff-switch-to-raw-btn"
                size="xs"
                variant="secondary"
                onPress={props.onSwitchToRaw}
              >
                {kt("kb.diffSwitchToRaw")}
              </V2Button>
            ) : undefined
          }
        >
          {kt("kb.diffTruncatedHint")}
        </InlineBanner>
      </If>

      <If when={model().isNewDocument && model().blocks.length > 0}>
        <View
          testID="diff-new-doc-badge"
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: SPACE.xs,
            paddingHorizontal: SPACE.xs,
          }}
        >
          <UiIcon name="plus" size={12} color={palette().ok} strokeWidth={1.8} />
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: palette().ok,
            }}
          >
            {kt("kb.diffNewDocument")}
          </Text>
        </View>
      </If>

      <If when={!model().truncated && model().hasChanges && model().blocks.length === 0}>
        <View
          testID="diff-rendered-whitespace-only"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: SPACE.sm,
            padding: SPACE.md,
          }}
        >
          <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {kt("kb.diffWhitespaceOnly")}
          </Text>
          <If when={Boolean(props.onSwitchToRaw)}>
            <V2Button
              testID="diff-whitespace-switch-raw-btn"
              size="xs"
              variant="secondary"
              onPress={props.onSwitchToRaw}
            >
              {kt("kb.diffSwitchToRaw")}
            </V2Button>
          </If>
        </View>
      </If>

      <Each of={model().blocks} key={(block) => block.id}>
        {(block) => {
          const kind = () => block().kind;
          return (
            <If
              when={kind() === "hunk"}
              else={
                <View
                  testID={`diff-md-block-${block().kind}`}
                  style={blockContainerStyle(palette(), kind())}
                >
                  <MarkdownBody
                    markdown={sanitizeBotDocPreviewMarkdown(block().markdown)}
                    selectable={true}
                    options={{ html: false, images: false, math: true, alerts: true, links: true }}
                    links="report"
                    onLinkPress={(e) => openSafePreviewLink(e.url)}
                    renderImage={(img) => (
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                        {img.alt?.trim() ? `[image: ${img.alt.trim()}]` : "[image]"}
                      </Text>
                    )}
                    styles={createDiffMarkdownStyles(
                      palette(),
                      kind() === "added" ? "added" : kind() === "removed" ? "removed" : "context",
                    )}
                  />
                </View>
              }
            >
              <View
                testID="diff-md-hunk-divider"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.sm,
                  paddingVertical: SPACE.xs,
                }}
              >
                <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: SPACE.xs,
                    paddingHorizontal: SPACE.sm,
                    paddingVertical: SPACE.xxs,
                    borderRadius: RADIUS.tag,
                    backgroundColor: palette().surfaceSubtle,
                  }}
                >
                  <UiIcon name="file-text" size={11} color={palette().inkSubtle} strokeWidth={1.6} />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      fontWeight: "500",
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      color: palette().inkSubtle,
                    }}
                  >
                    {block().hunkLabel
                      ? `${kt("kb.diffHunkLabel")} · ${block().hunkLabel}`
                      : kt("kb.diffHunkLabel")}
                  </Text>
                </View>
                <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
              </View>
            </If>
          );
        }}
      </Each>
    </View>
  );

  return (
    <If
      when={!props.embedded}
      else={
        <View testID={props.testID ?? "diff-rendered-body"} style={{ minWidth: 0, maxWidth: "100%" }}>
          {renderBlocks()}
        </View>
      }
    >
      <Scroll
        testID={props.testID ?? "diff-rendered-scroll"}
        style={{
          flex: 1,
          width: "100%",
          minWidth: 0,
          minHeight: 220,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
        }}
        contentStyle={{ width: "100%", minWidth: 0, padding: SPACE.md, gap: SPACE.sm }}
      >
        {renderBlocks()}
      </Scroll>
    </If>
  );
}
