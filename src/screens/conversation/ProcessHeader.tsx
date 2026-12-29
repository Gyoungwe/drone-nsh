import { computed, signal, Text, View } from "nsh";
import type { ProcessTraceStep, SessionActivityKind } from "../../client";
import { language } from "../../i18n";
import { IconSwap, TextShimmer } from "../../motion";
import { UiIcon } from "../../primitives";
import { droneFontSize, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { ProcessDotTone } from "./process-stream-model";
import { ProcessStatusIndicator } from "./ProcessStatusIndicator";
import { RecallDegradationBadge } from "./RecallDegradation";
import {
  BadgePill,
  badges,
  COMPACT_BADGE_MAX_WIDTH,
  CountPill,
  prioritizeBadges,
  RouteInsectTrail,
  routeName,
  type RouteBadge,
} from "./RouteBadges";
import { ct } from "./strings";

export const MAX_HEADER_BADGES = 6;
export const HEADER_STATUS_GAP = SPACE.sm;
export const SLOT_GAP = SPACE.smOptical;
export const BADGE_GAP = SPACE.xs;
export const CARET_WIDTH = 14;
export const MIN_ROUTE_WIDTH_FOR_TOP_COUNT = 88;
const LAYOUT_SAFETY_MARGIN = 2;

export interface HeaderBadgeBudgetInput {
  readonly leftWidth: number;
  readonly caretWidth: number;
  readonly hasRoute: boolean;
  readonly routeNaturalWidth: number;
  readonly totalCount: number;
  readonly candidateWidths: readonly number[];
  readonly countPillWidth: number;
  readonly slotGap?: number;
  readonly badgeGap?: number;
  readonly safetyMargin?: number;
}

export interface HeaderBadgeBudgetResult {
  readonly visibleCount: number;
  readonly hiddenCount: number;
  readonly countInSubRow: boolean;
  readonly routeMaxWidth: number | undefined;
}

/** Pixel-budget solver driven by real `onLayout` widths; guarantees >= 8px clearance before status. */
export function computeHeaderBadgeBudget(input: HeaderBadgeBudgetInput): HeaderBadgeBudgetResult {
  const slotGap = input.slotGap ?? SLOT_GAP;
  const badgeGap = input.badgeGap ?? BADGE_GAP;
  const safety = input.safetyMargin ?? LAYOUT_SAFETY_MARGIN;
  const afterCaret = Math.max(0, input.leftWidth - (input.caretWidth > 0 ? input.caretWidth + slotGap : 0) - safety);

  if (input.totalCount <= 0) {
    return { visibleCount: 0, hiddenCount: 0, countInSubRow: false, routeMaxWidth: input.hasRoute && input.leftWidth > 0 ? Math.max(0, Math.floor(afterCaret)) : undefined };
  }
  if (input.leftWidth <= 0) {
    return { visibleCount: 0, hiddenCount: input.totalCount, countInSubRow: false, routeMaxWidth: undefined };
  }

  const countWidth = input.countPillWidth;
  if (countWidth <= 0 || (input.hasRoute && input.routeNaturalWidth <= 0)) {
    const fallbackCount = 34;
    if (!input.hasRoute) return { visibleCount: 0, hiddenCount: input.totalCount, countInSubRow: afterCaret < fallbackCount, routeMaxWidth: undefined };
    const ultraNarrow = afterCaret < MIN_ROUTE_WIDTH_FOR_TOP_COUNT + slotGap + fallbackCount;
    return {
      visibleCount: 0,
      hiddenCount: input.totalCount,
      countInSubRow: ultraNarrow,
      routeMaxWidth: ultraNarrow ? Math.max(0, Math.floor(afterCaret)) : Math.max(0, Math.floor(afterCaret - slotGap - fallbackCount)),
    };
  }

  const allMeasured = input.totalCount <= input.candidateWidths.length && input.candidateWidths.slice(0, input.totalCount).every((w) => w > 0);
  const allWidth = allMeasured
    ? input.candidateWidths.slice(0, input.totalCount).reduce((sum, w) => sum + w, 0) + badgeGap * Math.max(0, input.totalCount - 1)
    : Number.POSITIVE_INFINITY;

  const pack = (budget: number): number => {
    let visible = 0;
    let used = 0;
    for (let i = 0, max = Math.min(input.totalCount - 1, input.candidateWidths.length); i < max; i++) {
      const w = input.candidateWidths[i] ?? 0;
      if (w <= 0) break;
      const next = used + (visible > 0 ? badgeGap : 0) + w;
      if (next + badgeGap + countWidth <= budget) { used = next; visible++; } else break;
    }
    return visible;
  };

  if (input.hasRoute) {
    if (allMeasured && input.routeNaturalWidth + slotGap + allWidth <= afterCaret) {
      return { visibleCount: input.totalCount, hiddenCount: 0, countInSubRow: false, routeMaxWidth: Math.ceil(input.routeNaturalWidth) };
    }
    if (afterCaret < Math.min(input.routeNaturalWidth, MIN_ROUTE_WIDTH_FOR_TOP_COUNT) + slotGap + countWidth) {
      return { visibleCount: 0, hiddenCount: input.totalCount, countInSubRow: true, routeMaxWidth: Math.max(0, Math.floor(afterCaret)) };
    }
    const remaining = afterCaret - input.routeNaturalWidth - slotGap;
    if (remaining < countWidth) {
      return { visibleCount: 0, hiddenCount: input.totalCount, countInSubRow: false, routeMaxWidth: Math.max(0, Math.floor(afterCaret - slotGap - countWidth)) };
    }
    const visible = pack(remaining);
    return { visibleCount: visible, hiddenCount: input.totalCount - visible, countInSubRow: false, routeMaxWidth: Math.ceil(input.routeNaturalWidth) };
  }

  if (allMeasured && allWidth <= afterCaret) return { visibleCount: input.totalCount, hiddenCount: 0, countInSubRow: false, routeMaxWidth: undefined };
  if (afterCaret < countWidth) return { visibleCount: 0, hiddenCount: input.totalCount, countInSubRow: true, routeMaxWidth: undefined };
  const visible = pack(afterCaret);
  return { visibleCount: visible, hiddenCount: input.totalCount - visible, countInSubRow: false, routeMaxWidth: undefined };
}

export function headerBadges(steps: readonly ProcessTraceStep[], zh = language() === "zh"): readonly RouteBadge[] {
  return prioritizeBadges(badges(steps, zh));
}

export interface ResolvedHeaderLayout extends HeaderBadgeBudgetResult {
  readonly fontKey: string;
  readonly routeTitle: string;
  readonly candidates: readonly RouteBadge[];
  readonly visibleItems: readonly RouteBadge[];
  readonly hiddenItems: readonly RouteBadge[];
  readonly hasTruncatedVisible: boolean;
}

export interface ProcessHeaderLayout {
  readonly recordLeftWidth: (width: number) => void;
  readonly recordWidth: (key: string, width: number) => void;
  readonly resolve: (bot: string | undefined, child: string | undefined, items: readonly RouteBadge[], leadingWidth?: number) => ResolvedHeaderLayout;
}

/** Reactive layout-measurement store shared between `ProcessHeader` and `MessageProcessCard`. */
export function createProcessHeaderLayout(): ProcessHeaderLayout {
  const leftWidth = signal(0);
  const measuredWidths = signal<Readonly<Record<string, number>>>({});
  const recordLeftWidth = (width: number) => {
    if (Number.isFinite(width) && Math.abs(leftWidth() - width) >= 0.5) leftWidth.set(width);
  };
  const recordWidth = (key: string, next: number) => {
    if (!Number.isFinite(next) || next <= 0) return;
    const prev = measuredWidths()[key];
    if (prev !== undefined && Math.abs(prev - next) < 0.5) return;
    measuredWidths.set({ ...measuredWidths(), [key]: next });
  };
  const resolve = (bot: string | undefined, child: string | undefined, items: readonly RouteBadge[], leadingWidth = CARET_WIDTH): ResolvedHeaderLayout => {
    const fontKey = String(droneFontSize());
    const routeTitle = routeName(bot, child, language() === "zh");
    const candidates = items.slice(0, MAX_HEADER_BADGES);
    const widths = measuredWidths();
    const budget = computeHeaderBadgeBudget({
      leftWidth: leftWidth(),
      caretWidth: leadingWidth,
      hasRoute: Boolean(routeTitle),
      routeNaturalWidth: routeTitle ? (widths[`route:${fontKey}:${routeTitle}`] ?? 0) : 0,
      totalCount: items.length,
      candidateWidths: candidates.map((item) => widths[`badge:${fontKey}:${item.label}`] ?? 0),
      countPillWidth: items.length > 0 ? (widths[`count:${fontKey}:+${items.length}`] ?? 0) : 0,
    });
    const visibleItems = items.slice(0, budget.visibleCount);
    const hiddenItems = items.slice(budget.visibleCount);
    const hasTruncatedVisible = visibleItems.some((item) => (widths[`badge:${fontKey}:${item.label}`] ?? 0) >= COMPACT_BADGE_MAX_WIDTH - 1);
    return { ...budget, fontKey, routeTitle, candidates, visibleItems, hiddenItems, hasTruncatedVisible };
  };
  return { recordLeftWidth, recordWidth, resolve };
}

export interface ProcessHeaderProps {
  readonly messageId: string;
  readonly sessionId?: string;
  readonly activityKind?: SessionActivityKind;
  readonly activityLabel?: string;
  readonly bot?: string;
  readonly child?: string;
  readonly open: boolean;
  readonly running: boolean;
  readonly error: boolean;
  readonly summary: string;
  readonly items: readonly RouteBadge[];
  readonly layout?: ProcessHeaderLayout;
  readonly degradedToLexical?: boolean;
  readonly quietRail?: boolean;
  readonly dotTone?: ProcessDotTone;
}

function resolveDotColor(tone: ProcessDotTone): string {
  if (tone === "error") return palette().destructive;
  return tone === "thinking" ? palette().warn : palette().accent;
}

export function ProcessHeader(props: ProcessHeaderProps) {
  const layout = props.layout ?? createProcessHeaderLayout();
  const effectiveDotTone = (): ProcessDotTone => props.dotTone ?? (props.error ? "error" : props.running ? "active" : "none");
  const showDot = () => Boolean(props.quietRail) && effectiveDotTone() !== "none";
  const leadingWidth = () => (props.quietRail ? (showDot() ? 6 : 0) : CARET_WIDTH);
  const state = computed(() => layout.resolve(props.bot, props.child, props.items, leadingWidth()));
  const routeTitle = () => state().routeTitle;
  const fontKey = () => state().fontKey;

  const hiddenTooltip = computed(() => {
    const hidden = state().hiddenItems;
    if (hidden.length === 0) return undefined;
    const preview = hidden.slice(0, 8).map((item) => item.label);
    const tail = hidden.length > 8 ? (language() === "zh" ? `等 ${hidden.length} 项` : `… (${hidden.length} more)`) : null;
    return tail ? `${preview.join(" · ")} ${tail}` : preview.join(" · ");
  });

  const hasTopMetadata = () => Boolean(routeTitle()) || props.items.length > 0;
  const showTopRail = () => state().visibleCount > 0 || (state().hiddenCount > 0 && !state().countInSubRow);
  const summaryStyle = () => ({
    fontSize: TYPOGRAPHY.fontSize.xs,
    fontWeight: "500" as const,
    color: palette().inkMuted,
    fontVariant: [...TYPOGRAPHY.tabularNums],
    numberOfLines: 1,
    textOverflow: "ellipsis" as const,
  });

  return (
    <View testID={`process-header-${props.messageId}`} style={{ flex: 1, minWidth: 0, gap: SPACE.xs, position: "relative" }}>
      <View
        testID={`process-header-top-${props.messageId}`}
        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: HEADER_STATUS_GAP, minWidth: 0, width: "100%" }}
      >
        <View
          testID={`process-header-left-${props.messageId}`}
          onLayout={(e) => layout.recordLeftWidth(e.bounds.size.width)}
          style={{ flex: 1, minWidth: 0, overflow: "hidden", flexDirection: "row", alignItems: "center", gap: SLOT_GAP }}
        >
          <If when={!props.quietRail}>
            <View style={{ width: CARET_WIDTH, flexShrink: 0, alignItems: "center", justifyContent: "center" }}>
              <IconSwap testID={`msg-process-caret-${props.messageId}`} swapKey={props.open ? "open" : "closed"} size={CARET_WIDTH}>
                <UiIcon name={props.open ? "chevron-down" : "chevron-right"} size={13} color={palette().inkSubtle} strokeWidth={1.8} />
              </IconSwap>
            </View>
          </If>
          <If when={showDot()}>
            <View testID={`process-status-dot-${props.messageId}`} style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: resolveDotColor(effectiveDotTone()), flexShrink: 0 }} />
          </If>
          <If when={!hasTopMetadata() && Boolean(props.summary)}>
            <TextShimmer testID={`process-summary-${props.messageId}`} active={props.running} text={props.summary} style={{ flex: 1, minWidth: 0 }} textStyle={summaryStyle()} />
          </If>
          <If when={hasTopMetadata()}>
            <View testID="turn-route" style={{ flex: 1, minWidth: 0, overflow: "hidden", flexDirection: "row", alignItems: "center", gap: SLOT_GAP }}>
              <If when={Boolean(routeTitle())}>
                <RouteInsectTrail testID={`process-route-title-${props.messageId}`} bot={props.bot} child={props.child} routeTitle={routeTitle()} maxWidth={state().routeMaxWidth} />
              </If>
              <If when={showTopRail()}>
                <View testID={`process-badge-rail-${props.messageId}`} style={{ flexDirection: "row", alignItems: "center", gap: BADGE_GAP, flexShrink: 1, minWidth: 0, overflow: "hidden" }}>
                  <Each of={state().visibleItems} key={(item) => item.label}>
                    {(item, idx) => <BadgePill item={item()} compact={true} maxWidth={COMPACT_BADGE_MAX_WIDTH} testID={`process-header-badge-${props.messageId}-${idx()}`} />}
                  </Each>
                  <If when={state().hiddenCount > 0 && !state().countInSubRow}>
                    <CountPill count={state().hiddenCount} tooltipLabel={hiddenTooltip()} testID={`process-overflow-pill-${props.messageId}`} />
                  </If>
                </View>
              </If>
            </View>
          </If>
        </View>

        <View testID={`process-header-status-${props.messageId}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexShrink: 0 }}>
          <If when={props.degradedToLexical === true}>
            <RecallDegradationBadge messageId={props.messageId} />
          </If>
          <If
            when={Boolean(props.quietRail)}
            else={<ProcessStatusIndicator messageId={props.messageId} sessionId={props.sessionId} running={props.running} error={props.error} activityKind={props.activityKind} activityLabel={props.activityLabel} />}
          >
            <View testID={`process-status-chip-${props.messageId}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: SPACE.xs, minWidth: 24, flexShrink: 0 }}>
              <If when={props.error}>
                <View style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: palette().destructiveSurface }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().destructive, numberOfLines: 1 }}>{ct("conv.procError")}</Text>
                </View>
              </If>
              <IconSwap testID={`msg-process-caret-${props.messageId}`} swapKey={props.open ? "open" : "closed"} size={CARET_WIDTH}>
                <UiIcon name={props.open ? "chevron-down" : "chevron-right"} size={13} color={palette().inkSubtle} strokeWidth={1.8} />
              </IconSwap>
            </View>
          </If>
        </View>
      </View>

      <If when={hasTopMetadata() && (Boolean(props.summary) || (state().hiddenCount > 0 && state().countInSubRow))}>
        <View
          testID={`process-header-subrow-${props.messageId}`}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, minWidth: 0, paddingLeft: props.quietRail ? (showDot() ? SPACE.md : SPACE.none) : CARET_WIDTH + SLOT_GAP }}
        >
          <If when={state().hiddenCount > 0 && state().countInSubRow}>
            <CountPill count={state().hiddenCount} tooltipLabel={hiddenTooltip()} testID={`process-overflow-pill-${props.messageId}`} />
          </If>
          <If when={Boolean(props.summary)}>
            <TextShimmer testID={`process-summary-${props.messageId}`} active={props.running} text={props.summary} style={{ flex: 1, minWidth: 0 }} textStyle={summaryStyle()} />
          </If>
        </View>
      </If>

      <If when={hasTopMetadata()}>
        <View accessibilityElementsHidden={true} importantForAccessibility="no-hide-descendants" style={{ position: "absolute", top: 0, left: 0, width: 0, height: 0, overflow: "hidden", visibility: "hidden", pointerEvents: "none" }}>
          <View style={{ width: 2000, flexDirection: "column", alignItems: "flex-start" }}>
            <If when={Boolean(routeTitle())}>
              <View onLayout={(e) => layout.recordWidth(`route:${fontKey()}:${routeTitle()}`, e.bounds.size.width)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", numberOfLines: 1 }}>{routeTitle()}</Text>
              </View>
            </If>
            <If when={props.items.length > 0}>
              <View onLayout={(e) => layout.recordWidth(`count:${fontKey()}:+${props.items.length}`, e.bounds.size.width)}>
                <CountPill count={props.items.length} />
              </View>
            </If>
            <Each of={state().candidates} key={(item) => `${fontKey()}:${item.label}`}>
              {(item) => (
                <View onLayout={(e) => layout.recordWidth(`badge:${fontKey()}:${item().label}`, e.bounds.size.width)}>
                  <BadgePill item={item()} compact={true} maxWidth={COMPACT_BADGE_MAX_WIDTH} />
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
    </View>
  );
}
