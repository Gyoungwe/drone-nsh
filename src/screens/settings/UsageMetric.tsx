import { View } from "nsh";
import { RollingNumber } from "../../motion";
import { palette, TYPOGRAPHY } from "../../theme";

export interface UsageMetricProps {
  readonly value: number | null | undefined;
  readonly formatted: string;
  readonly fontSize?: number;
  readonly color?: string;
  readonly pending?: boolean;
  readonly align?: "left" | "center" | "right";
  readonly minWidth?: number;
  readonly testID?: string;
}

/**
 * Tabular rolling metric wrapper for Bento KPIs, donut center summaries, and stable ranking values.
 * Delegates digit-level odometer rolling and reduce-motion degradation to `RollingNumber`.
 */
export function UsageMetric(props: UsageMetricProps) {
  const justifyContent = () =>
    props.align === "right" ? "flex-end" : props.align === "center" ? "center" : "flex-start";

  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        justifyContent: justifyContent(),
        minWidth: props.minWidth,
        flexShrink: 0,
      }}
    >
      <RollingNumber
        testID={props.testID}
        value={props.value}
        formatted={props.formatted}
        fontSize={props.fontSize ?? TYPOGRAPHY.fontSize.lg}
        color={props.color ?? palette().ink}
        pending={props.pending}
      />
    </View>
  );
}
