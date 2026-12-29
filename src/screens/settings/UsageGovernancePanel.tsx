import { signal, Text, View } from "nsh";
import type {
  DroneClient,
  UsageCategory,
  UsageCleanupCandidate,
  UsageRecommendation,
  UsageStatsReport,
} from "../../client";
import { language } from "../../i18n";
import { InlineCount, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { IdleCapabilityCleanupCard } from "./IdleCapabilityCleanupCard";
import { settingsT } from "./strings";
import { waveC3T } from "./strings-wave-c3";

export function usageCategoryBadge(cat: UsageCategory): string {
  switch (cat) {
    case "skills": return settingsT("usageCatSkills");
    case "mcp": return settingsT("usageCatMcp");
    case "connectors": return settingsT("usageCatConnectors");
    case "plugins": return settingsT("usageCatPlugins");
    case "tools": return settingsT("usageCatTools");
    case "ui": return settingsT("usageCatUi");
    default: return settingsT("usageCatAll");
  }
}

export const recommendationKey = (r: UsageRecommendation) => `${r.kind}:${r.category}:${r.key}`;

/** Number of governance items (idle cleanup candidates + low-use suggestions) a report carries. */
export function governanceCount(report: UsageStatsReport | null, ignored: ReadonlySet<string> = new Set()): number {
  if (!report) return 0;
  const recs = (report.recommendations ?? []).filter((r) => !ignored.has(recommendationKey(r)));
  return (report.cleanupCandidates ?? []).length + recs.length;
}

export interface UsageGovernancePanelProps {
  readonly client: DroneClient;
  readonly candidates: readonly UsageCleanupCandidate[];
  readonly recommendations: readonly UsageRecommendation[];
  readonly pending: boolean;
  readonly formatKeyLabel: (category: UsageCategory, key: string, zh: boolean) => string;
  readonly onRefresh: () => void;
  /** Ignored suggestion keys; owned by the caller so the entry count stays in sync. */
  readonly ignored: ReadonlySet<string>;
  readonly onIgnore: (key: string) => void;
}

/** Proposal-style governance list: idle capability cleanup plus low-use suggestions. */
export function UsageGovernancePanel(props: UsageGovernancePanelProps) {
  const isZh = () => language() === "zh";
  const recs = () => props.recommendations.filter((r) => !props.ignored.has(recommendationKey(r)));

  return (
    <View testID="usage-governance-panel" style={{ gap: SPACE.md }}>
      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}>{waveC3T("govSubtitle")}</Text>

      <IdleCapabilityCleanupCard
        client={props.client}
        candidates={props.candidates}
        pending={props.pending}
        onRefresh={props.onRefresh}
      />

      <If when={recs().length > 0}>
        <View testID="usage-recommendations-section" style={{ gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>{waveC3T("govRecTitle")}</Text>
            <InlineCount count={recs().length} />
          </View>
          <Each of={recs()} key={recommendationKey}>
            {(rec) => {
              const isPromote = () => rec().kind === "promote";
              return (
                <View
                  testID={`usage-rec-${rec().kind}-${rec().key}`}
                  style={{
                    gap: SPACE.smOptical,
                    paddingHorizontal: SPACE.mdOptical,
                    paddingVertical: SPACE.sm,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
                    <StatusChip tone={isPromote() ? "ok" : "warn"}>
                      {isPromote() ? settingsT("usageRecPromoteBadge") : settingsT("usageRecRetireBadge")}
                    </StatusChip>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                      {props.formatKeyLabel(rec().category, rec().key, isZh())}
                    </Text>
                    <MetaTag>{usageCategoryBadge(rec().category)}</MetaTag>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                    <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, numberOfLines: 2, textOverflow: "ellipsis" }}>
                      {rec().reason}
                    </Text>
                    <V2Button
                      testID={`usage-rec-ignore-${rec().key}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => props.onIgnore(recommendationKey(rec()))}
                    >
                      {waveC3T("govRecIgnore")}
                    </V2Button>
                  </View>
                </View>
              );
            }}
          </Each>
        </View>
      </If>

      <If when={props.candidates.length === 0 && recs().length === 0}>
        <Text testID="usage-governance-empty" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
          {waveC3T("govEmpty")}
        </Text>
      </If>
    </View>
  );
}

/** Shared ignore set for low-use suggestions (session-scoped, survives inspector re-opens). */
export const ignoredRecommendations = signal<ReadonlySet<string>>(new Set());
export const ignoreRecommendation = (key: string) =>
  ignoredRecommendations.set(new Set([...ignoredRecommendations(), key]));
