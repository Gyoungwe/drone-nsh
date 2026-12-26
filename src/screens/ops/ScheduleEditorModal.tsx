import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ScheduleEntry } from "../../client";
import type {
  CalendarItem,
  CalendarItemPriority,
  CreateCalendarItemInput,
  UpdateCalendarItemPatch,
} from "../../client/protocol.generated";
import { language } from "../../i18n";
import { pad2 } from "../../lib/format";
import { EditorialModal, fieldStyle, inputFocusStyle, FilterPillGroup, Segmented, Switch, V2Button } from "../../primitives";
import { assistantInsect, assistantTheme, palette, type InsectId, TYPOGRAPHY } from "../../theme";
import { formatLocalDateKey } from "./cn-holidays";
import { formatScheduleUiError } from "./rsi-audit-helpers";
import { formatHourMinute } from "./ScheduleCalendar";
import { canonicalBotId, extractTimeFromRhythm, SCHEDULE_PRESETS, validateRhythmInput } from "./schedule-format";
import { opsT } from "./strings";

export type EditorMode = "event" | "reminder" | "routine";

export interface ScheduleEditorTarget {
  readonly mode: EditorMode;
  readonly dateKey?: string;
  readonly hour?: number;
  readonly calendarItem?: CalendarItem;
  readonly scheduleEntry?: ScheduleEntry;
}

export interface ScheduleEditorModalProps {
  target: ScheduleEditorTarget | null;
  onClose: () => void;
  onCreateCalendarItem: (input: CreateCalendarItemInput) => Promise<void> | void;
  onUpdateCalendarItem: (id: string, patch: UpdateCalendarItemPatch) => Promise<void> | void;
  onDeleteCalendarItem: (id: string) => Promise<void> | void;
  onCreateSchedule?: (input: { botId: InsectId | (string & {}); title: string; task?: string; rhythm: string }) => Promise<ScheduleEntry | void> | void;
  onUpdateSchedule?: (scheduleId: string, patch: { title?: string; task?: string; rhythm?: string; enabled?: boolean }) => Promise<ScheduleEntry | void> | void;
  onTriggerScheduleNow?: (scheduleId: string) => Promise<ScheduleEntry | void> | void;
  onDeleteSchedule?: (scheduleId: string) => Promise<void> | void;
}

const BOT_IDS: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];
const PRIORITIES: readonly CalendarItemPriority[] = ["low", "medium", "high"];

