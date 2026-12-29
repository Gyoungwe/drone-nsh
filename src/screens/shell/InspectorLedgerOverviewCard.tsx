import { Text, View } from "nsh";
import { countPendingLedgerReviews, isResearchLedgerEmpty, type ResearchLedgerSnapshot } from "../../client";
import { PressableRow, UiIcon } from "../../primitives";
import { accentSoft, CARBON_DENSITY, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { InspectorSectionShell } from "./InspectorSectionShell";
import { ledgerStr } from "./ledger-strings";

export interface InspectorLedgerOverviewCardProps {
  readonly projectDir?: string;
  readonly snapshot: ResearchLedgerSnapshot | null;
  readonly onOpenLedger: () => void;
}

/**
 * Research Ledger Overview section unified with `InspectorSectionShell` + 36px `PressableRow`.
 * Hidden cleanly on non-project chats.
 */
export function InspectorLedgerOverviewCard(props: InspectorLedgerOverviewCardProps) {
  const hasProject = () => Boolean(props.projectDir?.trim());
  const empty = () => isResearchLedgerEmpty(props.snapshot);
  const findingCount = () => props.snapshot?.findings?.length ?? 0;
  const pendingReviews = () => {
    const base = countPendingLedgerReviews(props.snapshot);
    return props.snapshot?.pendingScopeChange ? Math.max(1, base) : base;
  };
  const hasAlert = () => !empty() && pendingReviews() > 0;

  const summaryText = () => {
    if (empty()) return ledgerStr("overview.emptyAction");
    const findingsPart = `${findingCount()} ${ledgerStr("overview.findingsUnit")}`;
    const pending = pendingReviews();
    if (pending > 0) return `${findingsPart} · ${pending} ${ledgerStr("overview.pendingReviewUnit")}`;
    const ver = props.snapshot?.activeScope?.scopeVersion;
    return ver ? `v${ver} · ${findingsPart}` : findingsPart;
  };

  return (
    <If when={hasProject()}>
      <InspectorSectionShell
        testID="inspector-ledger-overview-row"
        title={ledgerStr("overview.title")}
        count={!empty() ? findingCount() : undefined}
        alertLabel={hasAlert() ? `${pendingReviews()} ${ledgerStr("overview.pendingReviewUnit")}` : undefined}
      >
        <PressableRow
          testID="inspector-ledger-overview-btn"
          accessibilityLabel={`${ledgerStr("overview.title")} · ${summaryText()} · ${ledgerStr("overview.openA11y")}`}
          radius={RADIUS.control}
          onPress={props.onOpenLedger}
          style={{
            minHeight: CARBON_DENSITY.short.row,
            paddingHorizontal: SPACE.sm,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
            <UiIcon name={hasAlert() ? "alert-triangle" : "book-open"} size={14} color={hasAlert() ? palette().warn : palette().inkMuted} />
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {ledgerStr("overview.openA11y")}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
            <View
              testID="inspector-ledger-overview-pill"
              style={{
                paddingHorizontal: SPACE.smOptical,
                paddingVertical: SPACE.xxs,
                borderRadius: RADIUS.tag,
                backgroundColor: hasAlert() ? palette().warnSurface : empty() ? palette().surfaceSubtle : accentSoft(),
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontWeight: "600",
                  color: hasAlert() ? palette().warn : empty() ? palette().inkMuted : palette().accent,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                  numberOfLines: 1,
                  textOverflow: "ellipsis",
                }}
              >
                {summaryText()}
              </Text>
            </View>
            <UiIcon name="chevron-right" size={13} color={palette().inkSubtle} />
          </View>
        </PressableRow>
      </InspectorSectionShell>
    </If>
  );
}
