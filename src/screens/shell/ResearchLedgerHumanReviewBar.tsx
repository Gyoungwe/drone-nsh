import { Text, View } from "nsh";
import type { FindingHumanReview, HumanReviewValidity } from "../../client";
import { PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ledgerStr } from "./ledger-strings";

export interface ResearchLedgerHumanReviewBarProps {
  readonly findingId: string;
  readonly review?: FindingHumanReview;
  readonly validity?: HumanReviewValidity;
  readonly busy?: boolean;
  readonly onToggleDataVerified: (next: boolean) => void;
  readonly onToggleInterpretationEndorsed: (next: boolean) => void;
}

export interface ReviewToggleVisual {
  readonly checked: boolean;
  readonly stale: boolean;
  readonly tone: "ok" | "warn" | "idle";
  readonly icon: "check-circle" | "alert-triangle" | "circle";
}

/**
 * Pure anti-false-green-check resolver:
 * Whenever `validity` is `needs_recheck_file`, `needs_recheck_scope`, or `needs_recheck_both`,
 * any previously green human confirmation is stripped of its green check and converted to warm amber recheck state.
 */
export function resolveHumanReviewToggleVisual(
  checked: boolean | undefined,
  validity: HumanReviewValidity | undefined,
): ReviewToggleVisual {
  if (!checked) return { checked: false, stale: false, tone: "idle", icon: "circle" };
  if (validity && validity !== "current") {
    return { checked: true, stale: true, tone: "warn", icon: "alert-triangle" };
  }
  return { checked: true, stale: false, tone: "ok", icon: "check-circle" };
}

export function resolveRecheckReasonLabel(validity: HumanReviewValidity | undefined): string | null {
  if (validity === "needs_recheck_file") return ledgerStr("review.recheckFile");
  if (validity === "needs_recheck_scope") return ledgerStr("review.recheckScope");
  if (validity === "needs_recheck_both") return ledgerStr("review.recheckBoth");
  return null;
}

function toggleColors(tone: ReviewToggleVisual["tone"]) {
  const p = palette();
  if (tone === "ok") return { fg: p.ok, bg: p.okSurface, border: p.ok };
  if (tone === "warn") return { fg: p.warn, bg: p.warnSurface, border: p.warn };
  return { fg: p.inkMuted, bg: p.surfaceSubtle, border: p.border };
}

/** Human dual-confirmation bar (`已核数据` & `已核解读`) with automatic stale/drift green-check revocation. */
export function ResearchLedgerHumanReviewBar(props: ResearchLedgerHumanReviewBarProps) {
  const dataVis = () => resolveHumanReviewToggleVisual(props.review?.dataVerified, props.validity);
  const interpVis = () => resolveHumanReviewToggleVisual(props.review?.interpretationEndorsed, props.validity);
  const recheckLabel = () => (dataVis().stale || interpVis().stale ? resolveRecheckReasonLabel(props.validity) : null);

  const renderToggle = (opts: {
    readonly testID: string;
    readonly label: string;
    readonly getVis: () => ReviewToggleVisual;
    readonly onToggle: (next: boolean) => void;
  }) => {
    const colors = () => toggleColors(opts.getVis().tone);
    return (
      <PressableRow
        testID={opts.testID}
        radius={RADIUS.control}
        disabled={props.busy}
        accessibilityLabel={`${props.findingId} ${opts.label}${opts.getVis().stale ? ` (${recheckLabel() ?? ""})` : ""}`}
        onPress={() => { const v = opts.getVis(); opts.onToggle(v.stale ? true : !v.checked); }}
        style={{
          flexDirection: "row", alignItems: "center", gap: SPACE.xs,
          paddingHorizontal: SPACE.sm, paddingVertical: SPACE.xs,
          borderRadius: RADIUS.control, borderWidth: 1,
          borderColor: colors().border, backgroundColor: colors().bg,
        }}
      >
        <UiIcon name={opts.getVis().icon} size={12} color={colors().fg} />
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: colors().fg }}>
          {opts.label}
        </Text>
      </PressableRow>
    );
  };

  return (
    <View testID={`research-ledger-review-bar-${props.findingId}`} style={{ gap: SPACE.xs }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
        {renderToggle({
          testID: `research-ledger-review-data-${props.findingId}`,
          label: ledgerStr("review.dataVerified"),
          getVis: dataVis,
          onToggle: props.onToggleDataVerified,
        })}
        {renderToggle({
          testID: `research-ledger-review-interp-${props.findingId}`,
          label: ledgerStr("review.interpVerified"),
          getVis: interpVis,
          onToggle: props.onToggleInterpretationEndorsed,
        })}
      </View>

      <If when={Boolean(recheckLabel())}>
        <View
          testID={`research-ledger-recheck-badge-${props.findingId}`}
          style={{
            flexDirection: "row", alignItems: "center", gap: SPACE.xs,
            paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs,
            borderRadius: RADIUS.tag, backgroundColor: palette().warnSurface, alignSelf: "flex-start",
          }}
        >
          <UiIcon name="alert-triangle" size={11} color={palette().warn} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().warn }}>
            {recheckLabel() ?? ""}
          </Text>
        </View>
      </If>
    </View>
  );
}
