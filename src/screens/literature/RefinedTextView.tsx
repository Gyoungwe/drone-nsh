import { Image, Scroll, signal, Text, View } from "nsh";
import type { LiteratureAnnotation, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  EDITORIAL_MONO_FONT,
  editorialSansFont,
  editorialSerifFont,
} from "../../theme/editorial-markdown";
import { ANNOTATION_COLOR_STYLE } from "./annotations";
import {
  ReaderTypographyPopover,
  readerTypographyPrefs,
  resolveReaderTypographyMetrics,
} from "./ReaderTypographyPopover";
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

/**
 * Paper Light reflowable academic reading view ("精排文本").
 * Centered golden reading measure (680/720px), aligned editorial serif prose,
 * minimalist `Aa` typography popover, continuous paper flow (zero per-paragraph boxes),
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

  const metrics = () => resolveReaderTypographyMetrics(readerTypographyPrefs());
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
        borderColor: palette().border,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      {/* Subtle Paper Light Reading Header + Aa Typography Popover */}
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
            fontFamily: editorialSansFont(),
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
          }}
        >
          {lt("lit.refinedHint")}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text
            style={{
              fontFamily: editorialSansFont(),
              fontSize: TYPOGRAPHY.fontSize.xs,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {lt("lit.readerPageBadge", { page: props.page, total: Math.max(1, props.totalPages) })}
          </Text>
          <ReaderTypographyPopover testID="lit-refined-typography-popover" />
        </View>
      </View>

      <Scroll
        style={{ flex: 1, minWidth: 0 }}
        contentStyle={{
          paddingHorizontal: 28,
          paddingVertical: 24,
          alignItems: "center",
        }}
      >
        <View
          testID="lit-refined-reading-column"
          style={{ width: "100%", maxWidth: metrics().maxWidth, gap: metrics().paragraphGap }}
        >
          <If when={blocks().length === 0}>
            <Text
              testID="lit-refined-empty"
              style={{
                fontFamily: editorialSerifFont(),
                fontSize: metrics().bodySize,
                color: palette().inkSubtle,
                lineHeight: metrics().bodyLineHeight,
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
              const hasLeftRule = () =>
                Boolean(colorStyle()) || isSelected() || kind() === "code" || kind() === "caption";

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
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                        padding: 12,
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                        <MetaTag tone="accent">{block().label ?? `Figure · p.${props.page}`}</MetaTag>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <V2Button
                            testID={`lit-refined-figure-zoom-${idx()}`}
                            variant="ghost"
                            size="xs"
                            onPress={() => expandedFigureId.set(isFigureExpanded() ? null : block().id)}
                          >
                            {isFigureExpanded() ? (zh() ? "收起原图" : "Collapse") : (zh() ? "放大查看" : "Zoom")}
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
                            fontFamily: editorialSansFont(),
                            fontSize: TYPOGRAPHY.fontSize.xs,
                            lineHeight: metrics().metaLineHeight,
                            color: palette().inkMuted,
                          }}
                        >
                          {block().caption ?? ""}
                        </Text>
                      </If>
                    </View>
                  </If>

                  {/* Continuous Paper-Flow Text Block (zero outer border boxes on prose) */}
                  <If when={kind() !== "figure"}>
                    <View
                      role="button"
                      testID={`lit-refined-para-${idx()}`}
                      onPress={() => props.onSelectText(block().text)}
                      style={{
                        width: "100%",
                        minWidth: 0,
                        paddingLeft: hasLeftRule() ? 12 : 0,
                        paddingRight: kind() === "code" ? 12 : 0,
                        paddingVertical: kind() === "code" ? 10 : hasLeftRule() ? 4 : 0,
                        marginTop: kind() === "heading" || kind() === "subheading" ? 10 : 0,
                        borderRadius: kind() === "code" ? RADIUS.control : RADIUS.none,
                        borderLeftWidth: hasLeftRule() ? 3 : 0,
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
                              : "transparent",
                        gap: 6,
                      }}
                    >
                      <If when={kind() === "list" && Boolean(block().items?.length)}>
                        <View testID={`lit-refined-list-${idx()}`} style={{ width: "100%", minWidth: 0, gap: 6 }}>
                          <Each of={block().items ?? []} key={(_it, i) => `${block().id}-li-${i}`}>
                            {(item) => (
                              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, width: "100%", minWidth: 0 }}>
                                <Text style={{ fontFamily: editorialSerifFont(), fontSize: metrics().bodySize, lineHeight: metrics().bodyLineHeight, color: palette().inkSubtle, fontWeight: "600" }}>
                                  •
                                </Text>
                                <Text style={{ flex: 1, minWidth: 0, fontFamily: editorialSerifFont(), fontSize: metrics().bodySize, lineHeight: metrics().bodyLineHeight, color: palette().ink }}>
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
                            fontFamily:
                              kind() === "code"
                                ? EDITORIAL_MONO_FONT
                                : kind() === "caption"
                                  ? editorialSansFont()
                                  : editorialSerifFont(),
                            fontSize:
                              kind() === "heading"
                                ? block().level === 3
                                  ? metrics().sectionSize
                                  : block().level === 2
                                    ? metrics().sectionSize + 2
                                    : metrics().titleSize
                                : kind() === "subheading"
                                  ? metrics().sectionSize
                                  : kind() === "code"
                                    ? metrics().codeSize
                                    : kind() === "caption"
                                      ? metrics().metaSize
                                      : metrics().bodySize,
                            lineHeight:
                              kind() === "heading"
                                ? block().level === 1
                                  ? metrics().titleLineHeight
                                  : metrics().sectionLineHeight + 2
                                : kind() === "subheading"
                                  ? metrics().sectionLineHeight
                                  : kind() === "code"
                                    ? metrics().codeLineHeight
                                    : kind() === "caption"
                                      ? metrics().metaLineHeight
                                      : metrics().bodyLineHeight,
                            fontWeight:
                              kind() === "heading" || kind() === "subheading"
                                ? "600"
                                : kind() === "caption"
                                  ? "500"
                                  : "400",
                            color: kind() === "caption" ? palette().inkMuted : palette().ink,
                            textDecorationLine: primaryAnn()?.kind === "underline" ? "underline" : undefined,
                          }}
                        >
                          {block().text}
                        </Text>
                      </If>

                      <If when={matches().length > 0}>
                        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                          <Each of={matches()} key={(a) => a.id}>
                            {(ann) => (
                              <Text style={{ fontFamily: editorialSansFont(), fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                                {ann().note?.trim()
                                  ? `¶ ${ann().note!.trim().slice(0, 48)}`
                                  : ann().kind === "underline"
                                    ? lt("lit.annKindUnderline")
                                    : ann().kind === "bookmark"
                                      ? lt("lit.annKindBookmark")
                                      : lt("lit.annKindHighlight")}
                              </Text>
                            )}
                          </Each>
                        </View>
                      </If>
                    </View>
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
