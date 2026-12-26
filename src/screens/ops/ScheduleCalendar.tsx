import { signal, Text, View } from "nsh";
import type { ScheduleEntry } from "../../client";
import type { CalendarEventItem, CalendarItem, ReminderItem } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { ScheduleMonthGrid } from "./ScheduleMonthGrid";
import { ScheduleWeekGrid } from "./ScheduleWeekGrid";

export type CalendarUnit = "week" | "month";

export const dayAt = (day: Date, offset: number): Date =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);

const stamp = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

export function formatHourMinute(ts: number): string {
  const d = new Date(ts);
  if (!Number.isFinite(d.getTime())) return "09:00";
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function parseHourFromHHMM(hhmm: string): number {
  const m = /^(\d{1,2}):\d\d$/.exec(hhmm.trim());
  if (!m) return 9;
  const h = Number(m[1]);
  return Number.isFinite(h) ? h : 9;
}

export function calendarRows(cursor: Date, unit: CalendarUnit): Date[][] {
  const first = unit === "week" ? cursor : new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const monday = dayAt(first, -((first.getDay() + 6) % 7));
  const rows: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    const days = Array.from({ length: 7 }, (_, i) => dayAt(monday, 7 * w + i));
    if (w && (unit === "week" || days[0]!.getMonth() !== cursor.getMonth())) break;
    rows.push(days);
  }
  return rows;
}

export function calendarEventMatchesDay(item: CalendarEventItem, date: Date): boolean {
  const dayStart = dayAt(date, 0).getTime();
  const dayEnd = dayAt(date, 1).getTime();
  return item.startAt < dayEnd && Math.max(item.endAt, item.startAt + 1) > dayStart;
}

export function reminderMatchesDay(item: ReminderItem, date: Date): boolean {
  const dayStart = dayAt(date, 0).getTime();
  const dayEnd = dayAt(date, 1).getTime();
  return item.dueAt >= dayStart && item.dueAt < dayEnd;
}

export function eventTime(entry: ScheduleEntry, date: Date): string {
  if (!entry.enabled) return "";
  const trimmed = entry.rhythm.trim();
  const daily = /^(?:每天|每日|daily)\s+(\d{1,2}:\d\d)$/i.exec(trimmed);
  if (daily) return daily[1]!;
  const weekdays = /^(?:工作日|每个工作日|weekdays)\s+(\d{1,2}:\d\d)$/i.exec(trimmed);
  if (weekdays) {
    const dow = date.getDay();
    return dow === 0 || dow === 6 ? "" : weekdays[1]!;
  }
  const weeklyZh = /^每周\s*(.+?)\s+(\d{1,2}:\d\d)$/.exec(trimmed);
  if (weeklyZh?.[1] && weeklyZh[2]) {
    const compact = weeklyZh[1].replaceAll(/[\s,，、/周星期]+/g, "").replaceAll("天", "日");
    return compact.includes("日一二三四五六"[date.getDay()]!) ? weeklyZh[2] : "";
  }
  const weeklyEn = /^weekly\s+([a-z,\s]+?)\s+(\d{1,2}:\d\d)$/i.exec(trimmed);
  if (weeklyEn?.[1] && weeklyEn[2]) {
    const enDays = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
    const tokens = weeklyEn[1].toLowerCase().split(/[,\s]+/).filter(Boolean);
    return tokens.includes(enDays[date.getDay()]!) ? weeklyEn[2] : "";
  }
  const monthly = /^(?:每月\s*(\d{1,2})\s*[日号]|monthly\s+(\d{1,2}))\s+(\d{1,2}:\d\d)$/i.exec(trimmed);
  if (monthly?.[3]) {
    const day = Number(monthly[1] ?? monthly[2]);
    return date.getDate() === day ? monthly[3] : "";
  }
  const hourly = /^(?:每小时|hourly|每隔?\s*\d+\s*小时|every\s+\d+\s*hours?)(?:\s+(\d{1,2}:\d\d))?$/i.exec(trimmed);
  if (hourly) {
    return hourly[1] ?? "09:00";
  }
  const due = new Date(entry.nextRunAt);
  if (Number.isFinite(due.getTime()) && +dayAt(due, 0) === +dayAt(date, 0)) {
    return [due.getHours(), due.getMinutes()].map((t) => String(t).padStart(2, "0")).join(":");
  }
  return "";
}

