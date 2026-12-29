import { createOpsActions, mergeJob, pushScheduleRunToast } from "./actions";
import { pageStyle, PAGE } from "../../theme/page";
import { effect, lifecycle, signal, Text, View } from "nsh";
import type {
  BotSquadronMember, ComputeHost, ComputeJob, DroneClient, ModelInfo,
  ProjectSpace, ScheduleEntry, ScheduleTemplate, SessionSummary,
} from "../../client";
import type { CalendarItem } from "../../client/protocol.generated";
import { listCalendarItems } from "../../client/calendar-client";
import { language } from "../../i18n";
import { hydrateBotAvatarMapFromBots } from "../../app/bot-avatar-store";
import { actionError } from "../../i18n/feedback";
import { InlineBanner, SCROLL_AREA_BAR, ScrollArea, SlidingTabBar, SlidingTabPanel, type SlidingTabItem } from "../../primitives";
import { palette, type InsectId } from "../../theme";
import { MemoryGroomModal } from "../knowledge/MemoryGroomModal";
import { BotSquadronTab } from "./BotSquadronTab";
import { ComputeTab } from "./ComputeTab";
import { RsiAuditReportModal } from "./RsiAuditReportModal";
import { SchedulesTab } from "./SchedulesTab";
import { ResearchPlanPanel } from "../research-plan";
import { squadronTabToUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";
import { opsT } from "./strings";

export type SquadronTabId = "bots" | "research-plan" | "schedules" | "compute";

export interface SquadronScheduleScreenProps {
  client: DroneClient;
  models?: readonly ModelInfo[];
  /** Active project directory used to scope research plan ledger and compute job views. */
  projectDir?: string;
  sessions?: readonly SessionSummary[];
  projects?: readonly ProjectSpace[];
  activeSessionId?: string | null;
  /** Center stage width in points for responsive narrow layout (< 720px). */
  stageWidth?: number;
  activeTab?: SquadronTabId;
  onTabChange?: (tab: SquadronTabId) => void;
  onSelectBot?: (botId: InsectId) => void;
  onChatWithBot?: (botId: InsectId) => void;
  onEditBotDoc?: (bot: BotSquadronMember, kind: "soul" | "memory") => void;
  onOpenAppearanceSettings?: () => void;
  onInspectJobLog?: (job: ComputeJob, logText: string, result?: boolean) => void;
  onLaunchSwarm?: (prompt: string) => void;
  /** Refresh assignments after changes to models or bot documents. */
  revision?: number;
  active?: boolean;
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
  const templates = signal<ScheduleTemplate[]>([]);
  const latestAuditRunId = signal<string | null>(null);
  const auditModalRunId = signal<string | null>(null);
  const runningAuditNow = signal(false);
  const backgroundEnabled = signal<boolean | undefined>(undefined);
  const memoryGroomOpen = signal(false);
  const calendarItems = signal<CalendarItem[]>([]);
  const hosts = signal<ComputeHost[]>([]);
  const jobs = signal<ComputeJob[]>([]);
  const loading = signal(false);
  const opsLoadError = signal<string | null>(null);
  const botsLoadError = signal<string | null>(null);
  const permissionRevision = signal(0);
  const pendingApprovalIds = signal<readonly string[]>([]);
  let alive = true;
  let opsEpoch = 0;
  let calendarSeq = 0;
  let routineSeq = 0;
  let templatesSeq = 0;
  let reportsSeq = 0;
  effect(() => () => { alive = false; opsEpoch += 1; });

  const refreshCalendarLatest = (client: DroneClient, isStale?: () => boolean) => {
    const seq = ++calendarSeq;
    void listCalendarItems(client, { includeCompleted: true })
      .then((items) => { if (alive && seq === calendarSeq && client === props.client && !isStale?.()) calendarItems.set(items); })
      .catch(() => {});
  };

  const refreshRoutinesLatest = (client: DroneClient, isStale?: () => boolean) => {
    const seq = ++routineSeq;
    void client.ops.listSchedules()
      .then((next) => { if (alive && seq === routineSeq && client === props.client && !isStale?.()) schedules.set(next); })
      .catch(() => {});
  };

  const refreshRsiMeta = (client: DroneClient, isStale?: () => boolean) => {
    const tSeq = ++templatesSeq;
    const rSeq = ++reportsSeq;
    void client.ops.listScheduleTemplates?.().then((list) => {
      if (alive && tSeq === templatesSeq && client === props.client && !isStale?.()) templates.set(list);
    }).catch(() => {});
    void client.rsi?.listReports?.({ limit: 5 }).then((reports) => {
      if (alive && rSeq === reportsSeq && client === props.client && !isStale?.()) latestAuditRunId.set(reports[0]?.runId ?? null);
    }).catch(() => {});
  };

  const currentTab = () => props.activeTab ?? internalTab();
  const setTab = (next: SquadronTabId) => {
    const prev = currentTab();
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
    if (next !== prev) {
      trackUsageEvent(props.client, "ui", squadronTabToUsageKey(next));
    }
  };

  effect(() => {
    const client = props.client;
    opsEpoch += 1;
    let cancelled = false;
    opsLoadError.set(null);

    const refreshCalendar = () => refreshCalendarLatest(client, () => cancelled);
    const refreshRoutines = () => refreshRoutinesLatest(client, () => cancelled);
    refreshRsiMeta(client, () => cancelled);
    const initCalSeq = ++calendarSeq;
    const initRoutineSeq = ++routineSeq;

    void Promise.allSettled([
      client.ops.listSchedules(),
      listCalendarItems(client, { includeCompleted: true }),
      client.ops.listHosts(),
      client.ops.listJobs(),
    ]).then(([schedRes, calRes, hostRes, jobRes]) => {
      if (cancelled) return;
      const errors: unknown[] = [];
      if (schedRes.status === "fulfilled") {
        if (initRoutineSeq === routineSeq) schedules.set(schedRes.value);
      } else errors.push(schedRes.reason);
      if (calRes.status === "fulfilled" && initCalSeq === calendarSeq) calendarItems.set(calRes.value);
      if (hostRes.status === "fulfilled") hosts.set(hostRes.value);
      else errors.push(hostRes.reason);
      if (jobRes.status === "fulfilled") jobs.set(jobRes.value);
      else errors.push(jobRes.reason);
      if (errors.length > 0) {
        opsLoadError.set(
          actionError(
            errors[0],
            "部分日程或算力数据加载失败，请检查宿主连接。",
            "Some schedule or compute data failed to load. Check the host connection.",
          ),
        );
      }
    });

    const unsubscribe = client.events.subscribe((event) => {
      if (cancelled) return;
      if (event.type === "job_updated") {
        jobs.update(rows => mergeJob(rows, event.job));
      } else if (event.type === "permission_request") {
        pendingApprovalIds.update((ids) => ids.includes(event.request.requestId) ? ids : [...ids, event.request.requestId]);
        permissionRevision.update(n => n + 1);
      } else if (event.type === "permission_resolved") {
        pendingApprovalIds.update((ids) => ids.filter((id) => id !== event.requestId));
        permissionRevision.update(n => n + 1);
      } else if (event.type === "schedule_updated") {
        if (event.reason === "calendar") refreshCalendar();
        else if (event.reason === "routine") { refreshRoutines(); refreshRsiMeta(client, () => cancelled); }
      } else if (event.type === "schedule_run_updated") {
        refreshRoutines();
        refreshRsiMeta(client, () => cancelled);
        if (event.auditRunId && (event.outcome === "passed" || event.outcome === "failed" || event.outcome === "skipped")) {
          reportsSeq += 1;
          latestAuditRunId.set(event.auditRunId);
          pushScheduleRunToast(event, (rid) => { if (alive && !cancelled) auditModalRunId.set(rid); });
        }
      }
    });

    return () => {
      cancelled = true; opsEpoch += 1; runningAuditNow.set(false); pendingApprovalIds.set([]); unsubscribe();
    };
  });

  effect(() => {
    // A single effect owns initial and subsequent reads. Discard late replies
    // after a newer model save, permission change, or connection replaces it.
    void props.revision;
    permissionRevision();
    loading.set(true);
    botsLoadError.set(null);
    let cancelled = false;
    void props.client.ops
      .listBots()
      .then((nextBots) => { if (!cancelled) { hydrateBotAvatarMapFromBots(nextBots); bots.set(nextBots); } })
      .catch((err: unknown) => {
        if (!cancelled) {
          botsLoadError.set(actionError(err, "编队数据加载失败，请检查宿主连接或记忆文件权限。", "Failed to load squadron bots. Check the host connection or MEMORY.md permissions."));
        }
      })
      .finally(() => { if (!cancelled) loading.set(false); });
    return () => { cancelled = true; };
  });

  const activeJobCount = () =>
    jobs().filter((j) => j.state === "running" || j.state === "queued").length;

  const tabs = (): SlidingTabItem<SquadronTabId>[] => [
    { id: "bots", label: opsT("tabBots"), count: bots().length },
    { id: "research-plan", label: opsT("tabResearchPlan") },
    { id: "schedules", label: opsT("tabSchedules"), count: schedules().length },
    { id: "compute", label: opsT("tabCompute"), count: activeJobCount() > 0 ? activeJobCount() : hosts().length },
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

  let sawInactive = false;
  effect(() => {
    const state = lifecycle();
    if (state !== "active") {
      sawInactive = true;
      return;
    }
    if (!sawInactive || currentTab() !== "schedules") return;
    sawInactive = false;
    const client = props.client;
    refreshCalendarLatest(client);
    refreshRoutinesLatest(client);
  });

  const handleEnableTemplate = async (templateId: string, options?: { enableBackground?: boolean }) => {
    const client = props.client;
    const epoch = opsEpoch;
    if (!client.ops.enableScheduleTemplate) return;
    const res = await client.ops.enableScheduleTemplate({
      templateId,
      ...(props.projectDir ? { cwd: props.projectDir } : {}),
      ...(options?.enableBackground ? { enableBackground: true } : {}),
    });
    if (!alive || client !== props.client || epoch !== opsEpoch) return;
    backgroundEnabled.set(res.backgroundEnabled);
    refreshRoutinesLatest(client, () => epoch !== opsEpoch);
    refreshRsiMeta(client, () => epoch !== opsEpoch);
  };

  const handleRunAuditNow = async () => {
    const client = props.client;
    const epoch = opsEpoch;
    if (!client.rsi?.runAuditNow || runningAuditNow()) return;
    runningAuditNow.set(true);
    try {
      const report = await client.rsi.runAuditNow(props.projectDir ? { projectCwd: props.projectDir } : undefined);
      if (!alive || client !== props.client || epoch !== opsEpoch) return;
      reportsSeq += 1;
      latestAuditRunId.set(report.runId);
      auditModalRunId.set(report.runId);
      refreshRoutinesLatest(client, () => epoch !== opsEpoch);
      refreshRsiMeta(client, () => epoch !== opsEpoch);
    } finally { if (alive && epoch === opsEpoch) runningAuditNow.set(false); }
  };

  const actions = createOpsActions(props, {
    bots,
    schedules,
    calendarItems,
    jobs,
    hosts,
    epoch: () => opsEpoch,
    onCalendarMutated: () => { calendarSeq += 1; },
    onRoutineMutated: () => { routineSeq += 1; },
  });

  return (
    <View testID={props.testID ?? "squadron-schedule-screen"} style={pageStyle()}>
      <View style={{ flex: 1, minHeight: 0, gap: PAGE.gap }}>
        <SlidingTabBar
          testID="squadron-screen-tabs"
          ariaLabel={opsT("tabsAria")}
          tabs={tabs()}
          value={currentTab()}
          onChange={setTab}
        />

        <If when={loading() && bots().length === 0}>
          <Text style={{ fontSize: 12, color: palette().inkSubtle }}>{opsT("loading")}</Text>
        </If>

        <If when={Boolean(botsLoadError() || opsLoadError())}>
          <InlineBanner testID="ops-load-error-banner" tone="err">
            {botsLoadError() ?? opsLoadError() ?? ""}
          </InlineBanner>
        </If>

        <SlidingTabPanel tabKey={currentTab()} style={{ flex: 1, minHeight: 0 }}>
        <If when={currentTab() === "research-plan"}>
          <ResearchPlanPanel
            testID="squadron-research-plan-panel" active={props.active !== false && currentTab() === "research-plan"}
            client={props.client}
            projectDir={props.projectDir}
            stageWidth={props.stageWidth}
            onLaunchSwarm={props.onLaunchSwarm}
          />
        </If>

        <If when={currentTab() !== "research-plan"}>
          <ScrollArea testID="squadron-content-scroll" contentStyle={{ paddingRight: SCROLL_AREA_BAR.gutterRight, paddingBottom: PAGE.scrollBottom, gap: PAGE.gap }}>
            <If when={currentTab() === "bots"}>
              <BotSquadronTab
                active={props.active !== false && currentTab() === "bots"} models={props.models} stageWidth={props.stageWidth}
                onSaveModel={props.client.ops.setBotModel ? saveBotModel : undefined}
                onSaveBotAvatar={actions.handleSaveBotAvatar} onOpenAppearanceSettings={props.onOpenAppearanceSettings}
                bots={bots()} hasPendingApprovals={pendingApprovalIds().length > 0}
                onSelectBot={(botId) => props.onSelectBot?.(botId)} onChatWithBot={props.onChatWithBot}
                onEditBotDoc={props.onEditBotDoc} onSaveBotDoc={actions.handleSaveBotDoc}
              />
            </If>
            <If when={currentTab() === "schedules"}>
              <SchedulesTab
                schedules={schedules()}
                calendarItems={calendarItems()}
                templates={templates()}
                backgroundEnabled={backgroundEnabled()}
                latestAuditRunId={latestAuditRunId()}
                runningAuditNow={runningAuditNow()}
                stageWidth={props.stageWidth}
                onToggleSchedule={actions.handleToggleSchedule}
                onCreateSchedule={actions.handleCreateSchedule}
                onUpdateSchedule={actions.handleUpdateSchedule}
                onUpdateScheduleRhythm={actions.handleUpdateScheduleRhythm}
                onTriggerScheduleNow={actions.handleTriggerScheduleNow}
                onDeleteSchedule={actions.handleDeleteSchedule}
                onEnableTemplate={handleEnableTemplate}
                onRunAuditNow={props.client.rsi?.runAuditNow ? handleRunAuditNow : undefined}
                onOpenAuditReport={(runId) => auditModalRunId.set(runId)}
                onCreateCalendarItem={actions.handleCreateCalendarItem}
                onUpdateCalendarItem={actions.handleUpdateCalendarItem}
                onDeleteCalendarItem={actions.handleDeleteCalendarItem}
              />
            </If>
            <If when={currentTab() === "compute"}>
              <ComputeTab
                hosts={hosts()}
                jobs={jobs()}
                stageWidth={props.stageWidth}
                projectDir={props.projectDir}
                sessions={props.sessions}
                projects={props.projects}
                activeSessionId={props.activeSessionId}
                onAddHost={actions.handleAddHost}
                onUpdateHost={props.client.ops.updateHost ? actions.handleUpdateHost : undefined}
                onDeleteHost={props.client.ops.deleteHost ? actions.handleDeleteHost : undefined}
                ops={props.client.ops}
                onCancelJob={actions.handleCancelJob}
                onDeleteJob={props.client.ops.deleteJob ? actions.handleDeleteJob : undefined}
                onClearFinishedJobs={props.client.ops.clearFinishedJobs ? actions.handleClearFinishedJobs : undefined}
                onGetJobLog={(jobId) =>
                  props.client.ops.getJobLog(
                    jobId,
                    props.projectDir ? { projectDir: props.projectDir } : undefined,
                  )
                }
                onInspectJobLog={props.onInspectJobLog}
              />
            </If>
          </ScrollArea>
        </If>
        </SlidingTabPanel>
      </View>

      <RsiAuditReportModal
        open={auditModalRunId() !== null}
        runId={auditModalRunId()}
        client={props.client}
        projectDir={props.projectDir}
        onClose={() => auditModalRunId.set(null)}
        onOpenMemoryGroom={() => { auditModalRunId.set(null); memoryGroomOpen.set(true); }}
        onMutated={() => refreshRsiMeta(props.client)}
      />

      <MemoryGroomModal
        open={memoryGroomOpen()}
        client={props.client}
        scope={props.projectDir ? "project" : "global"}
        projectCwd={props.projectDir}
        scopeTitle={props.projectDir ? (language() === "zh" ? "当前项目记忆" : "Project Memory") : (language() === "zh" ? "全局记忆" : "Global Memory")}
        onClose={() => memoryGroomOpen.set(false)}
      />
    </View>
  );
}
