import { Scroll, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { LiteratureAnnotation, LiteratureRecord } from "../../client";
import { MetaTag } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { ANNOTATION_COLOR_STYLE, parseRefinedBlocks } from "./annotations";
import { lt } from "./strings";

export type RefinedFontSize = "sm" | "md" | "lg";

export interface RefinedTextViewProps {
  paper: LiteratureRecord;
  page: number;
  totalPages: number;
  text?: string;
  html?: string;
  fontSize: RefinedFontSize;
  selectedText: string;
  annotations: readonly LiteratureAnnotation[];
  onSelectText: (text: string) => void;
  testID?: string;
}

const FONT_SCALE: Record<RefinedFontSize, { body: number; line: number; h1: number; h2: number }> = {
  sm: { body: 13, line: 22, h1: 17, h2: 14 },
  md: { body: 15, line: 26, h1: 20, h2: 16 },
  lg: { body: 17, line: 30, h1: 23, h2: 18 },
};

/**
 * Paper Light reflowable academic reading view ("精排文本").
 * Eliminates double-column zoom friction and lets readers click any paragraph
 * to highlight, underline, annotate, or translate in one tap.
 */
export function RefinedTextView(props: RefinedTextViewProps) {
  const blocks = () => parseRefinedBlocks(props.text, props.html, props.paper, props.page);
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
        style={{ flex: 1 }}
        contentStyle={{
          paddingHorizontal: 28,
          paddingVertical: 22,
          gap: 14,
          alignItems: "center",
        }}
      >
        <View style={{ width: "100%", maxWidth: 700, gap: 14 }}>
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
              const matches = () => matchingAnnotations(block().text);
              const primaryAnn = () => matches()[0] ?? null;
              const isSelected = () =>
                props.selectedText.trim().length > 0 &&
                props.selectedText.trim() === block().text.trim();
              const colorStyle = () =>
                primaryAnn()
                  ? ANNOTATION_COLOR_STYLE[primaryAnn()!.color] ?? ANNOTATION_COLOR_STYLE.yellow
                  : null;

              return (
                <Button
                  testID={`lit-refined-para-${idx()}`}
                  onPress={() => props.onSelectText(block().text)}
                  style={{
                    alignItems: "stretch",
                    paddingHorizontal: 14,
                    paddingVertical: block().kind === "paragraph" ? 10 : 6,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: isSelected()
                      ? palette().info
                      : colorStyle()
                        ? colorStyle()!.border
                        : "transparent",
                    borderLeftWidth: colorStyle() ? 3 : 1,
                    borderLeftColor: colorStyle()
                      ? colorStyle()!.border
                      : isSelected()
                        ? palette().info
                        : "transparent",
                    backgroundColor: isSelected()
                      ? palette().surfaceHover
                      : primaryAnn()?.kind === "highlight" && colorStyle()
                        ? colorStyle()!.softBg
                        : "transparent",
                    gap: 6,
                  }}
                >
                  <Text
                    style={{
                      fontSize:
                        block().kind === "heading"
                          ? scale().h1
                          : block().kind === "subheading"
                            ? scale().h2
                            : scale().body,
                      lineHeight:
                        block().kind === "heading"
                          ? scale().h1 + 8
                          : block().kind === "subheading"
                            ? scale().h2 + 8
                            : scale().line,
                      fontWeight:
                        block().kind === "heading"
                          ? "700"
                          : block().kind === "subheading"
                            ? "600"
                            : "400",
                      color: palette().ink,
                      textDecorationLine:
                        primaryAnn()?.kind === "underline" ? "underline" : undefined,
                    }}
                  >
                    {block().text}
                  </Text>

                  <If when={matches().length > 0}>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 2 }}>
                      <Each of={matches()} key={(a) => a.id}>
                        {(ann) => (
                          <MetaTag tone="accent">
                            {ann().note?.trim()
                              ? `✎ ${ann().note!.trim().slice(0, 40)}`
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
              );
            }}
          </Each>
        </View>
      </Scroll>
    </View>
  );
}
