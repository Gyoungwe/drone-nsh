import { computed, signal, Text, View } from "nsh";
import type { UsageStatsReport } from "../../client";
import { language } from "../../i18n";
import {
  DotMatrixSparkline,
  LabelTooltip,
  MetaTag,
  PressableRow,
  TrayCard,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, SPACE, surfaceProps, TYPOGRAPHY } from "../../theme";
import { UsageMetric } from "./UsageMetric";
import {
  buildUsageKpiCards,
  resolveKpiGridColumns,
  type UsageKpiCardId,
  type UsageKpiCardModel,
} from "./usage-bento-kpi-model";
import { usageBentoT } from "./usage-bento-strings";
import type { CurrencyCode } from "./usage-heatmap-model";

export interface UsageKpiCardsProps {
  readonly report: UsageStatsReport | null;
  readonly pending?: boolean;
  readonly currency: CurrencyCode;
  readonly contentWidth?: number;
}

const SPARKLINE_ROWS = 5;

export function UsageKpiCards(props: UsageKpiCardsProps) {
  const isZh = () => language() === "zh";
  const expandedId = signal<UsageKpiCardId | null>(null);

  const cols = () => resolveKpiGridColumns(props.contentWidth ?? 1200);
  const cards = computed(() => buildUsageKpiCards(props.report, props.currency, isZh()));
  const selectedCard = computed<UsageKpiCardModel | null>(() => {
    const id = expandedId();
    return id ? cards().find((c) => c.id === id) ?? null : null;
  });

  const renderCard = (card: () => UsageKpiCardModel) => {
    const isSelected = () => expandedId() === card().id;
    return (
      <PressableRow
        testID={card().cardTestID}
        radius={RADIUS.panel}
        selected={isSelected()}
        accessibilityLabel={`${card().label} ${card().formattedValue}, ${card().tooltipSummary}`}
        accessibilityState={{ expanded: isSelected() }}
        tooltip={<LabelTooltip label={card().tooltipSummary} />}
        onPress={() => expandedId.set(isSelected() ? null : card().id)}
        style={{
          ...surfaceProps("card"),
          flex: 1,
          minWidth: 0,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: isSelected() ? palette().primary : palette().border,
          padding: SPACE.md,
          gap: SPACE.sm,
          justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.smOptical }}>
          <Text
            style={{
              flexShrink: 1,
              minWidth: 0,
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "500",
              color: palette().inkMuted,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {card().label}
          </Text>
          <If when={Boolean(card().deltaLabel)}>
            <MetaTag
              testID={`${card().cardTestID}-delta`}
              tone="default"
              framed={false}
              style={{ backgroundColor: palette().surfaceSubtle }}
            >
              {card().deltaLabel!}
            </MetaTag>
          </If>
        </View>

        <UsageMetric
          testID={card().metricTestID}
          value={card().numericValue}
          formatted={card().formattedValue}
          fontSize={TYPOGRAPHY.fontSize.xl}
          color={palette().ink}
          pending={props.pending}
        />

        <DotMatrixSparkline
          testID={card().sparklineTestID}
          values={card().sparklineValues}
          rows={SPARKLINE_ROWS}
          dotSize={SPACE.xs}
          gap={SPACE.xxs}
          highlightMode={card().highlightMode}
          ariaLabel={card().sparklineAriaLabel}
        />

        <View
          testID={card().sublineTestID}
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.xs,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingTop: SPACE.smOptical,
          }}
        >
          <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.xs, overflow: "hidden" }}>
            <Each of={card().footerParts} key={(part, i) => part.testID ?? `part-${i}`}>
              {(part, i) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: i() === 0 ? 1 : 0, minWidth: 0 }}>
                  <If when={i() > 0}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>·</Text>
                  </If>
                  <Text
                    testID={part().testID}
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {part().text}
                  </Text>
                </View>
              )}
            </Each>
          </View>
          <UiIcon
            name={isSelected() ? "chevron-up" : "chevron-down"}
            size={12}
            color={isSelected() ? palette().primary : palette().inkSubtle}
            strokeWidth={1.8}
          />
        </View>
      </PressableRow>
    );
  };

  return (
    <View testID="usage-bento-kpi-card" style={{ gap: SPACE.sm }}>
      <View testID="usage-kpi-grid" style={{ gap: SPACE.md }}>
        <If when={cols() === 4}>
          <View style={{ flexDirection: "row", alignItems: "stretch", gap: SPACE.md }}>
            <Each of={cards()} key={(c) => c.id}>
              {(c) => renderCard(c)}
            </Each>
          </View>
        </If>

        <If when={cols() === 2}>
          <View style={{ gap: SPACE.md }}>
            <Each of={[0, 2]} key={(start) => `kpi-pair-${start}`}>
              {(start) => (
                <View style={{ flexDirection: "row", alignItems: "stretch", gap: SPACE.md }}>
                  <Each of={cards().slice(start(), start() + 2)} key={(c) => c.id}>
                    {(c) => renderCard(c)}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        </If>

        <If when={cols() === 1}>
          <View style={{ gap: SPACE.sm }}>
            <Each of={cards()} key={(c) => c.id}>
              {(c) => renderCard(c)}
            </Each>
          </View>
        </If>
      </View>

      <If when={selectedCard() !== null}>
        <TrayCard
          testID="usage-kpi-audit-drawer"
          contentTestID="usage-kpi-audit-drawer-body"
          title={selectedCard()!.auditTitle}
          count={selectedCard()!.auditRows.length}
          density="compact"
          trailing={
            <V2Button
              testID="usage-kpi-audit-close"
              variant="ghost"
              size="xs"
              onPress={() => expandedId.set(null)}
            >
              {usageBentoT("auditHideDetails")}
            </V2Button>
          }
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              gap: SPACE.md,
            }}
          >
            <Each of={selectedCard()!.auditRows} key={(row) => row.id}>
              {(row) => (
                <View
                  testID={`usage-kpi-audit-row-${row().id}`}
                  style={{
                    minWidth: 132,
                    flexGrow: 1,
                    flexBasis: "22%",
                    gap: SPACE.xxs,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkSubtle,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {row().label}
                  </Text>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: "600",
                      color: palette().ink,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {row().value}
                  </Text>
                </View>
              )}
            </Each>
          </View>
        </TrayCard>
      </If>
    </View>
  );
}