export function parseStrictLocalDateTime(
  dateKey: string,
  hhmm: string,
  fallbackHour = 9,
  requireValidTime = false,
): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!dm) return null;
  const y = Number(dm[1]);
  const m = Number(dm[2]) - 1;
  const d = Number(dm[3]);
  const check = new Date(y, m, d);
  if (check.getFullYear() !== y || check.getMonth() !== m || check.getDate() !== d) return null;
  const tm = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!tm) {
    if (requireValidTime) return null;
    return new Date(y, m, d, fallbackHour, 0, 0, 0).getTime();
  }
  const hh = Number(tm[1]);
  const mm = Number(tm[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return new Date(y, m, d, hh, mm, 0, 0).getTime();
}

export function ScheduleEditorModal(props: ScheduleEditorModalProps) {
  const zh = () => language() === "zh";
  const mode = signal<EditorMode>("event");
  const title = signal("");
  const dateKey = signal(formatLocalDateKey(new Date()));
  const startTime = signal("09:00");
  const endTime = signal("10:00");
  const allDay = signal(false);
  const notes = signal("");
  const priority = signal<CalendarItemPriority>("medium");
  const completed = signal(false);
  const botId = signal<InsectId>("dragonfly");
  const task = signal("");
  const rhythm = signal("每天 08:30");
  const saving = signal(false);
  const confirmingDelete = signal(false);
  const formError = signal("");

  effect(() => {
    const t = props.target;
    if (!t) return;
    mode.set(t.mode);
    confirmingDelete.set(false);
    formError.set("");
    saving.set(false);
    if (t.calendarItem) {
      const item = t.calendarItem;
      title.set(item.title);
      notes.set(item.notes ?? "");
      if (item.kind === "event") {
        dateKey.set(formatLocalDateKey(new Date(item.startAt)));
        startTime.set(formatHourMinute(item.startAt));
        endTime.set(formatHourMinute(item.endAt));
        allDay.set(Boolean(item.allDay));
      } else {
        dateKey.set(formatLocalDateKey(new Date(item.dueAt)));
        startTime.set(formatHourMinute(item.dueAt));
        priority.set(item.priority ?? "medium");
        completed.set(item.completed);
      }
      return;
    }
    if (t.scheduleEntry) {
      const s = t.scheduleEntry;
      title.set(s.title);
      botId.set(assistantInsect(s.botId));
      task.set(s.task ?? "");
      rhythm.set(s.rhythm);
      startTime.set(extractTimeFromRhythm(s.rhythm, "08:30"));
      return;
    }
    const baseHour = Math.max(0, Math.min(23, Math.floor(t.hour ?? 9)));
    const startStr = `${pad2(baseHour)}:00`;
    const endStr = baseHour >= 23 ? "23:59" : `${pad2(baseHour + 1)}:00`;
    title.set("");
    notes.set("");
    task.set("");
    dateKey.set(t.dateKey ?? formatLocalDateKey(new Date()));
    startTime.set(startStr);
    endTime.set(endStr);
    allDay.set(false);
    priority.set("medium");
    completed.set(false);
    botId.set("dragonfly");
    rhythm.set(zh() ? `每天 ${startStr}` : `daily ${startStr}`);
  });

  const isEditing = () => Boolean(props.target?.calendarItem || props.target?.scheduleEntry);
  const rhythmError = () => (mode() === "routine" ? validateRhythmInput(rhythm()) : null);
  const canSubmit = () => Boolean(title().trim()) && !saving() && (mode() !== "routine" || !rhythmError());

  const handleSave = () => {
    const t = props.target;
    if (!t || !canSubmit()) return;
    saving.set(true);
    formError.set("");
    const cleanTitle = title().trim();
    const cleanNotes = notes().trim();
    const run = async () => {
      if (mode() === "event") {
        const startAt = allDay()
          ? parseStrictLocalDateTime(dateKey(), "00:00", 0, false)
          : parseStrictLocalDateTime(dateKey(), startTime(), 9, true);
        const rawEnd = allDay()
          ? parseStrictLocalDateTime(dateKey(), "23:59", 23, false)
          : parseStrictLocalDateTime(dateKey(), endTime(), 10, true);
        if (startAt === null || rawEnd === null) {
          throw new Error(zh() ? "日期或时间格式无效（例如 2026-02-29 不存在），请检查后重试。" : "Invalid date or time (e.g. non-existent calendar date).");
        }
        const endAt = rawEnd > startAt ? rawEnd : startAt + 3_600_000;
        if (t.calendarItem) {
          await props.onUpdateCalendarItem(t.calendarItem.id, { title: cleanTitle, startAt, endAt, allDay: allDay(), notes: cleanNotes || null });
        } else {
          await props.onCreateCalendarItem({ kind: "event", title: cleanTitle, startAt, endAt, allDay: allDay(), ...(cleanNotes ? { notes: cleanNotes } : {}), source: "user" });
        }
      } else if (mode() === "reminder") {
        const dueAt = parseStrictLocalDateTime(dateKey(), startTime(), 9, true);
        if (dueAt === null) {
          throw new Error(zh() ? "提醒日期或时间格式无效，请使用有效的 YYYY-MM-DD 与 HH:MM。" : "Invalid reminder date or time. Use valid YYYY-MM-DD and HH:MM.");
        }
        if (t.calendarItem) {
          await props.onUpdateCalendarItem(t.calendarItem.id, { title: cleanTitle, dueAt, priority: priority(), completed: completed(), notes: cleanNotes || null });
        } else {
          await props.onCreateCalendarItem({ kind: "reminder", title: cleanTitle, dueAt, priority: priority(), completed: false, ...(cleanNotes ? { notes: cleanNotes } : {}), source: "user" });
        }
      } else {
        const cleanTask = task().trim();
        const cleanRhythm = rhythm().trim();
        if (t.scheduleEntry) {
          await props.onUpdateSchedule?.(t.scheduleEntry.id, { title: cleanTitle, task: cleanTask, rhythm: cleanRhythm });
        } else {
          await props.onCreateSchedule?.({ botId: canonicalBotId(botId()), title: cleanTitle, ...(cleanTask ? { task: cleanTask } : {}), rhythm: cleanRhythm });
        }
      }
      props.onClose();
    };
    void run()
      .catch((err: unknown) => formError.set(formatScheduleUiError(err, "保存失败，请重试。", "Failed to save.")))
      .finally(() => saving.set(false));
  };

  const handleDelete = () => {
    const t = props.target;
    if (!t || saving()) return;
    saving.set(true);
    const run = async () => {
      if (t.calendarItem) await props.onDeleteCalendarItem(t.calendarItem.id);
      else if (t.scheduleEntry) await props.onDeleteSchedule?.(t.scheduleEntry.id);
      props.onClose();
    };
    void run()
      .catch((err: unknown) => formError.set(formatScheduleUiError(err, "删除失败，请重试。", "Failed to delete.")))
      .finally(() => saving.set(false));
  };

  const modalTitle = () => {
    if (isEditing()) return mode() === "event" ? (zh() ? "编辑日程事件" : "Edit Event") : mode() === "reminder" ? (zh() ? "编辑提醒事项" : "Edit Reminder") : (zh() ? "编辑 Bot 定时巡航" : "Edit Bot Routine");
    return mode() === "event" ? (zh() ? "新建日程事件" : "New Event") : mode() === "reminder" ? (zh() ? "新建提醒事项" : "New Reminder") : opsT("scheduleCreateTitle");
  };

  return (
    <EditorialModal
      open={props.target !== null}
      title={modalTitle()}
      size="md"
      testID="schedule-editor-modal"
      closeTestID="schedule-editor-close"
      onClose={props.onClose}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flex: 1, gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={isEditing() && !confirmingDelete()}>
              <V2Button testID="schedule-editor-delete" variant="ghost" size="xs" onPress={() => confirmingDelete.set(true)}>
                {zh() ? "删除" : "Delete"}
              </V2Button>
            </If>
            <If when={isEditing() && confirmingDelete()}>
              <V2Button testID="schedule-editor-delete-confirm" variant="destructive" size="xs" busy={saving()} onPress={handleDelete}>
                {zh() ? "确认删除" : "Confirm Delete"}
              </V2Button>
              <V2Button size="xs" variant="ghost" onPress={() => confirmingDelete.set(false)}>{zh() ? "保留" : "Keep"}</V2Button>
            </If>
            <If when={Boolean(props.target?.scheduleEntry) && Boolean(props.onTriggerScheduleNow)}>
              <V2Button testID="schedule-editor-trigger-now" variant="secondary" size="xs" onPress={() => { const s = props.target?.scheduleEntry; if (s) void props.onTriggerScheduleNow?.(s.id); }}>
                {opsT("scheduleTriggerNow")}
              </V2Button>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button testID="schedule-editor-cancel" variant="ghost" size="sm" onPress={props.onClose}>{opsT("scheduleCancel")}</V2Button>
            <V2Button testID="schedule-editor-save" variant="primary" size="sm" busy={saving()} disabled={!canSubmit()} onPress={handleSave}>
              {isEditing() ? opsT("scheduleSaveTime") : zh() ? "创建" : "Create"}
            </V2Button>
          </View>
        </View>
      }
    >
      <If when={!isEditing()}>
        <Segmented<EditorMode>
          testID="schedule-editor-mode"
          label={zh() ? "日程类型" : "Item type"}
          size="sm"
          fullWidth
          value={mode()}
          onChange={(v) => mode.set(v)}
          options={[
            { value: "event", label: zh() ? "日程事件" : "Event", testID: "schedule-editor-mode-event" },
            { value: "reminder", label: zh() ? "提醒事项" : "Reminder", testID: "schedule-editor-mode-reminder" },
            { value: "routine", label: zh() ? "Bot 定时巡航" : "Bot Routine", testID: "schedule-editor-mode-routine" },
          ]}
        />
      </If>

      <Input focusVisibleStyle={inputFocusStyle()}
        testID="schedule-editor-title"
        value={title()}
        placeholder={mode() === "event" ? (zh() ? "日程标题，如：课题组周会 / 论文讨论" : "Event title") : mode() === "reminder" ? (zh() ? "提醒内容，如：提交伦理审查材料" : "Reminder title") : opsT("scheduleTitlePlaceholder")}
        onChange={(e) => title.set(e.value)}
        onSubmit={handleSave}
        style={fieldStyle({ density: "compact", tone: "canvas" })}
      />

      <If when={mode() === "event" || mode() === "reminder"}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <Input focusVisibleStyle={inputFocusStyle()} testID="schedule-editor-date" value={dateKey()} placeholder="YYYY-MM-DD" onChange={(e) => dateKey.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), width: 124, fontFamily: "monospace" }} />
          <If when={mode() === "event"}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{zh() ? "全天" : "All-day"}</Text>
              <Switch testID="schedule-editor-allday" checked={allDay()} onCheckedChange={(v) => allDay.set(v)} />
            </View>
          </If>
          <If when={mode() === "reminder" || !allDay()}>
            <Input focusVisibleStyle={inputFocusStyle()} testID="schedule-editor-start" value={startTime()} placeholder="09:00" onChange={(e) => startTime.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), width: 78, fontFamily: "monospace" }} />
          </If>
          <If when={mode() === "event" && !allDay()}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>–</Text>
            <Input focusVisibleStyle={inputFocusStyle()} testID="schedule-editor-end" value={endTime()} placeholder="10:00" onChange={(e) => endTime.set(e.value)} style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), width: 78, fontFamily: "monospace" }} />
          </If>
        </View>
      </If>

      <If when={mode() === "reminder"}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <FilterPillGroup
            ariaLabel={zh() ? "优先级" : "Priority"}
            items={PRIORITIES.map((p) => ({ id: p, label: zh() ? { low: "低优先级", medium: "中优先级", high: "高优先级" }[p] : p, active: priority() === p, testID: `schedule-editor-priority-${p}` }))}
            onToggle={(p) => priority.set(p as CalendarItemPriority)}
          />
          <If when={isEditing()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{zh() ? "已完成" : "Done"}</Text>
              <Switch testID="schedule-editor-completed" checked={completed()} onCheckedChange={(v) => completed.set(v)} />
            </View>
          </If>
        </View>
      </If>

      <If when={mode() === "event" || mode() === "reminder"}>
        <Input focusVisibleStyle={inputFocusStyle()} testID="schedule-editor-notes" multiline={true} value={notes()} placeholder={zh() ? "备注（选填）" : "Notes (optional)"} onChange={(e) => notes.set(e.value)} style={{ ...fieldStyle({ multiline: true, tone: "canvas" }), minHeight: 56 }} />
      </If>

      <If when={mode() === "routine"}>
        <View style={{ gap: 8 }}>
          <FilterPillGroup
            ariaLabel={opsT("scheduleBotLabel")}
            items={BOT_IDS.map((id) => { const ins = assistantTheme(id); return { id, label: zh() ? ins.labelZh : ins.labelEn, active: botId() === id, testID: `ops-schedule-bot-${id}` }; })}
            onToggle={(id) => botId.set(id as InsectId)}
          />
          <Input focusVisibleStyle={inputFocusStyle()} testID="ops-schedule-task-input" multiline={true} value={task()} placeholder={zh() ? "具体任务指令（选填）" : "Task instructions (optional)"} onChange={(e) => task.set(e.value)} style={{ ...fieldStyle({ multiline: true, tone: "canvas" }), minHeight: 58 }} />
          <FilterPillGroup
            ariaLabel={zh() ? "执行频率预设" : "Schedule presets"}
            items={SCHEDULE_PRESETS.map((preset) => ({ id: preset.key, label: zh() ? preset.labelZh : preset.labelEn, active: rhythm().trim() === preset.build(startTime().trim() || "08:30"), testID: `ops-schedule-preset-${preset.key}` }))}
            onToggle={(key) => { const preset = SCHEDULE_PRESETS.find((p) => p.key === key); if (preset) rhythm.set(preset.build(startTime().trim() || "08:30")); }}
          />
          <Input focusVisibleStyle={inputFocusStyle()} testID="ops-schedule-rhythm-input" value={rhythm()} placeholder={opsT("scheduleRhythmPlaceholder")} onChange={(e) => rhythm.set(e.value)} onSubmit={handleSave} style={fieldStyle({ density: "compact", tone: "canvas" })} />
          <If when={Boolean(rhythmError())}>
            <Text testID="ops-schedule-rhythm-err" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().destructive }}>{rhythmError() ?? ""}</Text>
          </If>
        </View>
      </If>

      <If when={Boolean(formError())}>
        <Text testID="schedule-editor-error" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive }}>{formError()}</Text>
      </If>
    </EditorialModal>
  );
}
