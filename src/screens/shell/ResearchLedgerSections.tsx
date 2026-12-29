import { Text, View } from "nsh";
import type {
  FindingFreshnessEval,
  HumanReviewValidity,
  ResearchLedgerFinding,
  ResearchLedgerHypothesis,
  ResearchLedgerHypothesisStatus,
  ResearchLedgerNullCheck,
  ResearchLedgerSnapshot,
  ResearchLedgerVerdict,
} from "../../client";
import {
  CardFrame,
  MetaTag,
  PressableRow,
  StatusChip,
  V2Button,
  type StatusTone,
  type UiIconName,
} from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { ResearchLedgerFactRow } from "./ResearchLedgerFactRow";
import { shellStr } from "./strings";

export const LEDGER_PREVIEW_LIMIT = 4;

export interface VerdictVisual {
  readonly tone: StatusTone;
  readonly label: string;
  readonly meta: string;
}

export interface CitationBadgeSummary {
  readonly kind: "verified" | "mismatch" | "unchecked";
  readonly icon: UiIconName;
  readonly color: string;
  readonly label: string;
  readonly ratio?: string;
}

function latestNullCheck(checks: readonly ResearchLedgerNullCheck[]): ResearchLedgerNullCheck | null {
  return checks.length > 0 ? checks[checks.length - 1] ?? null : null;
}

export function resolveVerdictVisual(snapshot: ResearchLedgerSnapshot, zh: boolean): VerdictVisual {
  const verdict: ResearchLedgerVerdict = snapshot.currentVerdict;
  if (verdict === "signal_detected") {
    const nc = latestNullCheck(snapshot.nullChecks);
    const meta = nc
      ? zh
        ? `${nc.permutations} 次置换 · ${nc.independentUnit}`
        : `${nc.permutations} permutations · ${nc.independentUnit}`
      : (snapshot.verdictRationale ?? "");
    return { tone: "ok", label: shellStr("inspector.ledger.verdictSignal"), meta };
  }
  if (verdict === "no_signal_detected") {
    return {
      tone: "idle",
      label: shellStr("inspector.ledger.verdictNoSignal"),
      meta: shellStr("inspector.ledger.verdictNoSignalHint"),
    };
  }
  return {
    tone: "warn",
    label: shellStr("inspector.ledger.verdictNotTested"),
    meta: snapshot.verdictRationale?.trim() || shellStr("inspector.ledger.verdictNotTestedHint"),
  };
}

export function hypothesisTone(status: ResearchLedgerHypothesisStatus): { tone: StatusTone; label: string } {
  switch (status) {
    case "testing":
      return { tone: "working", label: shellStr("inspector.ledger.statusTesting") };
    case "supported":
      return { tone: "ok", label: shellStr("inspector.ledger.statusSupported") };
    case "rejected":
      return { tone: "err", label: shellStr("inspector.ledger.statusRejected") };
    default:
      return { tone: "idle", label: shellStr("inspector.ledger.statusPending") };
  }
}

export function summarizeFindingCitations(finding: ResearchLedgerFinding): CitationBadgeSummary | null {
  const cites = finding.citations;
  if (!cites || cites.length === 0) return null;
  const p = palette();
  if (cites.some((c) => c.validationStatus === "mismatch")) {
    return { kind: "mismatch", icon: "alert-triangle", color: p.destructive, label: shellStr("inspector.ledger.citeMismatch") };
  }
  const verified = cites.filter(
    (c) => c.validationStatus === "verified" || c.validationStatus === "verified_normalized",
  ).length;
  if (verified === cites.length) {
    return {
      kind: "verified",
      icon: "check",
      color: p.ok,
      label: shellStr("inspector.ledger.citeVerified"),
      ratio: `${verified}/${cites.length}`,
    };
  }
  return { kind: "unchecked", icon: "circle-dashed", color: p.idle, label: shellStr("inspector.ledger.citeUnchecked") };
}

