import { Text, View } from "nsh";
import type {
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
  UiIcon,
  V2Button,
  type StatusTone,
  type UiIconName,
} from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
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
  readonly onToggleShowAll: () => void;
  readonly onToggleMismatch: (id: string) => void;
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
          {(entry) => {
            const finding = () => entry().finding;
            const badge = () => summarizeFindingCitations(finding());
            const isMismatch = () => badge()?.kind === "mismatch";
            const showMismatch = () => props.expandedMismatchId === finding().id;
            const mismatched = () => finding().citations.filter((c) => c.validationStatus === "mismatch");
            const badgeText = () => (badge()?.ratio ? `${badge()!.label} ${badge()!.ratio}` : badge()?.label ?? "");
            return (
              <View
                testID={`research-ledger-finding-${finding().id}`}
                style={{
                  borderTopWidth: entry().idx > 0 ? 1 : 0,
                  borderTopColor: palette().border,
                  paddingTop: entry().idx > 0 ? SPACE.sm : 0,
                  gap: SPACE.xs,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "flex-start", gap: SPACE.smOptical }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontFamily: "monospace",
                      fontWeight: "600",
                      color: palette().inkSubtle,
                    }}
                  >
                    {finding().id}
                  </Text>
                  <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink }}>
                    {finding().claim}
                  </Text>
                </View>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
                  <MetaTag tone={finding().verdictClass === "supported" ? "accent" : "default"}>
                    {finding().verdictClass === "supported"
                      ? shellStr("inspector.ledger.classSupported")
                      : shellStr("inspector.ledger.classExploratory")}
                  </MetaTag>
                  <If when={Boolean(badge()) && isMismatch()}>
                    <PressableRow
                      testID={`research-ledger-cite-chip-${finding().id}`}
                      accessibilityLabel={`${finding().id} ${badge()?.label ?? ""}`}
                      onPress={() => props.onToggleMismatch(finding().id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: SPACE.xs,
                        paddingHorizontal: SPACE.smOptical,
                        paddingVertical: SPACE.xxs,
                        borderRadius: RADIUS.tag,
                      }}
                    >
                      <UiIcon name={badge()!.icon} size={12} color={badge()!.color} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: badge()!.color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {badgeText()}
                      </Text>
                    </PressableRow>
                  </If>
                  <If when={Boolean(badge()) && !isMismatch()}>
                    <View
                      testID={`research-ledger-cite-chip-${finding().id}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: SPACE.xs,
                        paddingHorizontal: SPACE.smOptical,
                        paddingVertical: SPACE.xxs,
                      }}
                    >
                      <UiIcon name={badge()!.icon} size={12} color={badge()!.color} />
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: badge()!.color, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                        {badgeText()}
                      </Text>
                    </View>
                  </If>
                </View>
                <If when={isMismatch() && showMismatch()}>
                  <View
                    testID={`research-ledger-mismatch-detail-${finding().id}`}
                    style={{
                      backgroundColor: palette().destructiveSurface,
                      borderRadius: RADIUS.tag,
                      paddingHorizontal: SPACE.sm,
                      paddingVertical: SPACE.smOptical,
                      gap: SPACE.xs,
                    }}
                  >
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>
                      {shellStr("inspector.ledger.citeMismatchWarn")}
                    </Text>
                    <Each
                      of={mismatched().map((cite, idx) => ({ key: `${cite.refId}:${cite.checkedAt}:${idx}`, cite }))}
                      key={(item) => item.key}
                    >
                      {(item) => (
                        <View style={{ gap: SPACE.xxs }}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkMuted }}>
                            {item().cite.refId}
                          </Text>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink }}>
                            {item().cite.snippet}
                          </Text>
                        </View>
                      )}
                    </Each>
                  </View>
                </If>
              </View>
            );
          }}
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
