import { fieldStyle } from "../../primitives/fields";
import { ScheduleCalendar, type CalendarUnit } from "./ScheduleCalendar";
import { effect, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ScheduleEntry, ScheduleRunRecord } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, StatusChip, Switch, V2Button, type StatusTone } from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import {
  extractTimeFromRhythm,
  formatScheduleNextRun,
  formatSchedulePastTime,
  SCHEDULE_PRESETS,
  validateRhythmInput,
} from "./schedule-format";
import { formatRunSummary } from "./BotActivitySections";
import { opsT } from "./strings";

export interface SchedulesTabProps {
  schedules: readonly ScheduleEntry[];
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void> | void;
  onCreateSchedule?: (input: {
    botId: InsectId;
    title: string;
    task?: string;
    rhythm: string;
  }) => Promise<ScheduleEntry | void> | void;
  onUpdateSchedule?: (
    scheduleId: string,
    patch: { title?: string; task?: string; rhythm?: string; enabled?: boolean },
  ) => Promise<ScheduleEntry | void> | void;
  onUpdateScheduleRhythm?: (
    scheduleId: string,
    rhythm: string,
  ) => Promise<ScheduleEntry | void> | void;
  onTriggerScheduleNow?: (scheduleId: string) => Promise<ScheduleEntry | void> | void;
  onDeleteSchedule?: (scheduleId: string) => Promise<void> | void;
}

const BOT_IDS: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

function mapOutcome(outcome: ScheduleEntry["lastOutcome"]): {
  label: string;
  tone: StatusTone;
} | null {
  if (!outcome) return null;
  const zh = language() === "zh";
  switch (outcome) {
    case "passed":
    case "pass":
      return { label: opsT("scheduleOutcomePass"), tone: "ok" };
    case "failed":
    case "issue":
      return { label: zh ? "失败" : "Failed", tone: "err" };
    case "running":
      return { label: zh ? "运行中" : "Running", tone: "working" };
    case "blocked":
      return { label: opsT("scheduleOutcomeBlocked"), tone: "warn" };
    case "skipped":
      return { label: opsT("scheduleOutcomeSkipped"), tone: "idle" };
    case "idle":
      return { label: zh ? "待命" : "Idle", tone: "idle" };
    default:
      return null;
  }
}

function mapHistoryOutcome(outcome: ScheduleRunRecord["outcome"]): {
  label: string;
  tone: StatusTone;
} {
  const zh = language() === "zh";
  if (outcome === "passed") return { label: opsT("scheduleOutcomePass"), tone: "ok" };
  if (outcome === "running") return { label: zh ? "运行中" : "Running", tone: "working" };
  if (outcome === "skipped") return { label: opsT("scheduleOutcomeSkipped"), tone: "idle" };
  return { label: zh ? "失败" : "Failed", tone: "err" };
}

