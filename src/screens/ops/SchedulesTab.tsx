import { fieldStyle } from "../../primitives/fields";
import { ScheduleCalendar, type CalendarUnit } from "./ScheduleCalendar";
import { effect, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { ScheduleEntry } from "../../client";
import { language } from "../../i18n";
import { InlineBanner, MetaTag, Switch, V2Button } from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import { opsT } from "./strings";

export interface SchedulesTabProps {
  schedules: readonly ScheduleEntry[];
  onToggleSchedule: (scheduleId: string, enabled: boolean) => Promise<void> | void;
  onCreateSchedule?: (input: {
    botId: InsectId;
    title: string;
    rhythm: string;
  }) => Promise<ScheduleEntry | void> | void;
  onUpdateScheduleRhythm?: (
    scheduleId: string,
    rhythm: string,
  ) => Promise<ScheduleEntry | void> | void;
  onTriggerScheduleNow?: (scheduleId: string) => Promise<ScheduleEntry | void> | void;
  onDeleteSchedule?: (scheduleId: string) => Promise<void> | void;
}

const BOT_IDS: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

function outcomeBadge(outcome: ScheduleEntry["lastOutcome"]): {
  label: string;
  tone: "accent" | "warn" | "default";
} | null {
  if (!outcome) return null;
  if (outcome === "pass") return { label: opsT("scheduleOutcomePass"), tone: "accent" };
  if (outcome === "issue") return { label: opsT("scheduleOutcomeIssue"), tone: "warn" };
  return { label: opsT("scheduleOutcomeBlocked"), tone: "warn" };
}

export function SchedulesTab(props: SchedulesTabProps) {
  let alive = true;
  effect(() => () => { alive = false; });
  const error = signal("");
  const failed = () => {
    if (alive) error.set(language() === "zh" ? "操作未完成，请检查连接与日程时间。" : "Check your connection and schedule time.");
  };
  const view = signal<CalendarUnit | "list">("list");
  const selected = signal("");
  const showCreateForm = signal(false);
  const draftBotId = signal<InsectId>("dragonfly");
  const draftTitle = signal("");
  const draftRhythm = signal("每天 08:30");

  const editingId = signal<string | null>(null);
  const editRhythmDraft = signal("");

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
    if (!title || !rhythm) return;
    void Promise.resolve(
      props.onCreateSchedule?.({
        botId: draftBotId(),
        title,
        rhythm,
      }),
    ).then(() => {
      if (!alive) return;
      draftTitle.set("");
      draftRhythm.set("每天 08:30");
      showCreateForm.set(false);
      error.set("");
    }).catch(failed);
  };

  const handleStartEditTime = (entry: ScheduleEntry) => {
    editingId.set(entry.id);
    editRhythmDraft.set(entry.rhythm);
  };

  const handleSaveEditTime = (scheduleId: string) => {
    const nextRhythm = editRhythmDraft().trim();
    if (!nextRhythm) return;
    void Promise.resolve(props.onUpdateScheduleRhythm?.(scheduleId, nextRhythm)).then(() => {
      if (!alive) return;
      editingId.set(null);
      error.set("");
    }).catch(failed);
  };

  return (
    <View testID="ops-schedules-tab" style={{ gap: 10 }}>
      <If when={Boolean(error())}><InlineBanner tone="err" title={error()} /></If>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().inkSubtle }}>
          {`${opsT("tabSchedules")} · ${props.schedules.length}`}
        </Text>
        <View style={{flexDirection:"row", gap:6}}>
          <Each of={["week","month","list"] as const} key={unit => unit}>
            {unit => <V2Button size="sm" testID={"schedule-view-" + unit()}
              variant={view() === unit() ? "primary" : "ghost"}
              onPress={() => { view.set(unit()); selected.set(""); }}>
              {language() === "zh" ? {week:"周",month:"月",list:"列表"}[unit()] : unit()}
            </V2Button>}
          </Each>
        </View>
        <V2Button
          testID="ops-schedule-new-btn"
          variant="secondary"
          size="sm"
          onPress={() => showCreateForm.set(!showCreateForm())}
        >
          {opsT("scheduleNewButton")}
        </V2Button>
      </View>

      {/* Lightweight New Schedule Form */}
      <If when={showCreateForm()}>
        <View
          testID="ops-schedule-create-form"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().canvas,
            padding: 12,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
            {opsT("scheduleCreateTitle")}
          </Text>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 11, color: palette().inkMuted }}>
              {opsT("scheduleBotLabel")}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <Each of={BOT_IDS} key={(id) => id}>
                {(id) => {
                  const insect = () => assistantTheme(id());
                  const selected = () => draftBotId() === id();
                  return (
                    <Button
                      testID={`ops-schedule-bot-${id()}`}
                      accessibilityLabel={
                        language() === "zh" ? insect().labelZh : insect().labelEn
                      }
                      onPress={() => draftBotId.set(id())}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingHorizontal: 9,
                        paddingVertical: 5,
                        borderRadius: RADIUS.pill,
                        borderWidth: 1,
                        borderColor: selected() ? palette().ink : palette().border,
                        backgroundColor: selected() ? palette().surfaceSubtle : palette().surface,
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
                        {language() === "zh" ? insect().labelZh : insect().labelEn}
                      </Text>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            <Input
              testID="ops-schedule-title-input"
              value={draftTitle()}
              placeholder={opsT("scheduleTitlePlaceholder")}
              onChange={(e) => draftTitle.set(e.value)}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 2, minWidth: 200 }}
            />
            <Input
              testID="ops-schedule-rhythm-input"
              value={draftRhythm()}
              placeholder={opsT("scheduleRhythmPlaceholder")}
              onChange={(e) => draftRhythm.set(e.value)}
              onSubmit={handleCreate}
              style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1, minWidth: 140 }}
            />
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
              disabled={!draftTitle().trim() || !draftRhythm().trim()}
              onPress={handleCreate}
            >
              {opsT("scheduleCreateSubmit")}
            </V2Button>
          </View>
        </View>
      </If>

      <If when={props.schedules.length === 0}>
        <Text style={{ fontSize: 12, color: palette().inkSubtle, paddingVertical: 12 }}>
          {opsT("scheduleEmpty")}
        </Text>
      </If>

      <Each of={props.schedules.filter(s => view() === "list" || selected() === s.id)} key={(s) => s.id}>
        {(entry) => {
          const insect = () => assistantTheme(entry().botId);
          const insectName = () =>
            language() === "zh" ? insect().labelZh : insect().labelEn;
          const badge = () => outcomeBadge(entry().lastOutcome);
          const isEditing = () => editingId() === entry().id;

          return (
            <View
              testID={`ops-schedule-row-${entry().id}`}
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                paddingHorizontal: 14,
                paddingVertical: 11,
                gap: 8,
                opacity: entry().enabled ? 1 : 0.72,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flex: 1 }}>
                  <View
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: RADIUS.pill,
                      backgroundColor: insect().fill,
                      borderWidth: 1.5,
                      borderColor: insect().stroke,
                    }}
                  />
                  <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
                    {insectName()}
                  </Text>
                  <If when={badge() !== null}>
                    <MetaTag tone={badge()?.tone ?? "default"}>{badge()?.label ?? ""}</MetaTag>
                  </If>
                </View>
                <Switch
                  testID={`ops-schedule-switch-${entry().id}`}
                  checked={entry().enabled}
                  accessibilityLabel={entry().title}
                  onCheckedChange={(checked) => void toggle(entry().id, checked)}
                />
              </View>

              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                {entry().title}
              </Text>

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
                  <Text
                    testID={`ops-schedule-rhythm-${entry().id}`}
                    style={{
                      fontSize: 11,
                      color: palette().inkSubtle,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {entry().rhythm}
                  </Text>
                  <Text
                    testID={`ops-schedule-next-${entry().id}`}
                    style={{
                      fontSize: 11,
                      color: palette().inkMuted,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {opsT("scheduleNextRun", { time: entry().nextRunAt })}
                  </Text>
                </View>

                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <V2Button
                    testID={`ops-schedule-trigger-${entry().id}`}
                    variant="secondary"
                    size="xs"
                    onPress={() => { error.set(""); void Promise.resolve(props.onTriggerScheduleNow?.(entry().id)).catch(failed); }}
                  >
                    {opsT("scheduleTriggerNow")}
                  </V2Button>
                  <V2Button
                    testID={`ops-schedule-edit-btn-${entry().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() =>
                      isEditing() ? editingId.set(null) : handleStartEditTime(entry())
                    }
                  >
                    {opsT("scheduleEditTime")}
                  </V2Button>
                  <V2Button
                    testID={`ops-schedule-delete-${entry().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => { error.set(""); void Promise.resolve(props.onDeleteSchedule?.(entry().id)).catch(failed); }}
                  >
                    {opsT("scheduleDelete")}
                  </V2Button>
                </View>
              </View>

              {/* Inline edit rhythm bar */}
              <If when={isEditing()}>
                <View
                  testID={`ops-schedule-edit-bar-${entry().id}`}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    paddingTop: 6,
                    borderTopWidth: 1,
                    borderTopColor: palette().border,
                  }}
                >
                  <Input
                    testID={`ops-schedule-edit-input-${entry().id}`}
                    value={editRhythmDraft()}
                    placeholder={opsT("scheduleRhythmPlaceholder")}
                    onChange={(e) => editRhythmDraft.set(e.value)}
                    onSubmit={() => handleSaveEditTime(entry().id)}
                    style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
                  />
                  <V2Button
                    testID={`ops-schedule-edit-save-${entry().id}`}
                    variant="primary"
                    size="xs"
                    disabled={!editRhythmDraft().trim()}
                    onPress={() => handleSaveEditTime(entry().id)}
                  >
                    {opsT("scheduleSaveTime")}
                  </V2Button>
                </View>
              </If>
            </View>
          );
        }}
      </Each>
      <If when={view() !== "list"}>
        <ScheduleCalendar unit={view() === "month" ? "month" : "week"} schedules={props.schedules}
          selected={selected()} onOpen={id => selected.set(id === selected() ? "" : id)} />
      </If>
    </View>
  );
}
