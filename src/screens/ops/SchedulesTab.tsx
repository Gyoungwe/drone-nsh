import { effect, signal, Text, View } from "nsh";
import type { ScheduleEntry, ScheduleRunRecord, ScheduleTemplate } from "../../client";
import type {
  CalendarItem,
  CreateCalendarItemInput,
  ReminderItem,
  UpdateCalendarItemPatch,
} from "../../client/protocol.generated";
import { language } from "../../i18n";
import { Fold, InlineBanner, MetaTag, Segmented, StatusChip, Switch, V2Button, type StatusTone } from "../../primitives";
import { assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY, type InsectId } from "../../theme";
import { formatRunSummary } from "./BotActivitySections";
import { formatLocalDateKey } from "./cn-holidays";
import { formatScheduleUiError, sanitizeScheduleSummary } from "./rsi-audit-helpers";
import { ScheduleCalendar, type CalendarUnit } from "./ScheduleCalendar";
import { ScheduleEditorModal, type ScheduleEditorTarget } from "./ScheduleEditorModal";
import { formatScheduleNextRun, formatSchedulePastTime } from "./schedule-format";
import { ScheduleRemindersPane } from "./ScheduleRemindersPane";
import { ScheduleTemplatesBar } from "./ScheduleTemplatesBar";
import { opsT } from "./strings";

/** Minimum stage width (pt) to place the Reminders pane side-by-side next to the calendar. */
export const SCHEDULE_REMINDERS_SIDE_BY_SIDE_MIN_WIDTH = 1040;

/** Returns true when stageWidth is wide enough for side-by-side calendar + reminders pane. */
export function isScheduleRemindersSideBySide(stageWidth?: number): boolean {
  return (stageWidth ?? 1080) >= SCHEDULE_REMINDERS_SIDE_BY_SIDE_MIN_WIDTH;
}

export interface SchedulesTabProps {
  schedules: readonly ScheduleEntry[];
  calendarItems?: readonly CalendarItem[];
  templates?: readonly ScheduleTemplate[];
  backgroundEnabled?: boolean;
  latestAuditRunId?: string | null;
  runningAuditNow?: boolean;
  stageWidth?: number;
  now?: Date;
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void> | void;
  onCreateSchedule?: (input: { botId: InsectId | (string & {}); title: string; task?: string; rhythm: string }) => Promise<ScheduleEntry | void> | void;
  onUpdateSchedule?: (scheduleId: string, patch: { title?: string; task?: string; rhythm?: string; enabled?: boolean }) => Promise<ScheduleEntry | void> | void;
  onUpdateScheduleRhythm?: (scheduleId: string, rhythm: string) => Promise<ScheduleEntry | void> | void;
  onTriggerScheduleNow?: (scheduleId: string) => Promise<ScheduleEntry | void> | void;
  onDeleteSchedule?: (scheduleId: string) => Promise<void> | void;
  onEnableTemplate?: (templateId: string, options?: { enableBackground?: boolean }) => Promise<void> | void;
  onRunAuditNow?: () => Promise<void> | void;
  onOpenAuditReport?: (runId: string) => void;
  onCreateCalendarItem?: (input: CreateCalendarItemInput) => Promise<CalendarItem | void> | void;
  onUpdateCalendarItem?: (id: string, patch: UpdateCalendarItemPatch) => Promise<CalendarItem | void> | void;
  onDeleteCalendarItem?: (id: string) => Promise<void> | void;
}

function mapOutcome(outcome: ScheduleEntry["lastOutcome"]): { label: string; tone: StatusTone } | null {
  if (!outcome) return null;
  const zh = language() === "zh";
  if (outcome === "passed" || outcome === "pass") return { label: opsT("scheduleOutcomePass"), tone: "ok" };
  if (outcome === "failed" || outcome === "issue") return { label: zh ? "失败" : "Failed", tone: "err" };
  if (outcome === "running") return { label: zh ? "运行中" : "Running", tone: "working" };
  if (outcome === "blocked") return { label: opsT("scheduleOutcomeBlocked"), tone: "warn" };
  if (outcome === "skipped") return { label: opsT("scheduleOutcomeSkipped"), tone: "idle" };
  return { label: zh ? "待命" : "Idle", tone: "idle" };
}

function mapRunOutcome(outcome: ScheduleRunRecord["outcome"]): { label: string; tone: StatusTone } {
  const zh = language() === "zh";
  if (outcome === "passed") return { label: opsT("scheduleOutcomePass"), tone: "ok" };
  if (outcome === "running") return { label: zh ? "运行中" : "Running", tone: "working" };
  if (outcome === "skipped") return { label: opsT("scheduleOutcomeSkipped"), tone: "idle" };
  return { label: zh ? "失败" : "Failed", tone: "err" };
}

