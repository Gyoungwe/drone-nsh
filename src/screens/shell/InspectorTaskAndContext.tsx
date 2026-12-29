import { signal, Text, View } from "nsh";
import type {
  ContextBreakdownSegment,
  ContextUsageSnapshot,
} from "../../client/types";
import { DEFAULT_CONTEXT_WINDOW, formatContextLimit } from "../../client/model-options";
import { language } from "../../i18n";
import { HorizonStreamBar, RollingNumber } from "../../motion";
import { CardFrame, Fold, V2Button } from "../../primitives";
import { CONTEXT_SEGMENT_COLORS, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export {
  filterVisibleInspectorTodos,
  InspectorTaskCard,
  resolveVisibleStageSummary,
  type InspectorTaskCardProps,
} from "./InspectorTaskCard";

const BREAKDOWN_COLORS: Record<ContextBreakdownSegment["key"], string> = CONTEXT_SEGMENT_COLORS;

export function InspectorContextCard(props: {
  readonly contextUsage?: ContextUsageSnapshot;
  readonly onCompactContext?: () => void;
  readonly compactingContext?: boolean;
}) {
  const expandedBreakdownKeys = signal<Record<string, boolean>>({});

  const usage = (): ContextUsageSnapshot =>
    props.contextUsage ?? { usedTokens: 0, maxTokens: DEFAULT_CONTEXT_WINDOW, ratio: 0 };
  const quotaPercent = () => Math.min(100, Math.max(0, Math.round(usage().ratio * 100)));
  const breakdownSegments = (): readonly ContextBreakdownSegment[] => usage().breakdown ?? [];

  const toggleBreakdownKey = (key: string) => {
    const current = expandedBreakdownKeys();
    expandedBreakdownKeys.set({ ...current, [key]: !current[key] });
  };

  return (
    <CardFrame
      density="compact"
      testID="inspector-context-panel"
      title={shellStr("inspector.sectionContext")}
      trailing={
        <RollingNumber
          testID="inspector-quota-percent"
          value={quotaPercent()}
          suffix="%"
          fontSize={11}
          color={quotaPercent() >= 80 ? palette().warn : palette().inkMuted}
        />
      }
    >
      <View style={{ gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" }}>
          <RollingNumber
            testID="inspector-used-tokens"
            value={usage().usedTokens}
            suffix=" tok"
            fontSize={15}
            color={palette().ink}
          />
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${shellStr("inspector.contextMax")} ${formatContextLimit(usage().maxTokens)}`}
          </Text>
        </View>
        <HorizonStreamBar
          testID="inspector-context-bar"
          active={true}
          progress={usage().ratio}
          height={2.5}
        />

        {/* Context Content Breakdown by Category */}
        <If when={breakdownSegments().length > 0}>
          <View
            testID="inspector-context-breakdown"
            style={{
              paddingTop: SPACE.smOptical,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: SPACE.sm,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: "600",
                color: palette().inkSubtle,
              }}
            >
              {shellStr("inspector.contextBreakdownTitle")}
            </Text>
            <Each of={breakdownSegments()} key={(seg) => seg.key}>
              {(seg) => {
                const segColor = () => BREAKDOWN_COLORS[seg().key] ?? palette().inkMuted;
                const barPct = () =>
                  Math.max(4, Math.min(100, Math.round(seg().ratio * 100)));
                const items = () => seg().items ?? [];
                const hasItems = () => items().length > 0;
                const isExpanded = () =>
                  hasItems() && Boolean(expandedBreakdownKeys()[seg().key]);
                return (
                  <View testID={`context-breakdown-${seg().key}`} style={{ gap: SPACE.xs }}>
                    <Fold
                      borderless
                      hideCaret={!hasItems()}
                      open={isExpanded()}
                      onToggle={() => {
                        if (hasItems()) toggleBreakdownKey(seg().key);
                      }}
                      triggerTestID={`context-breakdown-toggle-${seg().key}`}
                      contentStyle={{ paddingTop: SPACE.none }}
                      header={
                        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
                          <View
                            style={{
                              width: 6,
                              height: 6,
                              borderRadius: RADIUS.pill,
                              backgroundColor: segColor(),
                            }}
                          />
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink }}>
                            {language() === "en" ? seg().labelEn : seg().labelZh}
                          </Text>
                          <If when={seg().itemCount !== undefined}>
                            <Text
                              style={{
                                fontSize: TYPOGRAPHY.fontSize.dense,
                                color: palette().inkSubtle,
                                fontVariant: [...TYPOGRAPHY.tabularNums],
                              }}
                            >
                              {`${seg().itemCount} ${shellStr("inspector.contextItemsUnit")}`}
                            </Text>
                          </If>
                        </View>
                      }
                      trailing={
                        <Text
                          style={{
                            fontSize: TYPOGRAPHY.fontSize.dense,
                            fontFamily: "monospace",
                            color: palette().inkMuted,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {`${seg().tokens.toLocaleString("en-US")} tok`}
                        </Text>
                      }
                    >
                      <View
                        testID={`context-breakdown-items-${seg().key}`}
                        style={{
                          marginTop: SPACE.xs,
                          marginLeft: SPACE.xxs,
                          borderLeftWidth: 1.5,
                          borderLeftColor: palette().border,
                          paddingLeft: SPACE.sm,
                          gap: SPACE.xs,
                        }}
                      >
                        <Each of={items()} key={(item) => item.id}>
                          {(item) => (
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: SPACE.smOptical,
                              }}
                            >
                              <Text
                                style={{
                                  flex: 1,
                                  fontSize: TYPOGRAPHY.fontSize.dense,
                                  fontFamily: "monospace",
                                  color: palette().inkMuted,
                                  numberOfLines: 1,
                                  textOverflow: "ellipsis",
                                }}
                              >
                                {item().label}
                              </Text>
                              <Text
                                style={{
                                  fontSize: TYPOGRAPHY.fontSize.dense,
                                  fontFamily: "monospace",
                                  color: palette().inkSubtle,
                                  fontVariant: [...TYPOGRAPHY.tabularNums],
                                }}
                              >
                                {`${item().tokens.toLocaleString("en-US")} tok`}
                              </Text>
                            </View>
                          )}
                        </Each>
                      </View>
                    </Fold>
                    <View
                      style={{
                        height: 3,
                        borderRadius: RADIUS.pill,
                        backgroundColor: palette().surfaceSubtle,
                        overflow: "hidden",
                      }}
                    >
                      <View
                        style={{
                          height: 3,
                          width: `${barPct()}%`,
                          borderRadius: RADIUS.pill,
                          backgroundColor: segColor(),
                        }}
                      />
                    </View>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>

        <If when={Boolean(props.onCompactContext)}>
          <View
            style={{
              paddingTop: SPACE.sm,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <V2Button
              testID="inspector-compact-context-btn"
              variant="secondary"
              size="xs"
              disabled={props.compactingContext}
              onPress={() => props.onCompactContext?.()}
            >
              {props.compactingContext
                ? (language() === "zh" ? "正在压缩上下文…" : "Compacting context…")
                : (language() === "zh" ? "一键压缩上下文" : "Compact Context")}
            </V2Button>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}

export { InspectorLegacyMemoryCard } from "./InspectorLegacyMemoryCard";
