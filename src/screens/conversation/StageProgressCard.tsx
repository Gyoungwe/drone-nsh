import { computed, Text, View } from "nsh";
import { stripInlineMarkdown } from "../../lib/strip-markdown";
import { HorizonStreamBar, RevealCard, RollingNumber, TextShimmer } from "../../motion";
import { Fold, InlineBanner, MetaTag, StatusChip } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { createElapsedTicker, formatHeartbeatDuration } from "./stage-heartbeat";
import { ct } from "./strings";
import { resolveTurnPhaseVisual, type TurnPhaseDescriptor } from "./turn-phase-model";

export interface StageSnapshot {
  readonly phase: "running" | "done" | "error";
  readonly label: string;
  /** Original raw stage identifier from host `tool_stage` events (before generic masking). */
  readonly rawStage?: string;
  /** Optional determinate progress 0..1. */
  readonly progress?: number;
  /** Optional elapsed time in milliseconds. */
  readonly elapsedMs?: number;
  /** Optional detail shown when expanding a completed Fold. */
  readonly detail?: string;
  /** Stable key for the turn-level elapsed timer so phase transitions do not reset elapsed seconds. */
  readonly timerKey?: string;
  /** Rich live turn phase descriptor for phase-aware bottom status bar styling and copy. */
  readonly turnPhase?: TurnPhaseDescriptor;
}

export interface StageProgressCardProps {
  readonly stage: StageSnapshot;
  readonly compact?: boolean;
  readonly testID?: string;
}

function formatElapsed(ms?: number): string | null {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

/**
 * Quiet Monochrome phase-aware turn status bar & stage indicator:
 * - Running: differentiated semantic dot, phase badge, single-line detail, live `tabular-nums`
 *   timer, and 2px `HorizonStreamBar` (flowing during active work; paused while awaiting user action).
 * - Done: collapses into a calm 1-line `Fold` summary.
 * - Error: compact semantic alert via `InlineBanner`.
 */
export function StageProgressCard(props: StageProgressCardProps) {
  const phase = computed(() => props.stage.phase);
  const isRunning = computed(() => phase() === "running");
  const phaseKind = computed(() => props.stage.turnPhase?.kind ?? "waiting_model");
  const visual = computed(() => resolveTurnPhaseVisual(phaseKind(), palette()));
  const streamActive = computed(() => visual().streamActive);
  const progress = computed(() => props.stage.progress);
  const badgeLabel = computed(() => props.stage.turnPhase?.badge ?? ct("conv.stageRunning"));
  const detailText = computed(() =>
    stripInlineMarkdown(props.stage.turnPhase?.detail ?? props.stage.label),
  );
  const pct = computed(() =>
    progress() !== undefined
      ? Math.round(Math.max(0, Math.min(1, progress()!)) * 100)
      : undefined,
  );
  const elapsedLabel = computed(() => formatElapsed(props.stage.elapsedMs));
  const timerKey = computed(() => props.stage.timerKey ?? props.stage.label);
  const liveSec = createElapsedTicker(isRunning, timerKey);

  return (
    <View testID={props.testID} style={{ width: "100%" }}>
      <If when={phase() === "running"}>
        <View
          testID={`stage-phase-${phaseKind()}`}
          style={
            streamActive()
              ? {
                  borderLeftWidth: 1.5,
                  borderLeftColor: palette().border,
                  marginLeft: SPACE.xs,
                  paddingLeft: SPACE.mdOptical,
                  paddingVertical: SPACE.xs,
                  gap: SPACE.smOptical,
                }
              : {
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: visual().borderColor,
                  backgroundColor: visual().surfaceColor,
                  paddingHorizontal: props.compact ? SPACE.mdOptical : SPACE.md,
                  paddingVertical: SPACE.sm,
                  gap: SPACE.sm,
                }
          }
        >
          <View
            style={{
              minHeight: 20,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: SPACE.sm,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.sm,
                flex: 1,
                minWidth: 0,
              }}
            >
              <View
                testID="stage-phase-badge"
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: SPACE.smOptical,
                  flexShrink: 0,
                }}
              >
                <View
                  testID="stage-phase-dot"
                  style={{
                    width: 6,
                    height: 6,
                    borderRadius: RADIUS.pill,
                    backgroundColor: visual().dotColor,
                  }}
                />
                <Text
                  testID="stage-phase-label"
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: visual().labelColor,
                    numberOfLines: 1,
                  }}
                >
                  {badgeLabel()}
                </Text>
              </View>
              <If when={Boolean(detailText())}>
                <View
                  style={{
                    width: 1,
                    height: 12,
                    backgroundColor: visual().borderColor,
                    flexShrink: 0,
                  }}
                />
                <TextShimmer
                  testID="stage-phase-detail"
                  active={streamActive()}
                  shimmerColor={visual().shimmerColor}
                  text={detailText()}
                  style={{ flex: 1, minWidth: 0 }}
                  textStyle={{
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "500",
                    color: palette().ink,
                  }}
                />
              </If>
            </View>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: SPACE.smOptical,
                flexShrink: 0,
              }}
            >
              <If when={liveSec() >= 1}>
                <Text
                  testID="stage-elapsed-heartbeat"
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.dense,
                    fontFamily: "monospace",
                    color: palette().inkSubtle,
                    fontVariant: [...TYPOGRAPHY.tabularNums],
                  }}
                >
                  {formatHeartbeatDuration(liveSec())}
                </Text>
              </If>
              <If when={pct() !== undefined}>
                <RollingNumber
                  value={pct() ?? 0}
                  suffix="%"
                  fontSize={TYPOGRAPHY.fontSize.dense}
                  grouped={false}
                  color={palette().inkMuted}
                />
              </If>
            </View>
          </View>
          <HorizonStreamBar
            testID={streamActive() ? "stage-progress-running" : "stage-progress-paused"}
            active={streamActive()}
            progress={progress()}
            colors={visual().barColors}
            trackColor={visual().trackColor}
            height={2}
          />
        </View>
      </If>

      <RevealCard show={phase() === "done"} axis="y" distance={4}>
        <If when={phase() === "done"}>
          <Fold
            summary={stripInlineMarkdown(props.stage.label) || ct("conv.stageDone")}
            defaultOpen={false}
            trailing={
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <StatusChip tone="ok">{ct("conv.stageDone")}</StatusChip>
                <If when={elapsedLabel() !== null}>
                  <MetaTag>{elapsedLabel() ?? ""}</MetaTag>
                </If>
              </View>
            }
          >
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
              {props.stage.detail ?? props.stage.label}
            </Text>
          </Fold>
        </If>
      </RevealCard>

      <If when={phase() === "error"}>
        <InlineBanner tone="err" title={ct("conv.stageError")}>
          {props.stage.label}
        </InlineBanner>
      </If>
    </View>
  );
}
