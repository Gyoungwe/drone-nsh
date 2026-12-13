import { createOpsActions, mergeJob } from "./actions";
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
  let opsEpoch = 0;

  effect(() => {
    if (props.initialTab) {
      activeTab.set(props.initialTab);
    }
  });

  effect(() => {
    const client = props.client;
    opsEpoch += 1;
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
        // Driver may be transitioning during reconnect
      })
      .finally(() => {
        if (!cancelled) loading.set(false);
      });

    const unsubscribe = client.events.subscribe((event) => {
      if (cancelled) return;
      if (event.type === "job_updated") {
        jobs.update(rows => mergeJob(rows, event.job));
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
      opsEpoch += 1;
      unsubscribe();
    };
  });

  const tabs = (): UnderlineTabItem<OpsTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "projects", label: opsT("tabProjects"), count: projects().length },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    { id: "compute", label: opsT("tabCompute"), count: jobs().length },
  ];

  const actions = createOpsActions(props, { bots, schedules, jobs, hosts, epoch: () => opsEpoch });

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
                onSaveBotDoc={actions.handleSaveBotDoc}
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
                onToggleSchedule={actions.handleToggleSchedule}
                onCreateSchedule={actions.handleCreateSchedule}
                onUpdateScheduleRhythm={actions.handleUpdateScheduleRhythm}
                onTriggerScheduleNow={actions.handleTriggerScheduleNow}
                onDeleteSchedule={actions.handleDeleteSchedule}
              />
            </If>
            <If when={activeTab() === "compute"}>
              <ComputeTab
                hosts={hosts()}
                jobs={jobs()}
                onAddHost={actions.handleAddHost}
                onTestHost={(id) => props.client.ops.testHost(id)}
                onCancelJob={actions.handleCancelJob}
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
