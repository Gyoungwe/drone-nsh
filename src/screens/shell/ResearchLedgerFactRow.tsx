import { Text, View } from "nsh";
import type { FindingFreshnessEval, HumanReviewValidity, ResearchLedgerFinding } from "../../client";
import { MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ledgerStr } from "./ledger-strings";
import { ResearchFactChips } from "./ResearchFactChips";
import { ResearchLedgerHumanReviewBar } from "./ResearchLedgerHumanReviewBar";
import type { CitationBadgeSummary } from "./ResearchLedgerSections";
import { shellStr } from "./strings";

export interface ResearchLedgerFactRowProps {
  readonly finding: ResearchLedgerFinding;
  readonly index: number;
  readonly badge: CitationBadgeSummary | null;
  readonly showMismatch: boolean;
  readonly freshness?: FindingFreshnessEval;
  readonly humanReviewValidity?: HumanReviewValidity;
  readonly busy?: boolean;
  readonly onToggleMismatch: (id: string) => void;
  readonly onUpdateHumanReview?: (findingId: string, patch: { readonly dataVerified?: boolean; readonly interpretationEndorsed?: boolean }) => void;
  readonly onWaiveScopeDrift?: (findingId: string) => void;
  readonly onRecalculateFinding?: (finding: ResearchLedgerFinding) => void;
}

/**
 * Single finding row inside `ResearchLedgerFindingsSection`:
 * Claim header + 4-fact chips + dual-axis freshness/scope micro-tags + drift action strip +
 * human dual-confirm bar + expandable citation mismatch detail.
 */
export function ResearchLedgerFactRow(props: ResearchLedgerFactRowProps) {
  const f = () => props.finding;
  const isMismatch = () => props.badge?.kind === "mismatch";
  const mismatched = () => f().citations.filter((c) => c.validationStatus === "mismatch");
  const badgeText = () => (props.badge?.ratio ? `${props.badge.label} ${props.badge.ratio}` : props.badge?.label ?? "");
  const hasScopeDrift = () => props.freshness?.scopeStatus === "scope_drift";
  const isMissingFile = () => props.freshness?.fileFreshness === "missing_file";
  const hasFileIssue = () => props.freshness?.fileFreshness === "stale_file" || isMissingFile();

  const driftDetailText = () => {
    const parts: string[] = [];
    if (props.freshness?.scopeDiffSummary) parts.push(props.freshness.scopeDiffSummary);
    if (props.freshness?.changedFiles?.length) parts.push(`${ledgerStr("axis.stale_file")}: ${props.freshness.changedFiles.slice(0, 2).join(", ")}`);
    if (props.freshness?.missingFiles?.length) parts.push(`${ledgerStr("axis.missing_file")}: ${props.freshness.missingFiles.slice(0, 2).join(", ")}`);
    return parts.join(" · ");
  };

  return (
    <View
      testID={`research-ledger-finding-${f().id}`}
      style={{ borderTopWidth: props.index > 0 ? 1 : 0, borderTopColor: palette().border, paddingTop: props.index > 0 ? SPACE.sm : 0, gap: SPACE.smOptical }}
    >
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.smOptical }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", fontWeight: "600", color: palette().inkSubtle }}>
          {f().id}
        </Text>
        <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
          {f().claim}
        </Text>
      </View>

      <If when={Boolean(f().facts)}>
        <ResearchFactChips
          facts={f().facts!}
          freshness={props.freshness}
          waivedVersion={f().scopeWaiver?.forScopeVersion}
          testIDPrefix={`research-ledger-facts-${f().id}`}
        />
      </If>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
        <MetaTag tone={f().verdictClass === "supported" ? "accent" : "default"}>
          {f().verdictClass === "supported" ? shellStr("inspector.ledger.classSupported") : shellStr("inspector.ledger.classExploratory")}
        </MetaTag>
        <If when={Boolean(props.badge) && isMismatch()}>
          <PressableRow
            testID={`research-ledger-cite-chip-${f().id}`}
            accessibilityLabel={`${f().id} ${props.badge?.label ?? ""}`}
            onPress={() => props.onToggleMismatch(f().id)}
            style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag }}
          >
            <UiIcon name={props.badge!.icon} size={12} color={props.badge!.color} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: props.badge!.color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {badgeText()}
            </Text>
          </PressableRow>
        </If>
        <If when={Boolean(props.badge) && !isMismatch()}>
          <View testID={`research-ledger-cite-chip-${f().id}`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs }}>
            <UiIcon name={props.badge!.icon} size={12} color={props.badge!.color} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: props.badge!.color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {badgeText()}
            </Text>
          </View>
        </If>
      </View>

      <If when={hasScopeDrift() || (hasFileIssue() && Boolean(driftDetailText()))}>
        <View testID={`research-ledger-drift-strip-${f().id}`} style={{ backgroundColor: isMissingFile() ? palette().destructiveSurface : palette().warnSurface, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, gap: SPACE.xs }}>
          <If when={Boolean(driftDetailText())}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: isMissingFile() ? palette().destructive : palette().warn }}>
              {driftDetailText()}
            </Text>
          </If>
          <If when={hasScopeDrift() && (Boolean(props.onWaiveScopeDrift) || Boolean(props.onRecalculateFinding))}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
              <If when={Boolean(props.onWaiveScopeDrift)}>
                <V2Button testID={`research-ledger-waive-btn-${f().id}`} variant="secondary" size="xs" disabled={props.busy} accessibilityLabel={ledgerStr("scope.waiveA11y")} onPress={() => props.onWaiveScopeDrift?.(f().id)}>
                  {ledgerStr("scope.waiveBtn")}
                </V2Button>
              </If>
              <If when={Boolean(props.onRecalculateFinding)}>
                <V2Button testID={`research-ledger-recalc-btn-${f().id}`} variant="ghost" size="xs" disabled={props.busy} accessibilityLabel={ledgerStr("scope.recalcA11y")} onPress={() => props.onRecalculateFinding?.(f())}>
                  {ledgerStr("scope.recalcBtn")}
                </V2Button>
              </If>
            </View>
          </If>
        </View>
      </If>

      <If when={Boolean(props.onUpdateHumanReview)}>
        <ResearchLedgerHumanReviewBar
          findingId={f().id}
          review={f().humanReview}
          validity={props.humanReviewValidity}
          busy={props.busy}
          onToggleDataVerified={(next) => props.onUpdateHumanReview?.(f().id, { dataVerified: next })}
          onToggleInterpretationEndorsed={(next) => props.onUpdateHumanReview?.(f().id, { interpretationEndorsed: next })}
        />
      </If>

      <If when={isMismatch() && props.showMismatch}>
        <View testID={`research-ledger-mismatch-detail-${f().id}`} style={{ backgroundColor: palette().destructiveSurface, borderRadius: RADIUS.tag, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical, gap: SPACE.xs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
            {shellStr("inspector.ledger.citeMismatchWarn")}
          </Text>
          <Each of={mismatched().map((cite, idx) => ({ key: `${cite.refId}:${cite.checkedAt}:${idx}`, cite }))} key={(item) => item.key}>
            {(item) => (
              <View style={{ gap: SPACE.xxs }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkMuted }}>{item().cite.refId}</Text>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink }}>{item().cite.snippet}</Text>
              </View>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
