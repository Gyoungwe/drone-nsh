import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  BotSquadronMember,
  ComputeHost,
  ComputeJob,
  DroneClient,
  ScheduleEntry,
} from "../../client";
import { language } from "../../i18n";
import { UnderlineTabs, type UnderlineTabItem } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { BotSquadronTab } from "./BotSquadronTab";
import { ComputeTab } from "./ComputeTab";
import { SchedulesTab } from "./SchedulesTab";
import { opsT } from "./strings";

export type SquadronTabId = "bots" | "schedules" | "compute";

export interface SquadronScheduleScreenProps {
  client: DroneClient;
  activeTab?: SquadronTabId;
  onTabChange?: (tab: SquadronTabId) => void;
  onSelectBot?: (botId: InsectId) => void;
  testID?: string;
}

/**
 * First-class "Squadron & Schedule" main-stage screen.
 * Elevates the 5-insect bot squadron, scheduled cruises, and SSH/Slurm compute hosts & jobs
 * out of the narrow drawer into a spacious Paper & Ink workspace.
 */
export function SquadronScheduleScreen(props: SquadronScheduleScreenProps) {
  const internalTab = signal<SquadronTabId>(props.activeTab ?? "bots");
  const bots = signal<BotSquadronMember[]>([]);
  const schedules = signal<ScheduleEntry[]>([]);
  const hosts = signal<ComputeHost[]>([]);
  const jobs = signal<ComputeJob[]>([]);
  const loading = signal(false);

  const currentTab = () => props.activeTab ?? internalTab();
  const setTab = (next: SquadronTabId) => {
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
  };

  effect(() => {
    const client = props.client;
    let cancelled = false;
    loading.set(true);

    void Promise.all([
      client.ops.listBots(),
      client.ops.listSchedules(),
      client.ops.listHosts(),
      client.ops.listJobs(),
    ])
      .then(([nextBots, nextSchedules, nextHosts, nextJobs]) => {
        if (cancelled) return;
        bots.set(nextBots);
        schedules.set(nextSchedules);
        hosts.set(nextHosts);
        jobs.set(nextJobs);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) loading.set(false);
      });

    const unsubscribe = client.events.subscribe((event) => {
      if (cancelled) return;
      if (event.type === "job_updated") {
        const updated = event.job;
        const current = jobs();
        const exists = current.some((j) => j.id === updated.id);
        jobs.set(
          exists
            ? current.map((j) => (j.id === updated.id ? { ...j, ...updated } : j))
            : [updated, ...current],
        );
      } else if (event.type === "permission_resolved") {
        void client.ops
          .listBots()
          .then((nextBots) => {
            if (!cancelled) bots.set(nextBots);
          })
          .catch(() => {});
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  });

  const tabs = (): UnderlineTabItem<SquadronTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    { id: "compute", label: opsT("tabCompute"), count: jobs().length },
  ];

  const handleToggleSchedule = (scheduleId: string, enabled: boolean) => {
    schedules.set(
      schedules().map((entry) => (entry.id === scheduleId ? { ...entry, enabled } : entry)),
    );
  };

  const isZh = () => language() === "zh";

  return (
    <View
      testID={props.testID ?? "squadron-schedule-screen"}
      style={{
        flex: 1,
        backgroundColor: palette().canvas,
        padding: 18,
        gap: 14,
      }}
    >
      <View
        style={{
          flex: 1,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
          paddingHorizontal: 20,
          paddingTop: 16,
          gap: 14,
        }}
      >
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
            {isZh() ? "编队与日程" : "Squadron & Schedule"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {isZh()
              ? "5 昆虫编队协同交接、定时科研巡航与 SSH / Slurm 算力集群作业监控"
              : "5-insect squadron handoffs, scheduled research cruises, and SSH / Slurm compute monitoring"}
          </Text>
        </View>

        <UnderlineTabs
          testID="squadron-screen-tabs"
          ariaLabel={opsT("tabsAria")}
          tabs={tabs()}
          value={currentTab()}
          onChange={setTab}
        />

        <If when={loading() && bots().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("loading")}</Text>
        </If>

        <Scroll style={{ flex: 1 }} contentStyle={{ paddingBottom: 20 }}>
          <If when={currentTab() === "bots"}>
            <BotSquadronTab
              bots={bots()}
              onSelectBot={(botId) => props.onSelectBot?.(botId)}
            />
          </If>
          <If when={currentTab() === "schedules"}>
            <SchedulesTab
              schedules={schedules()}
              onToggleSchedule={handleToggleSchedule}
            />
          </If>
          <If when={currentTab() === "compute"}>
            <ComputeTab hosts={hosts()} jobs={jobs()} />
          </If>
        </Scroll>
      </View>
    </View>
  );
}
