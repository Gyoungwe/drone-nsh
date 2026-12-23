import { Text, View } from "nsh";
import type { ScheduleEntry } from "../../client";
import type { CalendarEventItem, CalendarItem, ReminderItem } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { formatLocalDateKey, getCnDayInfo } from "./cn-holidays";
import {
  calendarEventMatchesDay,
  dayAt,
  eventTime,
  formatHourMinute,
  parseHourFromHHMM,
  reminderMatchesDay,
} from "./ScheduleCalendar";

export interface ScheduleWeekGridProps {
  days: readonly Date[];
  schedules: readonly ScheduleEntry[];
  calendarItems: readonly CalendarItem[];
  selectedScheduleId: string;
  now: Date;
  onOpenSchedule: (entry: ScheduleEntry) => void;
  onOpenCalendarItem: (item: CalendarItem) => void;
  onSelectSlot: (dateKey: string, hour: number) => void;
}

const WEEK_HOURS: readonly number[] = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const pad2 = (n: number) => String(n).padStart(2, "0");

/** Apple Calendar-inspired 7-day week timeline grid with statutory holidays & now indicator. */
export function ScheduleWeekGrid(props: ScheduleWeekGridProps) {
  const zh = () => language() === "zh";
  const todayKey = () => formatLocalDateKey(props.now);
  const nowHour = () => props.now.getHours();
  const nowMinute = () => props.now.getMinutes();

  const events = () => props.calendarItems.filter((i): i is CalendarEventItem => i.kind === "event");
  const reminders = () => props.calendarItems.filter((i): i is ReminderItem => i.kind === "reminder");
  const allDayEventsFor = (day: Date) => events().filter((ev) => ev.allDay && calendarEventMatchesDay(ev, day));
  const remindersForDay = (day: Date) => reminders().filter((r) => reminderMatchesDay(r, day));

  const timedEventsForHour = (day: Date, hour: number) => {
    const dayStart = dayAt(day, 0).getTime();
    return events().filter((ev) => {
      if (ev.allDay || !Number.isFinite(ev.startAt) || !calendarEventMatchesDay(ev, day)) return false;
      const effectiveHour = ev.startAt < dayStart ? 7 : new Date(ev.startAt).getHours();
      return Math.max(7, Math.min(23, effectiveHour)) === hour;
    });
  };

  const schedulesForHour = (day: Date, hour: number) =>
    props.schedules.filter((s) => {
      const hhmm = eventTime(s, day);
      return Boolean(hhmm) && Math.max(7, Math.min(23, parseHourFromHHMM(hhmm))) === hour;
    });

  const hasAnyAllDay = () =>
    props.days.some((d) => allDayEventsFor(d).length > 0 || remindersForDay(d).length > 0);

  return (
    <View
      testID="calendar-week"
      style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, overflow: "hidden" }}
    >
      {/* 7-day header strip */}
      <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle }}>
        <View style={{ width: 48, paddingVertical: 8, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{zh() ? "全天" : "All"}</Text>
        </View>
        <Each of={props.days} key={(d) => formatLocalDateKey(d)}>
          {(day) => {
            const dateKey = () => formatLocalDateKey(day());
            const isToday = () => dateKey() === todayKey();
            const isWeekend = () => day().getDay() === 0 || day().getDay() === 6;
            const info = () => getCnDayInfo(dateKey());
            return (
              <View
                role="button"
                testID={`week-day-header-${dateKey()}`}
                accessibilityLabel={`${dateKey()} ${info().secondaryLabel}`}
                onPress={() => props.onSelectSlot(dateKey(), 9)}
                hoverStyle={{ backgroundColor: palette().surfaceHover }}
                style={{ flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: palette().border, paddingVertical: 8, paddingHorizontal: 6, alignItems: "center", gap: 3 }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: isToday() ? palette().accent : isWeekend() ? palette().inkSubtle : palette().inkMuted }}>
                    {zh() ? WEEKDAYS_ZH[day().getDay()] : WEEKDAYS_EN[day().getDay()]}
                  </Text>
                  <If when={info().badge !== null}>
                    <View
                      testID={`week-day-badge-${dateKey()}`}
                      style={{ paddingHorizontal: 4, paddingVertical: 1, borderRadius: RADIUS.tag, backgroundColor: info().badge === "rest" ? palette().okSurface : palette().warnSurface }}
                    >
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: info().badge === "rest" ? palette().ok : palette().warn }}>
                        {info().badge === "rest" ? "休" : "班"}
                      </Text>
                    </View>
                  </If>
                </View>
                <View style={{ width: 26, height: 26, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", backgroundColor: isToday() ? palette().accent : "transparent" }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.md, fontWeight: isToday() ? "700" : "600", color: isToday() ? palette().primaryForeground : palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {day().getDate()}
                  </Text>
                </View>
                <If when={Boolean(info().secondaryLabel)}>
                  <Text
                    testID={`week-day-sub-${dateKey()}`}
                    style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: info().holidayName ? palette().ok : info().solarTerm ? palette().accent : palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}
                  >
                    {info().secondaryLabel}
                  </Text>
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      {/* All-day events & due reminders band */}
      <If when={hasAnyAllDay()}>
        <View testID="week-allday-strip" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette().borderStrong, backgroundColor: palette().canvas }}>
          <View style={{ width: 48, paddingVertical: 6, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{zh() ? "事项" : "Day"}</Text>
          </View>
          <Each of={props.days} key={(d) => `allday-${formatLocalDateKey(d)}`}>
            {(day) => (
              <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: palette().border, padding: 4, gap: 3 }}>
                <Each of={allDayEventsFor(day())} key={(ev) => ev.id}>
                  {(ev) => (
                    <View
                      role="button"
                      testID={`calendar-item-event-${ev().id}`}
                      onPress={() => props.onOpenCalendarItem(ev())}
                      style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: RADIUS.tag, backgroundColor: palette().infoSurface, borderLeftWidth: 2, borderLeftColor: palette().info }}
                    >
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>{ev().title}</Text>
                    </View>
                  )}
                </Each>
                <Each of={remindersForDay(day())} key={(r) => r.id}>
                  {(rem) => (
                    <View
                      role="button"
                      testID={`calendar-item-reminder-${rem().id}`}
                      onPress={() => props.onOpenCalendarItem(rem())}
                      style={{ paddingHorizontal: 6, paddingVertical: 3, borderRadius: RADIUS.tag, backgroundColor: rem().completed ? palette().surfaceSubtle : palette().warnSurface, opacity: rem().completed ? 0.6 : 1 }}
                    >
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {`${rem().completed ? "✓" : "○"} ${rem().title}`}
                      </Text>
                    </View>
                  )}
                </Each>
              </View>
            )}
          </Each>
        </View>
      </If>

      {/* Hourly timeline rows (07:00 – 23:00) */}
      <Each of={WEEK_HOURS} key={(h) => String(h)}>
        {(hour) => (
          <View style={{ flexDirection: "row", borderTopWidth: hour() === WEEK_HOURS[0] ? 0 : 1, borderTopColor: palette().border, minHeight: 36 }}>
            <View style={{ width: 48, paddingTop: 4, paddingRight: 6, alignItems: "flex-end", backgroundColor: palette().surfaceSubtle }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${pad2(hour())}:00`}
              </Text>
            </View>
            <Each of={props.days} key={(d) => `${formatLocalDateKey(d)}-${hour()}`}>
              {(day) => {
                const dateKey = () => formatLocalDateKey(day());
                const showNowLine = () => dateKey() === todayKey() && nowHour() === hour();
                return (
                  <View
                    role="button"
                    testID={`week-slot-${dateKey()}-${pad2(hour())}`}
                    accessibilityLabel={`${dateKey()} ${pad2(hour())}:00`}
                    onPress={() => props.onSelectSlot(dateKey(), hour())}
                    hoverStyle={{ backgroundColor: palette().surfaceSubtle }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      borderLeftWidth: 1,
                      borderLeftColor: palette().border,
                      padding: 3,
                      gap: 3,
                      backgroundColor: +dayAt(day(), 0) === +dayAt(props.now, 0) ? palette().paperTint : palette().surface,
                    }}
                  >
                    <If when={showNowLine()}>
                      <View testID="week-now-indicator" style={{ flexDirection: "row", alignItems: "center", marginTop: Math.round((nowMinute() / 60) * 18) }}>
                        <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().destructive }} />
                        <View style={{ flex: 1, height: 2, backgroundColor: palette().destructive }} />
                      </View>
                    </If>

                    <Each of={timedEventsForHour(day(), hour())} key={(ev) => ev.id}>
                      {(ev) => (
                        <View
                          role="button"
                          testID={`calendar-item-event-${ev().id}`}
                          onPress={() => props.onOpenCalendarItem(ev())}
                          style={{ paddingHorizontal: 5, paddingVertical: 3, borderRadius: RADIUS.tag, backgroundColor: palette().infoSurface, borderLeftWidth: 2, borderLeftColor: palette().info, gap: 1 }}
                        >
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().info, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                            {`${formatHourMinute(ev().startAt)}–${formatHourMinute(ev().endAt)}`}
                          </Text>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
                            {ev().title}
                          </Text>
                        </View>
                      )}
                    </Each>

                    <Each of={schedulesForHour(day(), hour())} key={(s) => s.id}>
                      {(entry) => {
                        const insect = () => assistantTheme(entry().botId);
                        return (
                          <View
                            role="button"
                            testID={`calendar-event-${entry().id}-${day().getDate()}`}
                            accessibilityLabel={entry().title}
                            onPress={() => props.onOpenSchedule(entry())}
                            style={{
                              paddingHorizontal: 5,
                              paddingVertical: 3,
                              borderRadius: RADIUS.tag,
                              backgroundColor: props.selectedScheduleId === entry().id ? palette().surfaceHover : palette().surfaceSubtle,
                              borderLeftWidth: 2,
                              borderLeftColor: insect().stroke,
                              gap: 1,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                              <View style={{ width: 6, height: 6, borderRadius: RADIUS.pill, backgroundColor: insect().fill, borderWidth: 1, borderColor: insect().stroke }} />
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                                {eventTime(entry(), day())}
                              </Text>
                            </View>
                            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().ink, numberOfLines: 2, textOverflow: "ellipsis" }}>
                              {entry().title}
                            </Text>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                );
              }}
            </Each>
          </View>
        )}
      </Each>
    </View>
  );
}
