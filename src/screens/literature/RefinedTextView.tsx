import { Image, Scroll, signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { LiteratureAnnotation, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { EDITORIAL_MONO_FONT } from "../../theme/editorial-markdown";
import { ANNOTATION_COLOR_STYLE } from "./annotations";
import {
  buildStructuredRefinedBlocks,
  type PageFigureInput,
  type RefinedRenderBlock,
  type StructuredRefinedBlockInput,
} from "./refined-blocks";
import { lt } from "./strings";

export type RefinedFontSize = "sm" | "md" | "lg";

export interface RefinedTextViewProps {
  paper: LiteratureRecord;
  page: number;
  totalPages: number;
  text?: string;
  html?: string;
  blocks?: readonly StructuredRefinedBlockInput[];
  figures?: readonly PageFigureInput[];
  fontSize: RefinedFontSize;
  selectedText: string;
  annotations: readonly LiteratureAnnotation[];
  onSelectText: (text: string) => void;
  onSwitchToOriginal?: () => void;
  testID?: string;
}

const FONT_SCALE: Record<
  RefinedFontSize,
  { body: number; line: number; h1: number; h2: number; h3: number; code: number }
> = {
  sm: { body: 13, line: 22, h1: 18, h2: 15, h3: 14, code: 12 },
  md: { body: 15, line: 26, h1: 21, h2: 17, h3: 15, code: 13 },
  lg: { body: 17, line: 30, h1: 24, h2: 19, h3: 17, code: 14 },
};

/**
 * Paper Light reflowable academic reading view ("精排文本").
 * Renders structured headings, paragraphs, warm monospace code blocks, lists, captions,
 * and inline figure cards with zoom & original-layout jump controls.
 */
export function RefinedTextView(props: RefinedTextViewProps) {
  const expandedFigureId = signal<string | null>(null);
  const zh = () => language() === "zh";

  const blocks = (): RefinedRenderBlock[] =>
    buildStructuredRefinedBlocks({
      blocks: props.blocks,
      figures: props.figures,
      text: props.text,
      html: props.html,
      paper: props.paper,
      page: props.page,
    });

  const scale = () => FONT_SCALE[props.fontSize] ?? FONT_SCALE.md;
  const pageAnnotations = () => props.annotations.filter((a) => a.page === props.page);

  const matchingAnnotations = (blockText: string): LiteratureAnnotation[] => {
    const lower = blockText.toLowerCase();
    return pageAnnotations().filter((ann) => {
      const q = ann.quote.trim().toLowerCase();
      return q.length > 0 && (lower.includes(q) || q.includes(lower.slice(0, 48)));
    });
  };

  return (
    <View
      testID={props.testID ?? "lit-refined-view"}
      style={{
        flex: 1,
        minHeight: 0,
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      {/* Subtle Paper Light Reading Header */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          paddingHorizontal: 16,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
        }}
      >
        <Text
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
          }}
        >
          {lt("lit.refinedHint")}
        </Text>
        <MetaTag>
          {lt("lit.readerPageBadge", { page: props.page, total: Math.max(1, props.totalPages) })}
        </MetaTag>
      </View>

      <Scroll
        style={{ flex: 1, minWidth: 0 }}
        contentStyle={{
          paddingHorizontal: 28,
          paddingVertical: 22,
          gap: 14,
          alignItems: "center",
        }}
      >
        <View style={{ width: "100%", maxWidth: 720, gap: 12 }}>
          <If when={blocks().length === 0}>
            <Text
              testID="lit-refined-empty"
              style={{
                fontSize: TYPOGRAPHY.fontSize.sm,
                color: palette().inkSubtle,
                lineHeight: 22,
              }}
            >
              {lt("lit.refinedEmpty")}
            </Text>
          </If>

          <Each of={blocks()} key={(b) => b.id}>
            {(block, idx) => {
              const kind = () => block().kind;
              const matches = () => matchingAnnotations(block().text);
              const primaryAnn = () => matches()[0] ?? null;
              const isSelected = () =>
                props.selectedText.trim().length > 0 &&
                props.selectedText.trim() === block().text.trim();
              const colorStyle = () =>
                primaryAnn()
                  ? ANNOTATION_COLOR_STYLE[primaryAnn()!.color] ?? ANNOTATION_COLOR_STYLE.yellow
                  : null;
              const isFigureExpanded = () => expandedFigureId() === block().id;

              return (
                <View style={{ width: "100%", minWidth: 0 }}>
                  {/* Inline Figure Card */}
                  <If when={kind() === "figure" && Boolean(block().src)}>
                    <View
                      testID={`lit-refined-figure-${idx()}`}
                      style={{
                        width: "100%",
                        minWidth: 0,
                        borderRadius: RADIUS.overlay,
                        borderWidth: 1,
                        borderColor: palette().borderStrong,
                        backgroundColor: palette().canvas,
                        padding: 12,
                        gap: 10,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                        }}
                      >
                        <MetaTag tone="accent">{block().label ?? `Figure · p.${props.page}`}</MetaTag>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <V2Button
                            testID={`lit-refined-figure-zoom-${idx()}`}
                            variant="ghost"
                            size="xs"
                            onPress={() =>
                              expandedFigureId.set(isFigureExpanded() ? null : block().id)
                            }
                          >
                            {isFigureExpanded()
                              ? zh()
                                ? "收起原图"
                                : "Collapse"
                              : zh()
                                ? "放大查看"
                                : "Zoom"}
                          </V2Button>
                          <If when={Boolean(props.onSwitchToOriginal)}>
                            <V2Button
                              testID={`lit-refined-figure-original-${idx()}`}
                              variant="secondary"
                              size="xs"
                              onPress={props.onSwitchToOriginal}
                            >
                              {zh() ? "对照原排版" : "Original Layout"}
                            </V2Button>
                          </If>
                        </View>
                      </View>

                      <Image
                        testID={`lit-refined-figure-img-${idx()}`}
                        src={block().src ?? ""}
                        style={{
                          width: "100%",
                          height: isFigureExpanded() ? 520 : 280,
                          borderRadius: RADIUS.control,
                          backgroundColor: palette().surface,
                        }}
                      />

                      <If when={Boolean(block().caption)}>
                        <Text
                          style={{
                            width: "100%",
                            minWidth: 0,
                            fontSize: TYPOGRAPHY.fontSize.xs,
                            lineHeight: 18,
                            color: palette().inkMuted,
                          }}
                        >
                          {block().caption ?? ""}
                        </Text>
                      </If>
                    </View>
                  </If>

                  {/* Structured Text Block (heading / subheading / paragraph / code / list / caption) */}
                  <If when={kind() !== "figure"}>
                    <Button
                      testID={`lit-refined-para-${idx()}`}
                      onPress={() => props.onSelectText(block().text)}
                      style={{
                        width: "100%",
                        minWidth: 0,
                        alignItems: "stretch",
                        paddingHorizontal: kind() === "code" ? 14 : 12,
                        paddingVertical:
                          kind() === "code"
                            ? 10
                            : kind() === "paragraph" || kind() === "list"
                              ? 9
                              : 6,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: isSelected()
                          ? palette().info
                          : colorStyle()
                            ? colorStyle()!.border
                            : kind() === "code"
                              ? palette().border
                              : "transparent",
                        borderLeftWidth: colorStyle() || kind() === "code" || kind() === "caption" ? 3 : 1,
                        borderLeftColor: colorStyle()
                          ? colorStyle()!.border
                          : isSelected()
                            ? palette().info
                            : kind() === "code"
                              ? palette().info
                              : kind() === "caption"
                                ? palette().borderStrong
                                : "transparent",
                        backgroundColor: isSelected()
                          ? palette().surfaceHover
                          : primaryAnn()?.kind === "highlight" && colorStyle()
                            ? colorStyle()!.softBg
                            : kind() === "code"
                              ? palette().surfaceSubtle
                              : kind() === "caption"
                                ? palette().canvas
                                : "transparent",
                        gap: 6,
                      }}
                    >
                      <If when={kind() === "list" && Boolean(block().items?.length)}>
                        <View testID={`lit-refined-list-${idx()}`} style={{ width: "100%", minWidth: 0, gap: 6 }}>
                          <Each of={block().items ?? []} key={(_it, i) => `${block().id}-li-${i}`}>
                            {(item) => (
                              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, width: "100%", minWidth: 0 }}>
                                <Text style={{ fontSize: scale().body, lineHeight: scale().line, color: palette().info, fontWeight: "600" }}>
                                  •
                                </Text>
                                <Text
                                  style={{
                                    flex: 1,
                                    minWidth: 0,
                                    fontSize: scale().body,
                                    lineHeight: scale().line,
                                    color: palette().ink,
                                  }}
                                >
                                  {item()}
                                </Text>
                              </View>
                            )}
                          </Each>
                        </View>
                      </If>

                      <If when={kind() !== "list" || !block().items?.length}>
                        <Text
                          testID={kind() === "code" ? `lit-refined-code-${idx()}` : kind() === "caption" ? `lit-refined-caption-${idx()}` : undefined}
                          style={{
                            width: "100%",
                            minWidth: 0,
                            fontFamily: kind() === "code" ? EDITORIAL_MONO_FONT : undefined,
                            fontSize:
                              kind() === "heading"
                                ? block().level === 3
                                  ? scale().h3
                                  : block().level === 2
                                    ? scale().h2
                                    : scale().h1
                                : kind() === "subheading"
                                  ? scale().h2
                                  : kind() === "code"
                                    ? scale().code
                                    : kind() === "caption"
                                      ? Math.max(12, scale().body - 2)
                                      : scale().body,
                            lineHeight:
                              kind() === "heading"
                                ? (block().level === 2 ? scale().h2 : scale().h1) + 8
                                : kind() === "subheading"
                                  ? scale().h2 + 8
                                  : kind() === "code"
                                    ? scale().code + 8
                                    : kind() === "caption"
                                      ? scale().line - 4
                                      : scale().line,
                            fontWeight:
                              kind() === "heading"
                                ? "700"
                                : kind() === "subheading"
                                  ? "600"
                                  : kind() === "caption"
                                    ? "500"
                                    : "400",
                            color: kind() === "caption" ? palette().inkMuted : palette().ink,
                            textDecorationLine:
                              primaryAnn()?.kind === "underline" ? "underline" : undefined,
                          }}
                        >
                          {block().text}
                        </Text>
                      </If>

                      <If when={matches().length > 0}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                          <Each of={matches()} key={(a) => a.id}>
                            {(ann) => (
                              <MetaTag tone="accent">
                                {ann().note?.trim()
                                  ? `¶ ${ann().note!.trim().slice(0, 40)}`
                                  : ann().kind === "underline"
                                    ? lt("lit.annKindUnderline")
                                    : ann().kind === "bookmark"
                                      ? lt("lit.annKindBookmark")
                                      : lt("lit.annKindHighlight")}
                              </MetaTag>
                            )}
                          </Each>
                        </View>
                      </If>
                    </Button>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}
