import { signal, Text, View } from "nsh";
import { Button } from "nsh/base";
import type { ScheduleEntry } from "../../client";
import { language } from "../../i18n";
import { V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";

export type CalendarUnit = "month" | "week";
const dayAt = (day: Date, offset: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + offset);
const stamp = (d: Date) => d.getMonth() + 1 + "/" + d.getDate();

export function calendarRows(cursor: Date, unit: CalendarUnit) {
  const first = unit === "week" ? cursor : new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const monday = dayAt(first, -(first.getDay() + 6) % 7);
  const rows: Date[][] = [];
  for (let w = 0; w < 6; w++) {
    const days = Array.from({ length: 7 }, (_, i) => dayAt(monday, 7 * w + i));
    if (w && (unit === "week" || days[0]!.getMonth() !== cursor.getMonth())) break;
    rows.push(days);
  }
  return rows;
}

export function eventTime(entry: ScheduleEntry, date: Date) {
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
    return hourly[1] ?? "00:00";
  }
  const due = new Date(entry.nextRunAt);
  if (Number.isFinite(due.getTime()) && +dayAt(due, 0) === +date) {
    return [due.getHours(), due.getMinutes()].map((t) => String(t).padStart(2, "0")).join(":");
  }
  return "";
}

export function ScheduleCalendar(props: {
  unit: CalendarUnit;
  schedules: readonly ScheduleEntry[];
  selected: string;
  onOpen: (id: string) => void;
}) {
  const cursor = signal(new Date());
  const zh = () => language() === "zh";
  const rows = () => calendarRows(cursor(), props.unit);
  const move = (step: number) => {
    const day = cursor();
    cursor.set(
      props.unit === "week" ? dayAt(day, step * 7) : new Date(day.getFullYear(), day.getMonth() + step, 1),
    );
    props.onOpen("");
  };
  return (
    <View style={{ gap: 8 }} testID={"calendar-" + props.unit}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <V2Button size="sm" variant="secondary" onPress={() => move(-1)}>
          ‹
        </V2Button>
        <Text style={{ fontSize: 15, fontWeight: "600", color: palette().ink }}>
          {props.unit === "week"
            ? stamp(rows()[0]![0]!) + " – " + stamp(rows()[0]![6]!)
            : cursor().getFullYear() + " / " + (cursor().getMonth() + 1)}
        </Text>
        <V2Button size="sm" variant="secondary" onPress={() => move(1)}>
          ›
        </V2Button>
        <V2Button
          size="sm"
          variant="ghost"
          onPress={() => {
            cursor.set(new Date());
            props.onOpen("");
          }}
        >
          {zh() ? "今天" : "Today"}
        </V2Button>
      </View>
      <View style={{ flexDirection: "row", gap: 5 }}>
        <Each
          of={
            zh()
              ? ["一", "二", "三", "四", "五", "六", "日"]
              : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
          }
          key={(d) => d}
        >
          {(d) => (
            <Text style={{ flex: 1, fontSize: 12, color: palette().inkMuted, textAlign: "center" }}>{d()}</Text>
          )}
        </Each>
      </View>
      <Each of={rows()} key={(week) => String(+week[0]!)}>
        {(week) => (
          <View style={{ flexDirection: "row", gap: 5 }}>
            <Each of={week()} key={(d) => String(+d)}>
              {(day) => (
                <View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    gap: 5,
                    padding: 7,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: +day() === +dayAt(new Date(), 0) ? palette().ink : palette().border,
                    backgroundColor: palette().surface,
                    minHeight: props.unit === "month" ? 74 : 230,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 12,
                      color: day().getMonth() === cursor().getMonth() ? palette().ink : palette().inkSubtle,
                    }}
                  >
                    {day().getDate()}
                  </Text>
                  <Each
                    of={props.schedules
                      .filter((s) => eventTime(s, day()))
                      .sort((a, b) => eventTime(a, day()).localeCompare(eventTime(b, day())))}
                    key={(s) => s.id}
                  >
                    {(entry) => (
                      <Button
                        testID={"calendar-event-" + entry().id + "-" + day().getDate()}
                        onPress={() => props.onOpen(entry().id)}
                        accessibilityLabel={entry().title}
                        style={{
                          padding: 5,
                          borderRadius: RADIUS.tag,
                          backgroundColor:
                            props.selected === entry().id ? palette().surfaceHover : palette().surfaceSubtle,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink }}>
                          {eventTime(entry(), day())}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            color: palette().inkMuted,
                            numberOfLines: props.unit === "month" ? 1 : 4,
                            textOverflow: "ellipsis",
                          }}
                        >
                          {entry().title}
                        </Text>
                      </Button>
                    )}
                  </Each>
                </View>
              )}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}
