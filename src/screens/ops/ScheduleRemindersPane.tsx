import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ReminderItem } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, Segmented, UiIcon, V2Button } from "../../primitives";
import { focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatLocalDateKey } from "./cn-holidays";
import { formatHourMinute } from "./ScheduleCalendar";

export type ReminderFilter = "today" | "scheduled" | "completed";

export interface ScheduleRemindersPaneProps {
  reminders: readonly ReminderItem[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onToggleComplete: (item: ReminderItem, completed: boolean) => Promise<void> | void;
  onQuickAdd: (title: string) => Promise<void> | void;
  onOpenReminder: (item: ReminderItem) => void;
  now?: Date;
}

/**
 * Apple Reminders-inspired collapsible side pane:
 * - Today / Scheduled / Completed segmented filter
 * - One-click completion check circle
 * - Press Enter in quick-add field to instantly create a reminder
 */
export function ScheduleRemindersPane(props: ScheduleRemindersPaneProps) {
  const zh = () => language() === "zh";
  const filter = signal<ReminderFilter>("today");
  const quickTitle = signal("");
  const busyAdd = signal(false);

  const todayKey = () => formatLocalDateKey(props.now ?? new Date());
  const openCount = () => props.reminders.filter((r) => !r.completed).length;

  const filtered = () => {
    const mode = filter();
    const today = todayKey();
    const rows = props.reminders.filter((item) => {
      if (mode === "completed") return item.completed;
      if (item.completed) return false;
      if (mode === "today") {
        const dueKey = formatLocalDateKey(new Date(item.dueAt));
        return dueKey <= today;
      }
      return true;
    });
    return rows.sort((a, b) => a.dueAt - b.dueAt);
  };

  const handleQuickAdd = () => {
    const title = quickTitle().trim();
    if (!title || busyAdd()) return;
    busyAdd.set(true);
    void Promise.resolve(props.onQuickAdd(title))
      .then(() => quickTitle.set(""))
      .finally(() => busyAdd.set(false));
  };

  const priorityColor = (priority?: ReminderItem["priority"]) => {
    if (priority === "high") return palette().destructive;
    if (priority === "medium") return palette().warn;
    return palette().inkSubtle;
  };

  const formatDueLabel = (ts: number) => {
    const d = new Date(ts);
    const key = formatLocalDateKey(d);
    if (key === todayKey()) {
      return `${zh() ? "今天" : "Today"} ${formatHourMinute(ts)}`;
    }
    return `${d.getMonth() + 1}/${d.getDate()} ${formatHourMinute(ts)}`;
  };

  return (
    <View>
      <If when={props.collapsed}>
        <View
          testID="reminders-pane-collapsed"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 8,
            alignItems: "center",
            gap: 6,
          }}
        >
          <V2Button
            testID="reminders-pane-toggle"
            size="xs"
            variant="ghost"
            onPress={props.onToggleCollapse}
          >
            {zh() ? `提醒 (${openCount()})` : `Reminders (${openCount()})`}
          </V2Button>
        </View>
      </If>

