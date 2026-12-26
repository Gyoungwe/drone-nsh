import { Image, Scroll, Text, View } from "nsh";
import type { SlidePageSummary } from "../../client/protocol.generated";
import { PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export interface SlideThumbnailRailProps {
  readonly slides: readonly SlidePageSummary[];
  readonly currentIndex: number;
  readonly thumbnails: Readonly<Record<number, string | null>>;
  readonly compact?: boolean;
  readonly editMode?: boolean;
  readonly busy?: boolean;
  readonly lockedSlideIds?: Readonly<Record<string, boolean>>;
  readonly onSelectSlide: (index: number) => void;
  readonly onMoveSlide?: (index: number, direction: "up" | "down") => void;
  readonly onDuplicateSlide?: (index: number) => void;
  readonly onDeleteSlide?: (index: number) => void;
  readonly onToggleLockSlide?: (index: number, nextLocked: boolean) => void;
  readonly onInsertBlankSlide?: () => void;
  readonly testID?: string;
}

function padIndex(index: number): string {
  return String(index).padStart(2, "0");
}

/**
 * State C left thumbnail rail (204px) or narrow-viewport horizontal filmstrip (<1080px).
 * Strictly ZERO `<WebView>` instances: renders PNG thumbnails or paper mini cards,
 * plus Direct Edit page management actions and AI-overwrite lock badges.
 */
export function SlideThumbnailRail(props: SlideThumbnailRailProps) {
  const isCompact = () => Boolean(props.compact);
  const isLocked = (slideId: string) => Boolean(props.lockedSlideIds?.[slideId]);
  const activeSlide = () => props.slides.find((s) => s.index === props.currentIndex) ?? null;
  const activePos = () => props.slides.findIndex((s) => s.index === props.currentIndex);

  const renderCard = (slide: () => SlidePageSummary) => {
    const selected = () => props.currentIndex === slide().index;
    const thumbUrl = () => props.thumbnails[slide().index] ?? null;
    const statusColor = () => (slide().stage === "final" ? palette().ok : palette().warn);
    const locked = () => isLocked(slide().id);
    const pos = () => props.slides.findIndex((s) => s.index === slide().index);
    const canMoveUp = () => pos() > 0;
    const canMoveDown = () => pos() >= 0 && pos() < props.slides.length - 1;

    return (
      <View style={{ width: isCompact() ? 148 : "100%", flexShrink: 0, gap: SPACE.xxs }}>
        <PressableRow
          testID={`slide-thumb-${slide().index}`}
          selected={selected()}
          accessibilityLabel={`${padIndex(slide().index)} ${slide().title}`}
          onPress={() => props.onSelectSlide(slide().index)}
          style={{
            position: "relative",
            padding: SPACE.smOptical,
            paddingLeft: isCompact() ? SPACE.smOptical : SPACE.mdOptical,
            borderRadius: RADIUS.control,
            backgroundColor: selected() ? palette().surfaceHover : "transparent",
            width: "100%",
          }}
        >
          <If when={selected()}>
            <View
              testID={`slide-thumb-indicator-${slide().index}`}
              style={
                isCompact()
                  ? {
                      position: "absolute",
                      left: SPACE.sm,
                      right: SPACE.sm,
                      bottom: SPACE.none,
                      height: SPACE.xs,
                      borderRadius: RADIUS.pill,
                      backgroundColor: palette().primary,
                    }
                  : {
                      position: "absolute",
                      left: SPACE.none,
                      top: SPACE.sm,
                      bottom: SPACE.sm,
                      width: SPACE.xs,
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
                padding: thumbUrl() ? SPACE.none : SPACE.sm,
                justifyContent: "space-between",
                position: "relative",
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
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
                      >
                        {padIndex(slide().index)}
                      </Text>
                      <View
                        style={{
                          width: SPACE.smOptical,
                          height: SPACE.smOptical,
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

              <If when={locked()}>
                <View
                  testID={`slide-thumb-lock-badge-${slide().index}`}
                  style={{
                    position: "absolute",
                    top: SPACE.xs,
                    right: SPACE.xs,
                    paddingHorizontal: SPACE.xs,
                    paddingVertical: SPACE.xxs,
                    borderRadius: RADIUS.tag,
                    backgroundColor: palette().popover,
                    borderWidth: 1,
                    borderColor: palette().borderStrong,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: SPACE.xxs,
                  }}
                >
                  <UiIcon name="lock" size={11} color={palette().primary} />
                </View>
              </If>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical, paddingHorizontal: SPACE.xxs }}>
              <Text
                style={{
                  flex: 1,
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: selected() ? palette().ink : palette().inkMuted,
                  fontWeight: selected() ? "600" : "400",
                  numberOfLines: 1,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {`${padIndex(slide().index)} ${slide().title}`}
              </Text>
              <View
                style={{
                  width: SPACE.smOptical,
                  height: SPACE.smOptical,
                  borderRadius: RADIUS.pill,
                  backgroundColor: statusColor(),
                  flexShrink: 0,
                }}
              />
            </View>
          </View>
        </PressableRow>

        <If when={Boolean(props.editMode) && !isCompact()}>
          <View
            testID={`slide-thumb-actions-${slide().index}`}
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: SPACE.sm,
              paddingBottom: SPACE.xs,
              gap: SPACE.xxs,
            }}
          >
            <V2Button
              testID={`slide-move-up-${slide().index}`}
              variant="ghost"
              size="xs"
              iconOnly
              disabled={props.busy || !canMoveUp()}
              accessibilityLabel={st("rail.moveUp")}
              onPress={() => props.onMoveSlide?.(slide().index, "up")}
            >
              <UiIcon name="chevron-up" size={12} color={palette().inkMuted} />
            </V2Button>
            <V2Button
              testID={`slide-move-down-${slide().index}`}
              variant="ghost"
              size="xs"
              iconOnly
              disabled={props.busy || !canMoveDown()}
              accessibilityLabel={st("rail.moveDown")}
              onPress={() => props.onMoveSlide?.(slide().index, "down")}
            >
              <UiIcon name="chevron-down" size={12} color={palette().inkMuted} />
            </V2Button>
            <V2Button
              testID={`slide-duplicate-${slide().index}`}
              variant="ghost"
              size="xs"
              iconOnly
              disabled={props.busy}
              accessibilityLabel={st("rail.duplicate")}
              onPress={() => props.onDuplicateSlide?.(slide().index)}
            >
              <UiIcon name="copy" size={12} color={palette().inkMuted} />
            </V2Button>
            <V2Button
              testID={`slide-lock-toggle-${slide().index}`}
              variant={locked() ? "secondary" : "ghost"}
              size="xs"
              iconOnly
              disabled={props.busy}
              accessibilityLabel={locked() ? st("rail.unlock") : st("rail.lock")}
              onPress={() => props.onToggleLockSlide?.(slide().index, !locked())}
            >
              <UiIcon name="lock" size={12} color={locked() ? palette().primary : palette().inkMuted} />
            </V2Button>
            <V2Button
              testID={`slide-delete-${slide().index}`}
              variant="ghost"
              size="xs"
              iconOnly
              disabled={props.busy || props.slides.length <= 1}
              accessibilityLabel={st("rail.delete")}
              onPress={() => props.onDeleteSlide?.(slide().index)}
            >
              <UiIcon name="trash-2" size={12} color={palette().destructive} />
            </V2Button>
          </View>
        </If>
      </View>
    );
  };

  return (
    <View
      testID={props.testID ?? "slide-thumbnail-rail"}
      style={
        isCompact()
          ? {
              width: "100%",
              height: props.editMode ? 140 : 104,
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
            ? { flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.mdOptical, gap: SPACE.sm }
            : { paddingHorizontal: SPACE.sm, paddingVertical: SPACE.mdOptical, gap: SPACE.smOptical }
        }
      >
        <Each of={props.slides} key={(s) => `${s.index}:${s.id}`}>
          {(slide) => renderCard(slide)}
        </Each>
      </Scroll>

      <If when={isCompact() && Boolean(props.editMode) && Boolean(activeSlide())}>
        <View
          testID="slide-compact-actions"
          style={{
            flexDirection: "row", alignItems: "center", justifyContent: "space-between",
            paddingHorizontal: SPACE.mdOptical, paddingTop: SPACE.xs,
            borderTopWidth: 1, borderTopColor: palette().border, gap: SPACE.xs,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
            <V2Button testID="slide-compact-move-up" variant="ghost" size="xs" iconOnly disabled={props.busy || activePos() <= 0} accessibilityLabel={st("rail.moveUp")} onPress={() => activeSlide() && props.onMoveSlide?.(activeSlide()!.index, "up")}>
              <UiIcon name="chevron-left" size={12} color={palette().inkMuted} />
            </V2Button>
            <V2Button testID="slide-compact-move-down" variant="ghost" size="xs" iconOnly disabled={props.busy || activePos() < 0 || activePos() >= props.slides.length - 1} accessibilityLabel={st("rail.moveDown")} onPress={() => activeSlide() && props.onMoveSlide?.(activeSlide()!.index, "down")}>
              <UiIcon name="chevron-right" size={12} color={palette().inkMuted} />
            </V2Button>
            <V2Button
              testID="slide-compact-lock-toggle"
              variant={activeSlide() && isLocked(activeSlide()!.id) ? "secondary" : "ghost"}
              size="xs"
              iconOnly
              disabled={props.busy}
              accessibilityLabel={activeSlide() && isLocked(activeSlide()!.id) ? st("rail.unlock") : st("rail.lock")}
              onPress={() => activeSlide() && props.onToggleLockSlide?.(activeSlide()!.index, !isLocked(activeSlide()!.id))}
            >
              <UiIcon name="lock" size={12} color={activeSlide() && isLocked(activeSlide()!.id) ? palette().primary : palette().inkMuted} />
            </V2Button>
          </View>
          <If when={Boolean(props.onInsertBlankSlide)}>
            <V2Button testID="slide-compact-insert-blank" variant="secondary" size="xs" disabled={props.busy} onPress={props.onInsertBlankSlide}>
              {st("rail.insertBlank")}
            </V2Button>
          </If>
        </View>
      </If>

      <If when={!isCompact()}>
        <View
          style={{
            paddingHorizontal: SPACE.md,
            paddingVertical: SPACE.sm,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            gap: SPACE.smOptical,
          }}
        >
          <If when={Boolean(props.onInsertBlankSlide)}>
            <V2Button
              testID="slide-rail-insert-blank"
              variant="secondary"
              size="xs"
              disabled={props.busy}
              onPress={props.onInsertBlankSlide}
            >
              {st("rail.insertBlank")}
            </V2Button>
          </If>
          <Text
            testID="slide-rail-count"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}
          >
            {st("stage.slideCount", { count: props.slides.length })}
          </Text>
        </View>
      </If>
    </View>
  );
}
