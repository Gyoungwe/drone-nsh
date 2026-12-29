import { effect, signal, Text, View } from "nsh";
import type { DroneClient, UsageStatsReport } from "../../client";
import { CountBadge, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { waveC3T } from "./strings-wave-c3";
import {
  governanceCount,
  ignoredRecommendations,
  ignoreRecommendation,
  UsageGovernancePanel,
} from "./UsageGovernancePanel";
import { formatUsageKeyLabel } from "./usage-format";

export interface UsageGovernanceInspectorProps {
  readonly client: DroneClient;
  /** Called after a cleanup action so the usage dashboard can refresh. */
  readonly onChanged?: () => void;
  readonly onClose: () => void;
}

/** Right-inspector view of capability governance proposals, opened from the usage dashboard. */
export function UsageGovernanceInspector(props: UsageGovernanceInspectorProps) {
  const report = signal<UsageStatsReport | null>(null);
  const loading = signal(true);
  const failed = signal(false);
  const revision = signal(0);

  effect(() => {
    revision();
    const fetchStats = props.client.settings.getUsageStats;
    let alive = true;
    if (typeof fetchStats !== "function") {
      loading.set(false);
      failed.set(true);
      return;
    }
    loading.set(true);
    void fetchStats({ range: "30d" }).then(
      (next) => {
        if (!alive) return;
        report.set(next);
        failed.set(false);
        loading.set(false);
      },
      () => {
        if (!alive) return;
        failed.set(report() === null);
        loading.set(false);
      },
    );
    return () => {
      alive = false;
    };
  });

  return (
    <View testID="inspector-governance" style={{ gap: SPACE.md, padding: SPACE.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexShrink: 1, minWidth: 0 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>{waveC3T("govTitle")}</Text>
          <CountBadge count={governanceCount(report(), ignoredRecommendations())} />
        </View>
        <V2Button testID="inspector-governance-close" variant="ghost" size="xs" onPress={props.onClose}>
          {waveC3T("govClose")}
        </V2Button>
      </View>

      <If when={loading() && report() === null}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{waveC3T("govLoading")}</Text>
      </If>
      <If when={failed()}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().warn }}>{waveC3T("govLoadFailed")}</Text>
      </If>
      <If when={report() !== null}>
        <UsageGovernancePanel
          client={props.client}
          candidates={report()?.cleanupCandidates ?? []}
          recommendations={report()?.recommendations ?? []}
          pending={loading()}
          formatKeyLabel={formatUsageKeyLabel}
          ignored={ignoredRecommendations()}
          onIgnore={ignoreRecommendation}
          onRefresh={() => {
            revision.update((n) => n + 1);
            props.onChanged?.();
          }}
        />
      </If>
    </View>
  );
}