export function SchedulesTab(props: SchedulesTabProps) {
  let alive = true;
  effect(() => () => {
    alive = false;
  });

  const zh = () => language() === "zh";
  const error = signal("");
  const notice = signal("");
  const failed = () => {
    if (alive) {
      error.set(
        zh()
          ? "操作未完成，请检查连接与日程表达式。"
          : "Action failed. Check your connection and schedule rhythm.",
      );
    }
  };

  const view = signal<CalendarUnit | "list">("list");
  const selected = signal("");
  const showCreateForm = signal(false);
  const draftBotId = signal<InsectId>("dragonfly");
  const draftTitle = signal("");
  const draftTask = signal("");
  const draftTime = signal("08:30");
  const draftRhythm = signal(zh() ? "每天 08:30" : "daily 08:30");

  const editingId = signal<string | null>(null);
  const editTitleDraft = signal("");
  const editTaskDraft = signal("");
  const editTimeDraft = signal("08:30");
  const editRhythmDraft = signal("");

  const triggeringId = signal<string | null>(null);
  const confirmingDeleteId = signal<string | null>(null);
  const deletingId = signal<string | null>(null);
  const expandedHistory = signal<Record<string, boolean>>({});

  const createRhythmError = () => validateRhythmInput(draftRhythm());
  const editRhythmError = () => (editingId() ? validateRhythmInput(editRhythmDraft()) : null);

  const toggle = async (id: string, enabled: boolean) => {
    error.set("");
    try {
      await props.onToggleSchedule(id, enabled);
    } catch {
      failed();
    }
  };

  const handleCreate = () => {
    const title = draftTitle().trim();
    const rhythm = draftRhythm().trim();
    const task = draftTask().trim();
    if (!title || !rhythm || createRhythmError()) return;
    error.set("");
    void Promise.resolve(
      props.onCreateSchedule?.({
        botId: draftBotId(),
        title,
        ...(task ? { task } : {}),
        rhythm,
      }),
    )
      .then(() => {
        if (!alive) return;
        draftTitle.set("");
        draftTask.set("");
        draftTime.set("08:30");
        draftRhythm.set("每天 08:30");
        showCreateForm.set(false);
        notice.set(zh() ? `已创建日程「${title}」` : `Created schedule "${title}"`);
      })
      .catch(failed);
  };

  const handleStartEdit = (entry: ScheduleEntry) => {
    editingId.set(entry.id);
    editTitleDraft.set(entry.title);
    editTaskDraft.set(entry.task ?? "");
    editTimeDraft.set(extractTimeFromRhythm(entry.rhythm, "08:30"));
    editRhythmDraft.set(entry.rhythm);
    confirmingDeleteId.set(null);
  };

  const handleSaveEdit = (entry: ScheduleEntry) => {
    const nextTitle = editTitleDraft().trim();
    const nextRhythm = editRhythmDraft().trim();
    const nextTask = editTaskDraft().trim();
    if (!nextTitle || !nextRhythm || validateRhythmInput(nextRhythm)) return;
    error.set("");
    const op = props.onUpdateSchedule
      ? props.onUpdateSchedule(entry.id, {
          title: nextTitle,
          task: nextTask,
          rhythm: nextRhythm,
        })
      : props.onUpdateScheduleRhythm?.(entry.id, nextRhythm);
    void Promise.resolve(op)
      .then(() => {
        if (!alive) return;
        editingId.set(null);
        notice.set(zh() ? `已更新日程「${nextTitle}」` : `Updated schedule "${nextTitle}"`);
      })
      .catch(failed);
  };

  const handleTriggerNow = (entry: ScheduleEntry) => {
    if (triggeringId()) return;
    error.set("");
    notice.set("");
    triggeringId.set(entry.id);
    void Promise.resolve(props.onTriggerScheduleNow?.(entry.id))
      .then(() => {
        if (!alive) return;
        notice.set(
          zh()
            ? `已立即触发「${entry.title}」（刚刚已触发）`
            : `Triggered "${entry.title}" just now`,
        );
      })
      .catch(failed)
      .finally(() => {
        if (alive && triggeringId() === entry.id) triggeringId.set(null);
      });
  };

  const handleConfirmDelete = (entry: ScheduleEntry) => {
    if (deletingId()) return;
    error.set("");
    deletingId.set(entry.id);
    void Promise.resolve(props.onDeleteSchedule?.(entry.id))
      .then(() => {
        if (!alive) return;
        confirmingDeleteId.set(null);
        if (editingId() === entry.id) editingId.set(null);
        if (selected() === entry.id) selected.set("");
        notice.set(zh() ? `已取消日程「${entry.title}」` : `Removed schedule "${entry.title}"`);
      })
      .catch(failed)
      .finally(() => {
        if (alive && deletingId() === entry.id) deletingId.set(null);
      });
  };

  const renderPresetPills = (
    prefix: string,
    currentRhythm: () => string,
    currentTime: () => string,
    onPick: (rhythm: string) => void,
  ) => (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
      <Each of={SCHEDULE_PRESETS} key={(p) => p.key}>
        {(preset) => {
          const built = () => preset().build(currentTime().trim() || "08:30");
          const active = () => currentRhythm().trim() === built();
          return (
            <Button
              testID={`${prefix}-${preset().key}`}
              accessibilityLabel={zh() ? preset().labelZh : preset().labelEn}
              onPress={() => onPick(built())}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: RADIUS.pill,
                borderWidth: 1,
                borderColor: active() ? palette().ink : palette().border,
                backgroundColor: active() ? palette().surfaceSubtle : palette().surface,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: active() ? "600" : "500",
                  color: palette().ink,
                }}
              >
                {zh() ? preset().labelZh : preset().labelEn}
              </Text>
            </Button>
          );
        }}
      </Each>
    </View>
  );

  const renderScheduleRow = (entry: () => ScheduleEntry, idx: () => number) => {
    const insect = () => assistantTheme(entry().botId);
    const insectName = () => (zh() ? insect().labelZh : insect().labelEn);
    const outcome = () => mapOutcome(entry().lastOutcome);
    const isEditing = () => editingId() === entry().id;
    const isConfirmingDelete = () => confirmingDeleteId() === entry().id;
    const isTriggering = () => triggeringId() === entry().id;
    const historyOpen = () => Boolean(expandedHistory()[entry().id]);
    const runs = () => entry().recentRuns ?? [];

    return (
      <View
        testID={`ops-schedule-row-${entry().id}`}
        style={{
          borderTopWidth: idx() === 0 ? 0 : 1,
          borderTopColor: palette().border,
          paddingHorizontal: 14,
          paddingVertical: 12,
          gap: 8,
          opacity: entry().enabled ? 1 : 0.72,
        }}
      >
        {/* Top meta row: bot dot + name + last outcome + last run time + switch */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1, flexWrap: "wrap" }}>
            <View
              style={{
                width: 8,
                height: 8,
                borderRadius: RADIUS.pill,
                backgroundColor: insect().fill,
                borderWidth: 1.5,
                borderColor: insect().stroke,
              }}
            />
            <Text style={{ fontSize: 11.5, fontWeight: "500", color: palette().inkMuted }}>
              {insectName()}
            </Text>
            <If when={outcome() !== null}>
              <StatusChip testID={`ops-schedule-outcome-${entry().id}`} tone={outcome()?.tone ?? "idle"}>
                {outcome()?.label ?? ""}
              </StatusChip>
            </If>
            <If when={Boolean(entry().lastRunAt)}>
              <Text
                testID={`ops-schedule-last-${entry().id}`}
                style={{
                  fontSize: 11,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {zh()
                  ? `上次：${formatSchedulePastTime(entry().lastRunAt)}`
                  : `Last: ${formatSchedulePastTime(entry().lastRunAt)}`}
              </Text>
            </If>
          </View>
          <Switch
            testID={`ops-schedule-switch-${entry().id}`}
            checked={entry().enabled}
            accessibilityLabel={entry().title}
            onCheckedChange={(checked) => void toggle(entry().id, checked)}
          />
        </View>

        {/* Title & independent task prompt summary */}
        <View style={{ gap: 3 }}>
          <Text style={{ fontSize: 13.5, fontWeight: "600", color: palette().ink }}>
            {entry().title}
          </Text>
          <If when={Boolean(entry().task)}>
            <Text
              testID={`ops-schedule-task-${entry().id}`}
              style={{ fontSize: 12, lineHeight: 17, color: palette().inkMuted }}
            >
              {entry().task ?? ""}
            </Text>
          </If>
        </View>

        {/* Rhythm + human-readable nextRunAt countdown + uniform xs action row */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            flexWrap: "wrap",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <MetaTag>{entry().rhythm}</MetaTag>
            <Text
              testID={`ops-schedule-rhythm-${entry().id}`}
              style={{
                fontSize: 11,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {opsT("scheduleNextRun", { time: formatScheduleNextRun(entry().nextRunAt) })}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <V2Button
              testID={`ops-schedule-history-toggle-${entry().id}`}
              variant="ghost"
              size="xs"
              onPress={() =>
                expandedHistory.update((prev) => ({ ...prev, [entry().id]: !prev[entry().id] }))
              }
            >
              {zh()
                ? `${historyOpen() ? "▾" : "▸"} 近期执行 (${runs().length})`
                : `${historyOpen() ? "▾" : "▸"} History (${runs().length})`}
            </V2Button>
            <V2Button
              testID={`ops-schedule-trigger-${entry().id}`}
              variant="secondary"
              size="xs"
              busy={isTriggering()}
              disabled={isTriggering()}
              onPress={() => handleTriggerNow(entry())}
            >
              {isTriggering() ? (zh() ? "触发中…" : "Running…") : opsT("scheduleTriggerNow")}
            </V2Button>
            <V2Button
              testID={`ops-schedule-edit-btn-${entry().id}`}
              variant="ghost"
              size="xs"
              onPress={() => (isEditing() ? editingId.set(null) : handleStartEdit(entry()))}
            >
              {opsT("scheduleEditTime")}
            </V2Button>
            <If when={!isConfirmingDelete()}>
              <V2Button
                testID={`ops-schedule-delete-${entry().id}`}
                variant="ghost"
                size="xs"
                onPress={() => confirmingDeleteId.set(entry().id)}
              >
                {opsT("scheduleDelete")}
              </V2Button>
            </If>
            <If when={isConfirmingDelete()}>
              <View
                testID={`ops-schedule-delete-confirm-bar-${entry().id}`}
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <V2Button
                  testID={`ops-schedule-delete-confirm-${entry().id}`}
                  variant="destructive"
                  size="xs"
                  busy={deletingId() === entry().id}
                  disabled={deletingId() === entry().id}
                  onPress={() => handleConfirmDelete(entry())}
                >
                  {zh() ? "确认取消" : "Confirm"}
                </V2Button>
                <V2Button
                  testID={`ops-schedule-delete-cancel-${entry().id}`}
                  variant="ghost"
                  size="xs"
                  onPress={() => confirmingDeleteId.set(null)}
                >
                  {zh() ? "保留" : "Keep"}
                </V2Button>
              </View>
            </If>
          </View>
        </View>

        {/* Expandable recent execution history */}
        <If when={historyOpen()}>
          <View
            testID={`ops-schedule-history-${entry().id}`}
            style={{
              marginTop: 2,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
              gap: 6,
            }}
          >
            <If when={runs().length === 0}>
              <Text style={{ fontSize: 11.5, color: palette().inkSubtle }}>
                {zh() ? "暂无历史执行记录，点击「立即触发」可试跑一次。" : "No execution history yet."}
              </Text>
            </If>
            <Each of={runs()} key={(r) => r.id}>
              {(run) => {
                const st = () => mapHistoryOutcome(run().outcome);
                return (
                  <View
                    testID={`ops-schedule-run-${run().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "flex-start",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingVertical: 4,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: 1 }}>
                      <StatusChip testID={`ops-schedule-run-status-${run().id}`} tone={st().tone}>
                        {st().label}
                      </StatusChip>
                      <Text style={{ fontSize: 11.5, color: palette().inkMuted, flex: 1 }}>
                        {formatRunSummary(run().outcome, run().summary) ||
                          (zh() ? "已按计划执行" : "Executed on schedule")}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 11,
                        color: palette().inkSubtle,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                        flexShrink: 0,
                      }}
                    >
                      {formatSchedulePastTime(run().startedAt)}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>

        {/* Inline edit form: title + task prompt + quick frequency pills + rhythm */}
        <If when={isEditing()}>
          <View
            testID={`ops-schedule-edit-bar-${entry().id}`}
            style={{
              marginTop: 4,
              padding: 10,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().borderStrong,
              backgroundColor: palette().canvas,
              gap: 8,
            }}
          >
            <Input
              testID={`ops-schedule-edit-title-${entry().id}`}
              value={editTitleDraft()}
              placeholder={opsT("scheduleTitlePlaceholder")}
              onChange={(e) => editTitleDraft.set(e.value)}
              style={fieldStyle({ density: "compact", tone: "surface" })}
            />
            <Input
              testID={`ops-schedule-edit-task-${entry().id}`}
              multiline={true}
              value={editTaskDraft()}
              placeholder={zh() ? "具体任务指令（选填，留空则按标题执行）" : "Task instructions (optional)"}
              onChange={(e) => editTaskDraft.set(e.value)}
              style={{
                ...fieldStyle({ multiline: true, tone: "surface" }),
                minHeight: 58,
              }}
            />
            {renderPresetPills(
              `ops-schedule-edit-preset-${entry().id}`,
              editRhythmDraft,
              editTimeDraft,
              (rhythm) => editRhythmDraft.set(rhythm),
            )}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Input
                testID={`ops-schedule-edit-time-${entry().id}`}
                value={editTimeDraft()}
                placeholder="08:30"
                onChange={(e) => {
                  editTimeDraft.set(e.value);
                  const cur = editRhythmDraft().trim();
                  if (/^\d{1,2}:\d\d$/.test(e.value.trim()) && /\d{1,2}:\d\d$/.test(cur)) {
                    editRhythmDraft.set(cur.replace(/\d{1,2}:\d\d$/, e.value.trim()));
                  }
                }}
                style={{
                  ...fieldStyle({ density: "compact", tone: "surface" }),
                  width: 84,
                  fontFamily: "monospace",
                }}
              />
              <Input
                testID={`ops-schedule-edit-input-${entry().id}`}
                value={editRhythmDraft()}
                placeholder={opsT("scheduleRhythmPlaceholder")}
                onChange={(e) => editRhythmDraft.set(e.value)}
                onSubmit={() => handleSaveEdit(entry())}
                style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 160 }}
              />
              <V2Button
                testID={`ops-schedule-edit-cancel-${entry().id}`}
                variant="ghost"
                size="xs"
                onPress={() => editingId.set(null)}
              >
                {opsT("scheduleCancel")}
              </V2Button>
              <V2Button
                testID={`ops-schedule-edit-save-${entry().id}`}
                variant="primary"
                size="xs"
                disabled={!editTitleDraft().trim() || !editRhythmDraft().trim() || Boolean(editRhythmError())}
                onPress={() => handleSaveEdit(entry())}
              >
                {opsT("scheduleSaveTime")}
              </V2Button>
            </View>
            <If when={Boolean(editRhythmError())}>
              <Text testID={`ops-schedule-edit-err-${entry().id}`} style={{ fontSize: 11, color: palette().destructive }}>
                {editRhythmError() ?? ""}
              </Text>
            </If>
          </View>
        </If>
      </View>
    );
  };

  return (
    <View testID="ops-schedules-tab" style={{ gap: 12 }}>
      <If when={Boolean(error())}>
        <InlineBanner testID="ops-schedule-error-banner" tone="err" title={error()} />
      </If>
      <If when={Boolean(notice())}>
        <InlineBanner testID="ops-schedule-notice-banner" tone="ok" title={notice()} />
      </If>

      {/* Toolbar: count + view switch + primary CTA */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().inkSubtle }}>
            {`${opsT("tabSchedules")} · ${props.schedules.length}`}
          </Text>
          <View style={{ flexDirection: "row", gap: 4 }}>
            <Each of={["list", "week", "month"] as const} key={(unit) => unit}>
              {(unit) => (
                <V2Button
                  size="xs"
                  testID={"schedule-view-" + unit()}
                  variant={view() === unit() ? "primary" : "ghost"}
                  onPress={() => {
                    view.set(unit());
                    selected.set("");
                  }}
                >
                  {zh() ? { week: "周", month: "月", list: "列表" }[unit()] : unit()}
                </V2Button>
              )}
            </Each>
          </View>
        </View>
        <V2Button
          testID="ops-schedule-new-btn"
          variant="secondary"
          size="sm"
          onPress={() => {
            showCreateForm.set(!showCreateForm());
            error.set("");
          }}
        >
          {opsT("scheduleNewButton")}
        </V2Button>
      </View>

      {/* Structured Create Schedule Form */}
      <If when={showCreateForm()}>
        <View
          testID="ops-schedule-create-form"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().surface,
            padding: 14,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: palette().ink }}>
            {opsT("scheduleCreateTitle")}
          </Text>

          {/* Bot selector */}
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {opsT("scheduleBotLabel")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Each of={BOT_IDS} key={(id) => id}>
                {(id) => {
                  const insect = () => assistantTheme(id());
                  const active = () => draftBotId() === id();
                  return (
                    <Button
                      testID={`ops-schedule-bot-${id()}`}
                      accessibilityLabel={zh() ? insect().labelZh : insect().labelEn}
                      onPress={() => draftBotId.set(id())}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: RADIUS.pill,
                        borderWidth: 1,
                        borderColor: active() ? palette().ink : palette().border,
                        backgroundColor: active() ? palette().surfaceSubtle : palette().canvas,
                      }}
                    >
                      <View
                        style={{
                          width: 7,
                          height: 7,
                          borderRadius: RADIUS.pill,
                          backgroundColor: insect().fill,
                          borderWidth: 1,
                          borderColor: insect().stroke,
                        }}
                      />
                      <Text style={{ fontSize: 11, color: palette().ink }}>
                        {zh() ? insect().labelZh : insect().labelEn}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>

          {/* Title & independent task prompt */}
          <Input
            testID="ops-schedule-title-input"
            value={draftTitle()}
            placeholder={opsT("scheduleTitlePlaceholder")}
            onChange={(e) => draftTitle.set(e.value)}
            style={fieldStyle({ density: "compact", tone: "canvas" })}
          />
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {zh() ? "具体任务指令" : "Task instructions"}
            </Text>
            <Input
              testID="ops-schedule-task-input"
              multiline={true}
              value={draftTask()}
              placeholder={
                zh()
                  ? "填写每次巡航时发送给助手的完整指令（选填），例如：检索近 24 小时新文献并核验 DOI…"
                  : "Optional detailed prompt executed on each scheduled run…"
              }
              onChange={(e) => draftTask.set(e.value)}
              style={{
                ...fieldStyle({ multiline: true, tone: "canvas" }),
                minHeight: 68,
              }}
            />
          </View>

          {/* Quick frequency preset pills + time + rhythm expression */}
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {zh() ? "快捷频率与执行时间" : "Frequency & Time"}
            </Text>
            {renderPresetPills("ops-schedule-preset", draftRhythm, draftTime, (rhythm) =>
              draftRhythm.set(rhythm),
            )}
            <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <Input
                testID="ops-schedule-time-input"
                value={draftTime()}
                placeholder="08:30"
                onChange={(e) => {
                  draftTime.set(e.value);
                  const cur = draftRhythm().trim();
                  if (/^\d{1,2}:\d\d$/.test(e.value.trim()) && /\d{1,2}:\d\d$/.test(cur)) {
                    draftRhythm.set(cur.replace(/\d{1,2}:\d\d$/, e.value.trim()));
                  }
                }}
                style={{
                  ...fieldStyle({ density: "compact", tone: "canvas" }),
                  width: 88,
                  fontFamily: "monospace",
                }}
              />
              <Input
                testID="ops-schedule-rhythm-input"
                value={draftRhythm()}
                placeholder={opsT("scheduleRhythmPlaceholder")}
                onChange={(e) => draftRhythm.set(e.value)}
                onSubmit={handleCreate}
                style={{
                  ...fieldStyle({ density: "compact", tone: "canvas" }),
                  flex: 1,
                  minWidth: 160,
                }}
              />
            </View>
            <If when={Boolean(createRhythmError())}>
              <Text testID="ops-schedule-rhythm-err" style={{ fontSize: 11, color: palette().destructive }}>
                {createRhythmError() ?? ""}
              </Text>
            </If>
          </View>

          <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
            <V2Button
              testID="ops-schedule-create-cancel"
              variant="ghost"
              size="xs"
              onPress={() => showCreateForm.set(false)}
            >
              {opsT("scheduleCancel")}
            </V2Button>
            <V2Button
              testID="ops-schedule-create-submit"
              variant="primary"
              size="xs"
              disabled={!draftTitle().trim() || !draftRhythm().trim() || Boolean(createRhythmError())}
              onPress={handleCreate}
            >
              {opsT("scheduleCreateSubmit")}
            </V2Button>
          </View>
        </View>
      </If>

      {/* Empty state with CTA */}
      <If when={props.schedules.length === 0}>
        <View
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 18,
            gap: 8,
            alignItems: "flex-start",
          }}
        >
          <Text style={{ fontSize: 12.5, color: palette().inkSubtle }}>
            {opsT("scheduleEmpty")}
          </Text>
          <V2Button
            variant="secondary"
            size="xs"
            onPress={() => showCreateForm.set(true)}
          >
            {opsT("scheduleNewButton")}
          </V2Button>
        </View>
      </If>

      {/* Calendar view (rendered above selected detail card so clicking never shifts the calendar) */}
      <If when={view() !== "list"}>
        <ScheduleCalendar
          unit={view() === "month" ? "month" : "week"}
          schedules={props.schedules}
          selected={selected()}
          onOpen={(id) => selected.set(id === selected() ? "" : id)}
        />
      </If>

      {/* Single-layer Paper Light schedule list (or selected event detail below calendar) */}
      <If
        when={
          props.schedules.filter((s) => view() === "list" || selected() === s.id).length > 0
        }
      >
        <View
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
          }}
        >
          <Each
            of={props.schedules.filter((s) => view() === "list" || selected() === s.id)}
            key={(s) => s.id}
          >
            {(entry, idx) => renderScheduleRow(entry, idx)}
          </Each>
        </View>
      </If>
    </View>
  );
}
