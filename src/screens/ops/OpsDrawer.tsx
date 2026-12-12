import { effect, Scroll, signal, Text, View } from "nsh";
import type {
  BotSquadronMember,
  ComputeHost,
  ComputeJob,
  DroneClient,
  ProjectSpace,
  ScheduleEntry,
} from "../../client";
import { EditorialSheet, UnderlineTabs, type UnderlineTabItem } from "../../primitives";
import { palette, type InsectId } from "../../theme";
import { BotSquadronTab } from "./BotSquadronTab";
import { ComputeTab } from "./ComputeTab";
import { ProjectsTab } from "./ProjectsTab";
import { SchedulesTab } from "./SchedulesTab";
import { opsT } from "./strings";

export type OpsTabId = "bots" | "projects" | "schedules" | "compute";

export interface OpsDrawerProps {
  open: boolean;
  onClose: () => void;
  client: DroneClient;
  initialTab?: OpsTabId;
  onSelectBot?: (botId: InsectId) => void;
  onSelectProject?: (project: ProjectSpace) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onInspectJobLog?: (job: ComputeJob, logText: string) => void;
  testID?: string;
}

/**
 * Unified 120fps Operations Drawer consolidating Bot Squadron, Project Spaces,
 * Schedules, and SSH/Slurm Compute Hosts & Jobs inside `EditorialSheet`.
 */
export function OpsDrawer(props: OpsDrawerProps) {
  const activeTab = signal<OpsTabId>(props.initialTab ?? "bots");
  const bots = signal<BotSquadronMember[]>([]);
  const projects = signal<ProjectSpace[]>([]);
  const schedules = signal<ScheduleEntry[]>([]);
  const hosts = signal<ComputeHost[]>([]);
  const jobs = signal<ComputeJob[]>([]);
  const loading = signal(false);

  effect(() => {
    if (props.initialTab) {
      activeTab.set(props.initialTab);
    }
  });

  effect(() => {
    const client = props.client;
    if (!props.open) return;

    let cancelled = false;
    loading.set(true);

    void Promise.all([
      client.ops.listBots(),
      client.ops.listProjects(),
      client.ops.listSchedules(),
      client.ops.listHosts(),
      client.ops.listJobs(),
    ])
      .then(([nextBots, nextProjects, nextSchedules, nextHosts, nextJobs]) => {
        if (cancelled) return;
        bots.set(nextBots);
        projects.set(nextProjects);
        schedules.set(nextSchedules);
        hosts.set(nextHosts);
        jobs.set(nextJobs);
      })
      .catch(() => {
        // Driver may be transitioning during hot-switch
      })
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

  const tabs = (): UnderlineTabItem<OpsTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "projects", label: opsT("tabProjects"), count: projects().length },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    { id: "compute", label: opsT("tabCompute"), count: jobs().length },
  ];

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
  }) => {
    const created = await props.client.ops.createSchedule(input);
    schedules.set([...schedules(), created]);
    return created;
  };

  const handleUpdateScheduleRhythm = async (scheduleId: string, rhythm: string) => {
    const updated = await props.client.ops.updateSchedule(scheduleId, { rhythm });
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleTriggerScheduleNow = async (scheduleId: string) => {
    const updated = await props.client.ops.triggerScheduleNow(scheduleId);
    schedules.set(schedules().map((entry) => (entry.id === updated.id ? updated : entry)));
    return updated;
  };

  const handleDeleteSchedule = async (scheduleId: string) => {
    await props.client.ops.deleteSchedule(scheduleId);
    schedules.set(schedules().filter((entry) => entry.id !== scheduleId));
  };

  const handleAddHost = async (input: {
    label: string;
    address: string;
    scheduler: "slurm" | "ssh";
  }) => {
    const created = await props.client.ops.addHost(input);
    hosts.set([...hosts(), created]);
    return created;
  };

  const handleCancelJob = async (jobId: string) => {
    const updated = await props.client.ops.cancelJob(jobId);
    jobs.set(jobs().map((j) => (j.id === updated.id ? updated : j)));
    return updated;
  };

  return (
    <EditorialSheet
      open={props.open}
      title={opsT("drawerTitle")}
      side="right"
      testID={props.testID ?? "ops-drawer"}
      onClose={props.onClose}
    >
      <View style={{ flex: 1, gap: 12 }}>
        <UnderlineTabs
          testID="ops-drawer-tabs"
          ariaLabel={opsT("tabsAria")}
          tabs={tabs()}
          value={activeTab()}
          onChange={(next) => activeTab.set(next)}
        />

        <If when={loading() && bots().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("loading")}</Text>
        </If>

        <Scroll style={{ flex: 1 }}>
          <View style={{ paddingBottom: 16 }}>
            <If when={activeTab() === "bots"}>
              <BotSquadronTab
                bots={bots()}
                compact={true}
                onSelectBot={(botId) => props.onSelectBot?.(botId)}
                onEditBotDoc={props.onEditBotDoc}
                onSaveBotDoc={handleSaveBotDoc}
              />
            </If>
            <If when={activeTab() === "projects"}>
              <ProjectsTab
                projects={projects()}
                onSelectProject={(project) => props.onSelectProject?.(project)}
              />
            </If>
            <If when={activeTab() === "schedules"}>
              <SchedulesTab
                schedules={schedules()}
                onToggleSchedule={handleToggleSchedule}
                onCreateSchedule={handleCreateSchedule}
                onUpdateScheduleRhythm={handleUpdateScheduleRhythm}
                onTriggerScheduleNow={handleTriggerScheduleNow}
                onDeleteSchedule={handleDeleteSchedule}
              />
            </If>
            <If when={activeTab() === "compute"}>
              <ComputeTab
                hosts={hosts()}
                jobs={jobs()}
                onAddHost={handleAddHost}
                onTestHost={(id) => props.client.ops.testHost(id)}
                onCancelJob={handleCancelJob}
                onGetJobLog={(id) => props.client.ops.getJobLog(id)}
                onInspectJobLog={props.onInspectJobLog}
              />
            </If>
          </View>
        </Scroll>
      </View>
    </EditorialSheet>
  );
}
