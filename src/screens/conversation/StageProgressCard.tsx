import { Text, View } from "nsh";
import { HorizonStreamBar, RevealCard, RollingNumber, TextShimmer } from "../../motion";
import { Fold, InlineBanner, MetaTag, StatusChip } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { createElapsedTicker, formatHeartbeatDuration } from "./stage-heartbeat";
import { ct } from "./strings";

export interface StageSnapshot {
  readonly phase: "running" | "done" | "error";
  readonly label: string;
  /** Optional determinate progress 0..1. */
  readonly progress?: number;
  /** Optional elapsed time in milliseconds. */
  readonly elapsedMs?: number;
  /** Optional detail shown when expanding a completed Fold. */
  readonly detail?: string;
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
 * Quiet Monochrome stage progress indicator:
 * - Running: 2px `HorizonStreamBar` luminous line + label + `RollingNumber` % (zero spinners).
 * - Done: collapses into a calm 1-line `Fold` summary.
 * - Error: compact semantic alert via `InlineBanner`.
 */
export function StageProgressCard(props: StageProgressCardProps) {
  const phase = () => props.stage.phase;
  const pct = () =>
    props.stage.progress !== undefined
      ? Math.round(Math.max(0, Math.min(1, props.stage.progress)) * 100)
      : undefined;
  const elapsedLabel = () => formatElapsed(props.stage.elapsedMs);
  const liveSec = createElapsedTicker(
    () => phase() === "running",
    () => props.stage.label,
  );

  return (
    <View testID={props.testID} style={{ width: "100%" }}>
      <If when={phase() === "running"}>
        <View
          style={{
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: props.compact ? 10 : 12,
            paddingVertical: props.compact ? 8 : 10,
            gap: 8,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
              <StatusChip tone="working">{ct("conv.stageRunning")}</StatusChip>
              <TextShimmer
                active={true}
                text={props.stage.label}
                style={{ flex: 1, minWidth: 0 }}
                textStyle={{
                  numberOfLines: 1,
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "500",
                  color: palette().ink,
                }}
              />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
              <If when={liveSec() >= 1}>
                <Text
                  testID="stage-elapsed-heartbeat"
                  style={{
                    fontSize: 11,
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
                  fontSize={11}
                  grouped={false}
                  color={palette().inkMuted}
                />
              </If>
            </View>
          </View>
          <HorizonStreamBar
            active={true}
            progress={props.stage.progress}
            height={2}
          />
        </View>
      </If>

      <RevealCard show={phase() === "done"} axis="y" distance={4}>
        <If when={phase() === "done"}>
          <Fold
            summary={props.stage.label}
            defaultOpen={false}
            trailing={
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <StatusChip tone="ok">{ct("conv.stageDone")}</StatusChip>
                <If when={elapsedLabel() !== null}>
                  <MetaTag>{elapsedLabel() ?? ""}</MetaTag>
                </If>
              </View>
            }
          >
            <Text style={{ fontSize: 12, color: palette().inkMuted }}>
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