      <If when={!props.collapsed}>
        <View
          testID="reminders-pane"
          style={{
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surface,
            padding: 12,
            gap: 10,
          }}
        >
      {/* Header */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
            {zh() ? "提醒事项" : "Reminders"}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense,
              color: palette().inkSubtle,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {`${openCount()}`}
          </Text>
        </View>
        <V2Button
          testID="reminders-pane-toggle"
          size="xs"
          variant="ghost"
          onPress={props.onToggleCollapse}
        >
          {zh() ? "收起" : "Hide"}
        </V2Button>
      </View>

      {/* Filter segmented control */}
      <Segmented<ReminderFilter>
        testID="reminders-filter-segmented"
        label={zh() ? "提醒过滤" : "Reminder filter"}
        size="sm"
        fullWidth
        value={filter()}
        onChange={(v) => filter.set(v)}
        options={[
          { value: "today", label: zh() ? "今日" : "Today", testID: "reminders-filter-today" },
          { value: "scheduled", label: zh() ? "计划" : "Scheduled", testID: "reminders-filter-scheduled" },
          { value: "completed", label: zh() ? "已完成" : "Done", testID: "reminders-filter-completed" },
        ]}
      />

      {/* Quick add input */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="reminders-quick-add-input"
          value={quickTitle()}
          placeholder={zh() ? "输入提醒，回车快速添加…" : "Add reminder, press Enter…"}
          onChange={(e) => quickTitle.set(e.value)}
          onSubmit={handleQuickAdd}
          style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), flex: 1 }}
        />
        <V2Button
          testID="reminders-quick-add-btn"
          size="xs"
          variant="secondary"
          disabled={!quickTitle().trim() || busyAdd()}
          onPress={handleQuickAdd}
        >
          +
        </V2Button>
      </View>

      {/* List */}
      <If when={filtered().length === 0}>
        <Text
          testID="reminders-empty"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingVertical: 8 }}
        >
          {filter() === "completed"
            ? zh()
              ? "暂无已完成提醒"
              : "No completed reminders"
            : zh()
              ? "当前无待办提醒，可直接在上方输入添加。"
              : "No reminders here. Type above to add one."}
        </Text>
      </If>

      <View style={{ gap: SPACE.smOptical }}>
        <Each of={filtered()} key={(r) => r.id}>
          {(item) => (
            <View
              testID={`reminder-row-${item().id}`}
              style={{
                flexDirection: "row",
                alignItems: "flex-start",
                gap: SPACE.sm,
                paddingHorizontal: SPACE.sm,
                paddingVertical: SPACE.sm,
                borderRadius: RADIUS.control,
                backgroundColor: palette().surfaceSubtle,
                opacity: item().completed ? 0.65 : 1,
              }}
            >
              <View
                role="button"
                testID={`reminder-check-${item().id}`}
                accessibilityLabel={item().title}
                onPress={() => void props.onToggleComplete(item(), !item().completed)}
                hoverStyle={{ backgroundColor: palette().surfaceHover }}
                activeStyle={{ transform: [{ scale: 0.94 }] }}
                focusVisibleStyle={focusRingStyle()}
                style={{
                  width: 18,
                  height: 18,
                  marginTop: SPACE.xxs,
                  borderRadius: RADIUS.pill,
                  borderWidth: 1,
                  borderColor: item().completed ? palette().ok : priorityColor(item().priority),
                  backgroundColor: item().completed ? palette().okSurface : palette().surface,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <If when={item().completed}>
                  <UiIcon name="check" size={11} color={palette().ok} strokeWidth={2.2} />
                </If>
              </View>

              <View
                role="button"
                testID={`reminder-open-${item().id}`}
                accessibilityLabel={item().title}
                onPress={() => props.onOpenReminder(item())}
                hoverStyle={{ backgroundColor: palette().surfaceHover }}
                activeStyle={{ opacity: 0.85 }}
                focusVisibleStyle={focusRingStyle({ offset: 1 })}
                style={{ flex: 1, minWidth: 0, gap: SPACE.xxs, borderRadius: RADIUS.tag }}
              >
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: "600",
                    color: item().completed ? palette().inkSubtle : palette().ink,
                    numberOfLines: 2,
                    textOverflow: "ellipsis",
                  }}
                >
                  {item().title}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.dense,
                      color: palette().inkSubtle,
                      fontVariant: [...TYPOGRAPHY.tabularNums],
                    }}
                  >
                    {formatDueLabel(item().dueAt)}
                  </Text>
                  <If when={item().source === "bot"}>
                    <MetaTag>Bot</MetaTag>
                  </If>
                </View>
              </View>
            </View>
          )}
        </Each>
      </View>
    </View>
      </If>
    </View>
  );
}