export interface ScheduleCalendarProps {
  unit: CalendarUnit;
  schedules: readonly ScheduleEntry[];
  calendarItems?: readonly CalendarItem[];
  selected: string;
  availableWidth?: number;
  now?: Date;
  onOpen: (id: string) => void;
  onOpenSchedule?: (entry: ScheduleEntry) => void;
  onOpenCalendarItem?: (item: CalendarItem) => void;
  onSelectSlot?: (dateKey: string, hour: number) => void;
}

export function ScheduleCalendar(props: ScheduleCalendarProps) {
  const initialNow = () => props.now ?? new Date();
  const cursor = signal(initialNow());
  const todayResetTick = signal(0);
  const zh = () => language() === "zh";
  const rows = () => calendarRows(cursor(), props.unit);

  const move = (step: number) => {
    const day = cursor();
    cursor.set(
      props.unit === "week"
        ? dayAt(day, step * 7)
        : new Date(day.getFullYear(), day.getMonth() + step, 1),
    );
    props.onOpen("");
  };

  const titleLabel = () => {
    const c = cursor();
    if (props.unit === "week") {
      const week = rows()[0]!;
      const ym = zh()
        ? `${c.getFullYear()}年${c.getMonth() + 1}月`
        : `${c.getFullYear()} / ${c.getMonth() + 1}`;
      return `${ym} · ${stamp(week[0]!)} – ${stamp(week[6]!)}`;
    }
    return zh()
      ? `${c.getFullYear()}年${c.getMonth() + 1}月`
      : `${c.getFullYear()} / ${c.getMonth() + 1}`;
  };

  const handleOpenSchedule = (entry: ScheduleEntry) => {
    props.onOpen(entry.id);
    props.onOpenSchedule?.(entry);
  };

  const handleOpenCalendarItem = (item: CalendarItem) => {
    props.onOpenCalendarItem?.(item);
  };

  const handleSelectSlot = (dateKey: string, hour: number) => {
    props.onSelectSlot?.(dateKey, hour);
  };

  return (
    <View style={{ gap: SPACE.sm }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
          <V2Button testID="calendar-prev" size="xs" variant="secondary" icon="chevron-left" accessibilityLabel={zh() ? "上一周期" : "Previous period"} onPress={() => move(-1)} />
          <Text
            testID="calendar-title"
            style={{
              fontSize: TYPOGRAPHY.fontSize.md,
              fontWeight: "600",
              color: palette().ink,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {titleLabel()}
          </Text>
          <V2Button testID="calendar-next" size="xs" variant="secondary" icon="chevron-right" accessibilityLabel={zh() ? "下一周期" : "Next period"} onPress={() => move(1)} />
          <V2Button
            testID="calendar-today"
            size="xs"
            variant="ghost"
            onPress={() => {
              cursor.set(initialNow());
              todayResetTick.update((n) => n + 1);
              props.onOpen("");
            }}
          >
            {zh() ? "今天" : "Today"}
          </V2Button>
        </View>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
          {zh() ? "点击日期或时段快速新建" : "Click any day or slot to create"}
        </Text>
      </View>

      <If when={props.unit === "week"}>
        <ScheduleWeekGrid
          days={rows()[0]!}
          schedules={props.schedules}
          calendarItems={props.calendarItems ?? []}
          selectedScheduleId={props.selected}
          availableWidth={props.availableWidth}
          resetKey={todayResetTick()}
          now={initialNow()}
          onOpenSchedule={handleOpenSchedule}
          onOpenCalendarItem={handleOpenCalendarItem}
          onSelectSlot={handleSelectSlot}
        />
      </If>

      <If when={props.unit === "month"}>
        <ScheduleMonthGrid
          rows={rows()}
          cursorMonth={cursor().getMonth()}
          schedules={props.schedules}
          calendarItems={props.calendarItems ?? []}
          selectedScheduleId={props.selected}
          now={initialNow()}
          onOpenSchedule={handleOpenSchedule}
          onOpenCalendarItem={handleOpenCalendarItem}
          onSelectSlot={handleSelectSlot}
        />
      </If>
    </View>
  );
}
