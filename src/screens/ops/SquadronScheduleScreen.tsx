import { pageStyle, PAGE } from "../../theme/page";
import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  BotSquadronMember,
  ModelInfo,
  ComputeHost,
  ComputeJob,
  DroneClient,
  ScheduleEntry,
} from "../../client";
import { UnderlineTabs, type UnderlineTabItem } from "../../primitives";
import { palette, type InsectId } from "../../theme";
import { BotSquadronTab } from "./BotSquadronTab";
import { ComputeTab } from "./ComputeTab";
import { SchedulesTab } from "./SchedulesTab";
import { opsT } from "./strings";

export type SquadronTabId = "bots" | "schedules" | "compute";

export interface SquadronScheduleScreenProps {
  client: DroneClient;
  models?: readonly ModelInfo[];
  activeTab?: SquadronTabId;
  onTabChange?: (tab: SquadronTabId) => void;
  onSelectBot?: (botId: InsectId) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onInspectJobLog?: (job: ComputeJob, logText: string) => void;
  /** Optional revision counter bumped when a bot doc is saved from an external inspector. */
  revision?: number;
  testID?: string;
}

/**
 * First-class "Squadron & Schedule" main-stage screen.
 * Elevates the 5-insect bot squadron (SOUL/MEMORY docs, runs & handoffs),
 * structured schedule management, and focused SSH/Slurm compute hosts & commands.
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

  effect(() => {
    const rev = props.revision;
    if (!rev) return;
    let cancelled = false;
    void props.client.ops
      .listBots()
      .then((nextBots) => {
        if (!cancelled) bots.set(nextBots);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  });

  const tabs = (): UnderlineTabItem<SquadronTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    { id: "compute", label: opsT("tabCompute"), count: jobs().length },
  ];

  const saveBotModel = async (id: InsectId, model: string | null) => {
    const client = props.client;
    if (!client.ops.setBotModel) return;
    await client.ops.setBotModel(id, model);
    // Re-read the authoritative assignment, including a concurrent model deselection.
    const updated = (await client.ops.listBots()).find(b => b.id === id);
    if (client !== props.client) return;
    if (!updated || updated.model === undefined) throw new Error("Missing assistant model");
    bots.update(rows => rows.map(b => b.id === id ? updated : b));
  };

  const handleSaveBotDoc = async (
    botId: InsectId,
    kind: "soul" | "memory",
    content: string,
  ): Promise<BotSquadronMember> => {
    const updated = await props.client.ops.updateBotDoc(botId, kind, content);
    bots.set(bots().map((b) => (b.id === updated.id ? updated : b)));
    return updated;
  };

  const handleToggleSchedule = (scheduleId: string, enabled: boolean) => {
    schedules.set(
      schedules().map((entry) => (entry.id === scheduleId ? { ...entry, enabled } : entry)),
    );
    void props.client.ops
      .updateSchedule(scheduleId, { enabled })
      .then((updated) => {
        schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
      })
      .catch(() => {});
  };

  const handleCreateSchedule = async (input: {
    botId: InsectId;
    title: string;
    rhythm: string;
  }): Promise<ScheduleEntry> => {
    const created = await props.client.ops.createSchedule(input);
    schedules.set([...schedules(), created]);
    return created;
  };

  const handleUpdateScheduleRhythm = async (
    scheduleId: string,
    rhythm: string,
  ): Promise<ScheduleEntry> => {
    const updated = await props.client.ops.updateSchedule(scheduleId, { rhythm });
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleTriggerScheduleNow = async (scheduleId: string): Promise<ScheduleEntry> => {
    const updated = await props.client.ops.triggerScheduleNow(scheduleId);
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleDeleteSchedule = async (scheduleId: string): Promise<void> => {
    await props.client.ops.deleteSchedule(scheduleId);
    schedules.set(schedules().filter((entry) => entry.id !== scheduleId));
  };

  const handleAddHost = async (input: {
    label: string;
    address: string;
    scheduler: "slurm" | "ssh";
  }): Promise<ComputeHost> => {
    const created = await props.client.ops.addHost(input);
    hosts.set([...hosts(), created]);
    return created;
  };

  const handleTestHost = (hostId: string) => props.client.ops.testHost(hostId);

  const handleCancelJob = async (jobId: string): Promise<ComputeJob> => {
    const updated = await props.client.ops.cancelJob(jobId);
    jobs.set(jobs().map((j) => (j.id === updated.id ? updated : j)));
    return updated;
  };

  const handleGetJobLog = (jobId: string) => props.client.ops.getJobLog(jobId);

  return (
    <View
      testID={props.testID ?? "squadron-schedule-screen"}
      style={pageStyle()}
    >
      <View style={{ flex: 1, gap: PAGE.gap }}>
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

        <Scroll style={{ flex: 1 }} contentStyle={{ paddingBottom: 20, gap: PAGE.gap }}>
          <If when={currentTab() === "bots"}>
            <BotSquadronTab
              models={props.models}
              onSaveModel={props.client.ops.setBotModel ? saveBotModel : undefined}
              bots={bots()}
              onSelectBot={(botId) => props.onSelectBot?.(botId)}
              onEditBotDoc={props.onEditBotDoc}
              onSaveBotDoc={handleSaveBotDoc}
            />
          </If>
          <If when={currentTab() === "schedules"}>
            <SchedulesTab
              schedules={schedules()}
              onToggleSchedule={handleToggleSchedule}
              onCreateSchedule={handleCreateSchedule}
              onUpdateScheduleRhythm={handleUpdateScheduleRhythm}
              onTriggerScheduleNow={handleTriggerScheduleNow}
              onDeleteSchedule={handleDeleteSchedule}
            />
          </If>
          <If when={currentTab() === "compute"}>
            <ComputeTab
              hosts={hosts()}
              jobs={jobs()}
              onAddHost={handleAddHost}
              onTestHost={handleTestHost}
              onCancelJob={handleCancelJob}
              onGetJobLog={handleGetJobLog}
              onInspectJobLog={props.onInspectJobLog}
            />
          </If>
        </Scroll>
      </View>
    </View>
  );
}