export function SchedulesTab(props: SchedulesTabProps) {
  let alive = true;
  effect(() => () => { alive = false; });

  const zh = () => language() === "zh";
  const view = signal<CalendarUnit | "list">("week");
  const selectedScheduleId = signal("");
  const editorTarget = signal<ScheduleEditorTarget | null>(null);
  const remindersCollapsed = signal(false);
  const error = signal("");
  const notice = signal("");
  const triggeringId = signal<string | null>(null);
  const confirmingDeleteId = signal<string | null>(null);
  const expandedHistory = signal<Record<string, boolean>>({});

  const items = () => props.calendarItems ?? [];
  const reminders = () => items().filter((i): i is ReminderItem => i.kind === "reminder");
  const wideLayout = () => isScheduleRemindersSideBySide(props.stageWidth);
  const calendarAvailableWidth = () => {
    if (typeof props.stageWidth !== "number" || !Number.isFinite(props.stageWidth)) return undefined;
    if (!wideLayout()) return props.stageWidth;
    const sidebarW = remindersCollapsed() ? 116 : 272;
    return Math.max(360, props.stageWidth - sidebarW - SPACE.md);
  };

  const fail = (err?: unknown) => {
    if (!alive) return;
    error.set(formatScheduleUiError(err, "操作未完成，请检查连接。", "Action failed. Check your connection."));
  };

  const handleToggle = async (id: string, enabled: boolean) => {
    error.set("");
    try { await props.onToggleSchedule(id, enabled); } catch (e) { fail(e); }
  };

  const handleTrigger = (entry: ScheduleEntry) => {
    if (triggeringId()) return;
    error.set("");
    notice.set("");
    triggeringId.set(entry.id);
    void Promise.resolve(props.onTriggerScheduleNow?.(entry.id))
      .then(() => { if (alive) notice.set(zh() ? `已立即触发「${entry.title}」（刚刚已触发）` : `Triggered "${entry.title}"`); })
      .catch(fail)
      .finally(() => { if (alive && triggeringId() === entry.id) triggeringId.set(null); });
  };

  const handleDeleteSchedule = (entry: ScheduleEntry) => {
    error.set("");
    void Promise.resolve(props.onDeleteSchedule?.(entry.id))
      .then(() => {
        if (!alive) return;
        confirmingDeleteId.set(null);
        if (selectedScheduleId() === entry.id) selectedScheduleId.set("");
        notice.set(zh() ? `已取消日程「${entry.title}」` : `Removed schedule "${entry.title}"`);
      })
      .catch(fail);
  };

  const handleQuickAddReminder = async (title: string) => {
    const base = props.now ?? new Date();
    const dueAt = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 18, 0, 0, 0).getTime();
    await props.onCreateCalendarItem?.({ kind: "reminder", title, dueAt, completed: false, priority: "medium", source: "user" });
  };

  const renderScheduleRow = (entry: () => ScheduleEntry, idx: () => number) => {
    const insect = () => assistantTheme(entry().botId);
    const outcome = () => mapOutcome(entry().lastOutcome);
    const historyOpen = () => Boolean(expandedHistory()[entry().id]);
    const runs = () => entry().recentRuns ?? [];
    return (
      <View testID={`ops-schedule-row-${entry().id}`} style={{ borderTopWidth: idx() === 0 ? 0 : 1, borderTopColor: palette().border, paddingHorizontal: SPACE.md, paddingVertical: SPACE.md, gap: SPACE.sm, opacity: entry().enabled ? 1 : 0.72 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, flexWrap: "wrap" }}>
            <View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: insect().fill, borderWidth: 1, borderColor: insect().stroke }} />
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>{zh() ? insect().labelZh : insect().labelEn}</Text>
            <If when={outcome() !== null}>
              <StatusChip testID={`ops-schedule-outcome-${entry().id}`} tone={outcome()?.tone ?? "idle"}>{outcome()?.label ?? ""}</StatusChip>
            </If>
            <If when={Boolean(entry().lastRunAt)}>
              <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${zh() ? "上次：" : "Last: "}${formatSchedulePastTime(entry().lastRunAt)}`}
              </Text>
            </If>
          </View>
          <Switch testID={`ops-schedule-switch-${entry().id}`} checked={entry().enabled} accessibilityLabel={entry().title} onCheckedChange={(checked) => void handleToggle(entry().id, checked)} />
        </View>

        <View style={{ gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{entry().title}</Text>
          <If when={Boolean(entry().task)}>
            <Text testID={`ops-schedule-task-${entry().id}`} style={{ fontSize: 12, color: palette().inkMuted }}>{entry().task ?? ""}</Text>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <MetaTag>{entry().rhythm}</MetaTag>
            <Text testID={`ops-schedule-rhythm-${entry().id}`} style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {opsT("scheduleNextRun", { time: formatScheduleNextRun(entry().nextRunAt) })}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <V2Button
              testID={`ops-schedule-history-toggle-${entry().id}`}
              variant="ghost"
              size="xs"
              icon={historyOpen() ? "chevron-down" : "chevron-right"}
              onPress={() => expandedHistory.update((p) => ({ ...p, [entry().id]: !p[entry().id] }))}
            >
              {zh() ? `近期执行 (${runs().length})` : `History (${runs().length})`}
            </V2Button>
            <V2Button testID={`ops-schedule-trigger-${entry().id}`} variant="secondary" size="xs" busy={triggeringId() === entry().id} disabled={triggeringId() === entry().id} onPress={() => handleTrigger(entry())}>
              {triggeringId() === entry().id ? (zh() ? "触发中…" : "Running…") : opsT("scheduleTriggerNow")}
            </V2Button>
            <V2Button testID={`ops-schedule-edit-btn-${entry().id}`} variant="ghost" size="xs" onPress={() => editorTarget.set({ mode: "routine", scheduleEntry: entry() })}>
              {opsT("scheduleEditTime")}
            </V2Button>
            <If when={confirmingDeleteId() !== entry().id}>
              <V2Button testID={`ops-schedule-delete-${entry().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteId.set(entry().id)}>
                {opsT("scheduleDelete")}
              </V2Button>
            </If>
            <If when={confirmingDeleteId() === entry().id}>
              <V2Button testID={`ops-schedule-delete-confirm-${entry().id}`} variant="destructive" size="xs" onPress={() => handleDeleteSchedule(entry())}>
                {zh() ? "确认取消" : "Confirm"}
              </V2Button>
              <V2Button testID={`ops-schedule-delete-cancel-${entry().id}`} variant="ghost" size="xs" onPress={() => confirmingDeleteId.set(null)}>
                {zh() ? "保留" : "Keep"}
              </V2Button>
            </If>
          </View>
        </View>

        <Fold borderless hideCaret open={historyOpen()} onToggle={(next) => expandedHistory.update((p) => ({ ...p, [entry().id]: next }))}>
          <View testID={`ops-schedule-history-${entry().id}`} style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: palette().border, gap: 4 }}>
            <If when={runs().length === 0}>
              <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{zh() ? "暂无历史执行记录，点击「立即触发」可试跑一次。" : "No execution history yet."}</Text>
            </If>
            <Each of={runs()} key={(r) => r.id}>
              {(run) => (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                    <StatusChip tone={mapRunOutcome(run().outcome).tone}>{mapRunOutcome(run().outcome).label}</StatusChip>
                    <Text style={{ fontSize: 11, color: palette().inkMuted, flex: 1 }}>
                      {sanitizeScheduleSummary(formatRunSummary(run().outcome, sanitizeScheduleSummary(run().summary))) || (zh() ? "已按计划执行" : "Executed on schedule")}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <If when={Boolean(run().auditRunId) && Boolean(props.onOpenAuditReport)}>
                      <V2Button
                        testID={`ops-schedule-run-report-${run().id}`}
                        variant="ghost"
                        size="xs"
                        onPress={() => { const rid = run().auditRunId; if (rid) props.onOpenAuditReport?.(rid); }}
                      >
                        {zh() ? "查看周报" : "View Report"}
                      </V2Button>
                    </If>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>{formatSchedulePastTime(run().startedAt)}</Text>
                  </View>
                </View>
              )}
            </Each>
          </View>
        </Fold>
      </View>
    );
  };

  const visibleSchedules = () => props.schedules.filter((s) => view() === "list" || selectedScheduleId() === s.id);

  return (
    <View testID="ops-schedules-tab" style={{ gap: 12 }}>
      <If when={Boolean(error())}><InlineBanner testID="ops-schedule-error-banner" tone="err" title={error()} /></If>
      <If when={Boolean(notice())}><InlineBanner testID="ops-schedule-notice-banner" tone="ok" title={notice()} /></If>

      <If when={Boolean(props.templates?.length) && Boolean(props.onEnableTemplate)}>
        <ScheduleTemplatesBar
          templates={props.templates ?? []}
          backgroundEnabled={props.backgroundEnabled}
          latestAuditRunId={props.latestAuditRunId}
          runningAuditNow={props.runningAuditNow}
          onEnableTemplate={props.onEnableTemplate!}
          onRunAuditNow={props.onRunAuditNow}
          onOpenLatestReport={props.onOpenAuditReport}
        />
      </If>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <Segmented<CalendarUnit | "list">
          testID="schedule-view-segmented"
          label={zh() ? "日程视图" : "Calendar view"}
          size="sm"
          value={view()}
          onChange={(next) => { view.set(next); selectedScheduleId.set(""); }}
          options={[
            { value: "week", label: zh() ? "周" : "Week", testID: "schedule-view-week" },
            { value: "month", label: zh() ? "月" : "Month", testID: "schedule-view-month" },
            { value: "list", label: zh() ? "列表" : "List", testID: "schedule-view-list" },
          ]}
        />
        <V2Button
          testID="ops-schedule-new-btn"
          variant="primary"
          size="sm"
          onPress={() => {
            error.set("");
            editorTarget.set({ mode: view() === "list" ? "routine" : "event", dateKey: formatLocalDateKey(props.now ?? new Date()), hour: 9 });
          }}
        >
          {opsT("scheduleNewButton")}
        </V2Button>
      </View>

      <View
        testID="ops-schedules-layout"
        style={{
          flexDirection: wideLayout() ? "row" : "column",
          alignItems: wideLayout() ? "flex-start" : "stretch",
          gap: SPACE.md,
        }}
      >
        <View style={wideLayout() ? { flex: 1, minWidth: 0, gap: SPACE.mdOptical } : { width: "100%", minWidth: 0, gap: SPACE.mdOptical }}>
          <If when={view() !== "list"}>
            <ScheduleCalendar
              unit={view() === "month" ? "month" : "week"}
              schedules={props.schedules}
              calendarItems={items()}
              selected={selectedScheduleId()}
              availableWidth={calendarAvailableWidth()}
              now={props.now}
              onOpen={(id) => selectedScheduleId.set(id === selectedScheduleId() ? "" : id)}
              onOpenCalendarItem={(item) => editorTarget.set({ mode: item.kind === "reminder" ? "reminder" : "event", calendarItem: item })}
              onSelectSlot={(dateKey, hour) => editorTarget.set({ mode: "event", dateKey, hour })}
            />
          </If>
          <If when={visibleSchedules().length > 0}>
            <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface }}>
              <Each of={visibleSchedules()} key={(s) => s.id}>{(entry, idx) => renderScheduleRow(entry, idx)}</Each>
            </View>
          </If>
          <If when={view() === "list" && props.schedules.length === 0}>
            <View style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, padding: SPACE.lg }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{opsT("scheduleEmpty")}</Text>
            </View>
          </If>
        </View>

        <View testID="ops-schedules-reminders-slot" style={{ width: wideLayout() ? (remindersCollapsed() ? 116 : 272) : "100%", flexShrink: 0 }}>
          <ScheduleRemindersPane
            reminders={reminders()}
            collapsed={remindersCollapsed()}
            now={props.now}
            onToggleCollapse={() => remindersCollapsed.set(!remindersCollapsed())}
            onToggleComplete={async (item, done) => { await props.onUpdateCalendarItem?.(item.id, { completed: done }); }}
            onQuickAdd={handleQuickAddReminder}
            onOpenReminder={(item) => editorTarget.set({ mode: "reminder", calendarItem: item })}
          />
        </View>
      </View>

      <ScheduleEditorModal
        target={editorTarget()}
        onClose={() => editorTarget.set(null)}
        onCreateCalendarItem={async (input) => { await props.onCreateCalendarItem?.(input); if (alive) notice.set(zh() ? `已创建「${input.title}」` : `Created "${input.title}"`); }}
        onUpdateCalendarItem={async (id, patch) => { await props.onUpdateCalendarItem?.(id, patch); if (alive) notice.set(zh() ? "已更新日程" : "Updated item"); }}
        onDeleteCalendarItem={async (id) => { await props.onDeleteCalendarItem?.(id); if (alive) notice.set(zh() ? "已删除日程" : "Deleted item"); }}
        onCreateSchedule={async (input) => { const res = await props.onCreateSchedule?.(input); if (alive) notice.set(zh() ? `已创建日程「${input.title}」` : `Created schedule "${input.title}"`); return res; }}
        onUpdateSchedule={async (id, patch) => {
          const res = props.onUpdateSchedule ? await props.onUpdateSchedule(id, patch) : patch.rhythm ? await props.onUpdateScheduleRhythm?.(id, patch.rhythm) : undefined;
          if (alive) notice.set(zh() ? "已更新定时巡航" : "Updated schedule");
          return res;
        }}
        onTriggerScheduleNow={async (id) => { const entry = props.schedules.find((s) => s.id === id); if (entry) handleTrigger(entry); }}
        onDeleteSchedule={async (id) => { await props.onDeleteSchedule?.(id); if (alive && selectedScheduleId() === id) selectedScheduleId.set(""); }}
      />
    </View>
  );
}
