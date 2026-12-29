import { Text, View } from "nsh";
import { sanitizeHomeShortcutCards } from "../../app/ui-overrides-guard";
import type { HomeShortcutCard } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { MetaTag, PressableRow, UI_ICON_PATHS, UiIcon, type UiIconName } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";

export interface HomeCustomShortcutGridProps {
  readonly cards: readonly HomeShortcutCard[];
  readonly safeMode?: boolean;
  readonly stacked?: boolean;
  readonly onTriggerCard?: (card: HomeShortcutCard) => void;
  readonly testID?: string;
}

function resolveCardIcon(icon?: string): UiIconName {
  if (icon && Object.prototype.hasOwnProperty.call(UI_ICON_PATHS, icon)) {
    return icon as UiIconName;
  }
  return "bookmark";
}

function actionLabel(card: HomeShortcutCard, zh: boolean): string {
  switch (card.action.kind) {
    case "open_route":
      return zh ? "页面跳转" : "Open view";
    case "run_skill":
      return zh ? "科研技能" : "Skill";
    case "open_custom_view":
      return zh ? "工作台面板" : "Panel";
    case "prefill_prompt":
    default:
      return zh ? "快捷提示" : "Prompt";
  }
}

/**
 * Optional L1 user-configured Home shortcut cards (1–6 cards).
 * Renders NOTHING (zero vertical space) when unconfigured (0 cards) or when Safe Mode is active,
 * preserving the minimal default Home stage untouched.
 * Strict Quiet Monochrome card grammar (`RADIUS.control = 8px`), zero Canvas / Animated.loop.
 */
export function HomeCustomShortcutGrid(props: HomeCustomShortcutGridProps) {
  const zh = () => language() === "zh";
  const visibleCards = (): readonly HomeShortcutCard[] => {
    if (props.safeMode) return [];
    return sanitizeHomeShortcutCards(props.cards);
  };

  return (
    <If when={visibleCards().length > 0}>
      <View
        testID={props.testID ?? "home-custom-shortcut-grid"}
        style={{
          width: "100%",
          maxWidth: 720,
          gap: SPACE.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
            {zh() ? "我的科研快捷入口" : "My Research Shortcuts"}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${visibleCards().length}/6`}
          </Text>
        </View>

        <View
          style={{
            flexDirection: props.stacked ? "column" : "row",
            flexWrap: props.stacked ? "nowrap" : "wrap",
            gap: SPACE.sm,
            width: "100%",
          }}
        >
          <Each of={visibleCards()} key={(c) => c.id}>
            {(card) => (
              <PressableRow
                testID={`home-custom-card-${card().id}`}
                accessibilityLabel={card().title}
                radius={RADIUS.control}
                onPress={() => props.onTriggerCard?.(card())}
                style={{
                  ...(props.stacked
                    ? { width: "100%" as const, minWidth: 0 }
                    : { flexGrow: 1, flexBasis: 210, minWidth: 196, maxWidth: 356 }),
                  backgroundColor: palette().surface,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  paddingHorizontal: SPACE.md,
                  paddingVertical: SPACE.mdOptical,
                  gap: SPACE.smOptical,
                  alignItems: "flex-start",
                  justifyContent: "space-between",
                }}
              >
                <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                    <UiIcon name={resolveCardIcon(card().icon)} size={13} color={palette().primary} strokeWidth={1.7} />
                    <Text
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: "600",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {card().title}
                    </Text>
                  </View>
                  <View style={{ flexShrink: 0 }}>
                    <MetaTag framed={false} tone="default">
                      {actionLabel(card(), zh())}
                    </MetaTag>
                  </View>
                </View>

                <If when={Boolean(card().subtitle)}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      lineHeight: 18,
                      color: palette().inkMuted,
                      numberOfLines: 2,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {card().subtitle ?? ""}
                  </Text>
                </If>
              </PressableRow>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}
