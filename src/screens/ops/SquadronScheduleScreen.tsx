import { createOpsActions, mergeJob } from "./actions";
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
  /** Center stage width in points for responsive narrow layout (< 720px). */
  stageWidth?: number;
  activeTab?: SquadronTabId;
  onTabChange?: (tab: SquadronTabId) => void;
  onSelectBot?: (botId: InsectId) => void;
  onChatWithBot?: (botId: InsectId) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
  /** Refresh assignments after changes to models or bot documents. */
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
  const permissionRevision = signal(0);
  let opsEpoch = 0;

  const currentTab = () => props.activeTab ?? internalTab();
  const setTab = (next: SquadronTabId) => {
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
  };

  effect(() => {
    const client = props.client;
    opsEpoch += 1;
    let cancelled = false;

    void Promise.all([
      client.ops.listSchedules(),
      client.ops.listHosts(),
      client.ops.listJobs(),
    ])
      .then(([nextSchedules, nextHosts, nextJobs]) => {
        if (cancelled) return;
        schedules.set(nextSchedules);
        hosts.set(nextHosts);
        jobs.set(nextJobs);
      })
      .catch(() => {});

    const unsubscribe = client.events.subscribe((event) => {
      if (cancelled) return;
      if (event.type === "job_updated") {
        jobs.update(rows => mergeJob(rows, event.job));
      } else if (event.type === "permission_resolved") {
        permissionRevision.update(n => n + 1);
      }
    });

    return () => {
      cancelled = true;
      opsEpoch += 1;
      unsubscribe();
    };
  });

  effect(() => {
    // A single effect owns initial and subsequent reads. Discard late replies
    // after a newer model save, permission change, or connection replaces it.
    void props.revision;
    permissionRevision();
    loading.set(true);
    let cancelled = false;
    void props.client.ops
      .listBots()
      .then((nextBots) => {
        if (!cancelled) bots.set(nextBots);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) loading.set(false);
      });
    return () => {
      cancelled = true;
    };
  });

  const activeJobCount = () =>
    jobs().filter((j) => j.state === "running" || j.state === "queued").length;

  const tabs = (): UnderlineTabItem<SquadronTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    {
      id: "compute",
      label: opsT("tabCompute"),
      count: activeJobCount() > 0 ? activeJobCount() : hosts().length,
    },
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

  const actions = createOpsActions(props, { bots, schedules, jobs, hosts, epoch: () => opsEpoch });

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

        <Scroll style={{ flex: 1 }} contentStyle={{ paddingBottom: PAGE.scrollBottom, gap: PAGE.gap }}>
          <If when={currentTab() === "bots"}>
            <BotSquadronTab
              models={props.models}
              stageWidth={props.stageWidth}
              onSaveModel={props.client.ops.setBotModel ? saveBotModel : undefined}
              bots={bots()}
              onSelectBot={(botId) => props.onSelectBot?.(botId)}
              onChatWithBot={props.onChatWithBot}
              onEditBotDoc={props.onEditBotDoc}
              onSaveBotDoc={actions.handleSaveBotDoc}
            />
          </If>
          <If when={currentTab() === "schedules"}>
            <SchedulesTab
              schedules={schedules()}
              onToggleSchedule={actions.handleToggleSchedule}
              onCreateSchedule={actions.handleCreateSchedule}
              onUpdateSchedule={actions.handleUpdateSchedule}
              onUpdateScheduleRhythm={actions.handleUpdateScheduleRhythm}
              onTriggerScheduleNow={actions.handleTriggerScheduleNow}
              onDeleteSchedule={actions.handleDeleteSchedule}
            />
          </If>
          <If when={currentTab() === "compute"}>
            <ComputeTab
              hosts={hosts()}
              jobs={jobs()}
              onAddHost={actions.handleAddHost}
              onUpdateHost={props.client.ops.updateHost ? actions.handleUpdateHost : undefined}
              onDeleteHost={props.client.ops.deleteHost ? actions.handleDeleteHost : undefined}
              ops={props.client.ops}
              onCancelJob={actions.handleCancelJob}
              onGetJobLog={jobId => props.client.ops.getJobLog(jobId)}
              onInspectJobLog={props.onInspectJobLog}
            />
          </If>
        </Scroll>
      </View>
    </View>
  );
}