export function ResearchLedgerHypothesesSection(props: {
  readonly items: readonly ResearchLedgerHypothesis[];
  readonly showAll: boolean;
  readonly expandedId: string | null;
  readonly onToggleShowAll: () => void;
  readonly onToggleExpand: (id: string) => void;
}) {
  const visible = () =>
    (props.showAll ? props.items : props.items.slice(0, LEDGER_PREVIEW_LIMIT)).map((hyp, idx) => ({ hyp, idx }));

  return (
    <CardFrame
      density="compact"
      testID="research-ledger-hypotheses"
      title={shellStr("inspector.ledger.hypothesesTitle")}
      trailing={<MetaTag>{String(props.items.length)}</MetaTag>}
    >
      <View style={{ gap: SPACE.xs }}>
        <Each of={visible()} key={(entry) => entry.hyp.id}>
          {(entry) => {
            const hyp = () => entry().hyp;
            const expanded = () => props.expandedId === hyp().id;
            const st = () => hypothesisTone(hyp().status);
            return (
              <View
                style={{
                  borderTopWidth: entry().idx > 0 ? 1 : 0,
                  borderTopColor: palette().border,
                  paddingTop: entry().idx > 0 ? SPACE.xs : 0,
                }}
              >
                <PressableRow
                  testID={`research-ledger-hyp-${hyp().id}`}
                  accessibilityLabel={`${hyp().id} ${hyp().statement}`}
                  onPress={() => props.onToggleExpand(hyp().id)}
                  style={{ paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xs, gap: SPACE.xxs }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        fontFamily: "monospace",
                        fontWeight: "600",
                        color: palette().inkSubtle,
                      }}
                    >
                      {hyp().id}
                    </Text>
                    <Text
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        color: palette().ink,
                        numberOfLines: expanded() ? undefined : 1,
                        textOverflow: expanded() ? undefined : "ellipsis",
                      }}
                    >
                      {hyp().statement}
                    </Text>
                    <StatusChip tone={st().tone} testID={`research-ledger-hyp-status-${hyp().id}`}>
                      {st().label}
                    </StatusChip>
                  </View>
                  <If when={hyp().status === "rejected" && Boolean(hyp().rejectionReason)}>
                    <Text
                      testID={`research-ledger-hyp-rejection-${hyp().id}`}
                      style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}
                    >
                      {`${hyp().rejectionReason} · ${shellStr("inspector.ledger.rejectedHint")}`}
                    </Text>
                  </If>
                </PressableRow>
              </View>
            );
          }}
        </Each>
        <If when={props.items.length > LEDGER_PREVIEW_LIMIT}>
          <View style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.xs, alignItems: "flex-start" }}>
            <V2Button testID="research-ledger-hyp-more" variant="ghost" size="xs" onPress={props.onToggleShowAll}>
              {props.showAll ? shellStr("inspector.ledger.showLess") : `${shellStr("inspector.ledger.showMore")} (${props.items.length})`}
            </V2Button>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}

export function ResearchLedgerFindingsSection(props: {
  readonly items: readonly ResearchLedgerFinding[];
  readonly showAll: boolean;
  readonly expandedMismatchId: string | null;
  readonly freshnessByFindingId?: Readonly<Record<string, FindingFreshnessEval>>;
  readonly humanReviewValidityByFindingId?: Readonly<Record<string, HumanReviewValidity>>;
  readonly busy?: boolean;
  readonly onToggleShowAll: () => void;
  readonly onToggleMismatch: (id: string) => void;
  readonly onUpdateHumanReview?: (findingId: string, patch: { readonly dataVerified?: boolean; readonly interpretationEndorsed?: boolean }) => void;
  readonly onWaiveScopeDrift?: (findingId: string) => void;
  readonly onRecalculateFinding?: (finding: ResearchLedgerFinding) => void;
}) {
  const visible = () =>
    (props.showAll ? props.items : props.items.slice(0, LEDGER_PREVIEW_LIMIT)).map((finding, idx) => ({ finding, idx }));

  return (
    <CardFrame
      density="compact"
      testID="research-ledger-findings"
      title={shellStr("inspector.ledger.findingsTitle")}
      trailing={<MetaTag>{String(props.items.length)}</MetaTag>}
    >
      <View style={{ gap: SPACE.sm }}>
        <Each of={visible()} key={(entry) => entry.finding.id}>
          {(entry) => (
            <ResearchLedgerFactRow
              finding={entry().finding}
              index={entry().idx}
              badge={summarizeFindingCitations(entry().finding)}
              showMismatch={props.expandedMismatchId === entry().finding.id}
              freshness={props.freshnessByFindingId?.[entry().finding.id]}
              humanReviewValidity={props.humanReviewValidityByFindingId?.[entry().finding.id]}
              busy={props.busy}
              onToggleMismatch={props.onToggleMismatch}
              onUpdateHumanReview={props.onUpdateHumanReview}
              onWaiveScopeDrift={props.onWaiveScopeDrift}
              onRecalculateFinding={props.onRecalculateFinding}
            />
          )}
        </Each>
        <If when={props.items.length > LEDGER_PREVIEW_LIMIT}>
          <View style={{ borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.xs, alignItems: "flex-start" }}>
            <V2Button testID="research-ledger-finding-more" variant="ghost" size="xs" onPress={props.onToggleShowAll}>
              {props.showAll ? shellStr("inspector.ledger.showLess") : `${shellStr("inspector.ledger.showMore")} (${props.items.length})`}
            </V2Button>
          </View>
        </If>
      </View>
    </CardFrame>
  );
}
