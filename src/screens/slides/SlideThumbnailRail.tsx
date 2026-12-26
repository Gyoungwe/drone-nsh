import { Image, Scroll, Text, View } from "nsh";
import type { SlidePageSummary } from "../../client/protocol.generated";
import { PressableRow } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export interface SlideThumbnailRailProps {
  readonly slides: readonly SlidePageSummary[];
  readonly currentIndex: number;
  readonly thumbnails: Readonly<Record<number, string | null>>;
  readonly compact?: boolean;
  readonly onSelectSlide: (index: number) => void;
  readonly testID?: string;
}

function padIndex(index: number): string {
  return String(index).padStart(2, "0");
}

/**
 * State C left thumbnail rail (204px) or narrow-viewport horizontal filmstrip (<1080px).
 * Strictly ZERO `<WebView>` instances: renders PNG thumbnails when available, or
 * Warm Alabaster 16:9 paper mini info cards with mono index + title + stage dot.
 */
export function SlideThumbnailRail(props: SlideThumbnailRailProps) {
  const isCompact = () => Boolean(props.compact);

  const renderCard = (slide: () => SlidePageSummary) => {
    const selected = () => props.currentIndex === slide().index;
    const thumbUrl = () => props.thumbnails[slide().index] ?? null;
    const statusColor = () => (slide().stage === "final" ? palette().ok : palette().warn);

    return (
      <PressableRow
        testID={`slide-thumb-${slide().index}`}
        selected={selected()}
        accessibilityLabel={`${padIndex(slide().index)} ${slide().title}`}
        onPress={() => props.onSelectSlide(slide().index)}
        style={{
          position: "relative",
          padding: 6,
          paddingLeft: isCompact() ? 6 : 10,
          borderRadius: RADIUS.control,
          backgroundColor: selected() ? palette().surfaceHover : "transparent",
          width: isCompact() ? 148 : "100%",
          flexShrink: 0,
        }}
      >
        <If when={selected()}>
          <View
            testID={`slide-thumb-indicator-${slide().index}`}
            style={
              isCompact()
                ? {
                    position: "absolute",
                    left: 8,
                    right: 8,
                    bottom: 0,
                    height: 3,
                    borderRadius: RADIUS.pill,
                    backgroundColor: palette().primary,
                  }
                : {
                    position: "absolute",
                    left: 0,
                    top: 8,
                    bottom: 8,
                    width: 3,
                    borderRadius: RADIUS.pill,
                    backgroundColor: palette().primary,
                  }
            }
          />
        </If>

        <View style={{ width: "100%", gap: SPACE.xs }}>
          <View
            style={{
              width: "100%",
              height: isCompact() ? 56 : 96,
              borderRadius: RADIUS.tag,
              backgroundColor: palette().canvas,
              borderWidth: 1,
              borderColor: selected() ? palette().primary : palette().border,
              overflow: "hidden",
              padding: thumbUrl() ? 0 : 8,
              justifyContent: "space-between",
            }}
          >
            <If
              when={Boolean(thumbUrl())}
              else={
                <View style={{ flex: 1, justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.lg,
                        fontFamily: "monospace",
                        fontWeight: "600",
                        color: selected() ? palette().primary : palette().inkSubtle,
                      }}
                    >
                      {padIndex(slide().index)}
                    </Text>
                    <View
                      style={{
                        width: 6,
                        height: 6,
                        borderRadius: RADIUS.pill,
                        backgroundColor: statusColor(),
                      }}
                    />
                  </View>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      color: palette().ink,
                      fontWeight: selected() ? "600" : "400",
                      numberOfLines: 2,
                    }}
                  >
                    {slide().title}
                  </Text>
                </View>
              }
            >
              <Image
                testID={`slide-thumb-img-${slide().index}`}
                src={thumbUrl() ?? ""}
                style={{ width: "100%", height: "100%", objectFit: "contain" }}
              />
            </If>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, paddingHorizontal: 2 }}>
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: selected() ? palette().ink : palette().inkMuted,
                fontWeight: selected() ? "600" : "400",
                numberOfLines: 1,
              }}
            >
              {`${padIndex(slide().index)} ${slide().title}`}
            </Text>
            <View
              style={{
                width: 5,
                height: 5,
                borderRadius: RADIUS.pill,
                backgroundColor: statusColor(),
                flexShrink: 0,
              }}
            />
          </View>
        </View>
      </PressableRow>
    );
  };

  return (
    <View
      testID={props.testID ?? "slide-thumbnail-rail"}
      style={
        isCompact()
          ? {
              width: "100%",
              height: 104,
              flexShrink: 0,
              backgroundColor: palette().surface,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              paddingVertical: SPACE.xs,
            }
          : {
              width: 204,
              flexShrink: 0,
              backgroundColor: palette().surface,
              borderRightWidth: 1,
              borderRightColor: palette().border,
              minHeight: 0,
            }
      }
    >
      <Scroll
        horizontal={isCompact()}
        style={{ flex: 1 }}
        contentStyle={
          isCompact()
            ? { flexDirection: "row", alignItems: "center", paddingHorizontal: 10, gap: 8 }
            : { paddingHorizontal: 8, paddingVertical: 10, gap: 6 }
        }
      >
        <Each of={props.slides} key={(s) => `${s.index}:${s.id}`}>
          {(slide) => renderCard(slide)}
        </Each>
      </Scroll>

      <If when={!isCompact()}>
        <View
          style={{
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text testID="slide-rail-count" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {st("stage.slideCount", { count: props.slides.length })}
          </Text>
        </View>
      </If>
    </View>
  );
}
