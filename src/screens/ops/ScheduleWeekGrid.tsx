import { effect, signal, Text, View } from "nsh";
import type { ScheduleEntry } from "../../client";
import type { CalendarEventItem, CalendarItem, ReminderItem } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { pad2 } from "../../lib/format";
import { V2Button } from "../../primitives";
import { assistantTheme, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatLocalDateKey, getCnDayInfo } from "./cn-holidays";
import {
  calendarEventMatchesDay,
  dayAt,
  eventTime,
  formatHourMinute,
  parseHourFromHHMM,
  reminderMatchesDay,
} from "./ScheduleCalendar";

/** Below this available width (pt), the 7-day week grid degrades to a 3-day sliding window. */
export const SCHEDULE_WEEK_NARROW_MAX_WIDTH = 720;
export const SCHEDULE_WEEK_NARROW_SPAN = 3;

export interface WeekWindowSlice {
  readonly isNarrow: boolean;
  readonly visibleDays: readonly Date[];
  readonly startIndex: number;
  readonly maxStart: number;
}

/** Resolve visible days for ScheduleWeekGrid: 7 days on wide stages, 3-day sliding window below 720px. */
export function resolveWeekVisibleDays(
  days: readonly Date[],
  availableWidth: number | undefined,
  requestedStart: number | null,
  todayKey: string,
): WeekWindowSlice {
  const isNarrow =
    typeof availableWidth === "number" &&
    Number.isFinite(availableWidth) &&
    availableWidth < SCHEDULE_WEEK_NARROW_MAX_WIDTH &&
    days.length > SCHEDULE_WEEK_NARROW_SPAN;
  if (!isNarrow) {
    return { isNarrow: false, visibleDays: days, startIndex: 0, maxStart: 0 };
  }
  const maxStart = Math.max(0, days.length - SCHEDULE_WEEK_NARROW_SPAN);
  let start = requestedStart;
  if (start === null) {
    const todayIdx = days.findIndex((d) => formatLocalDateKey(d) === todayKey);
    start = todayIdx >= 0 ? Math.max(0, Math.min(maxStart, todayIdx - 1)) : 0;
  }
  const startIndex = Math.max(0, Math.min(maxStart, start));
  return {
    isNarrow: true,
    visibleDays: days.slice(startIndex, startIndex + SCHEDULE_WEEK_NARROW_SPAN),
    startIndex,
    maxStart,
  };
}

export interface ScheduleWeekGridProps {
  days: readonly Date[];
  schedules: readonly ScheduleEntry[];
  calendarItems: readonly CalendarItem[];
  selectedScheduleId: string;
  availableWidth?: number;
  resetKey?: number;
  now: Date;
  onOpenSchedule: (entry: ScheduleEntry) => void;
  onOpenCalendarItem: (item: CalendarItem) => void;
  onSelectSlot: (dateKey: string, hour: number) => void;
}

const WEEK_HOURS: readonly number[] = [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const WEEKDAYS_ZH = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"] as const;
const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Apple Calendar-inspired 7-day week timeline grid with statutory holidays & now indicator. */
export function ScheduleWeekGrid(props: ScheduleWeekGridProps) {
  const zh = () => language() === "zh";
  const todayKey = () => formatLocalDateKey(props.now);
  const nowHour = () => props.now.getHours();
  const nowMinute = () => props.now.getMinutes();
  const narrowStart = signal<number | null>(null);
  let lastResetToken = "";
  effect(() => {
    const firstDayKey = props.days[0] ? formatLocalDateKey(props.days[0]) : "";
    const token = `${firstDayKey}#${props.resetKey ?? 0}`;
    if (lastResetToken && token !== lastResetToken) narrowStart.set(null);
    lastResetToken = token;
  });
  const windowSlice = () => resolveWeekVisibleDays(props.days, props.availableWidth, narrowStart(), todayKey());
  const visibleDays = () => windowSlice().visibleDays;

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
    visibleDays().some((d) => allDayEventsFor(d).length > 0 || remindersForDay(d).length > 0);

  const narrowWindowLabel = () => {
    const days = visibleDays();
    if (days.length === 0) return "";
    const first = days[0]!;
    const last = days[days.length - 1]!;
    const names = zh() ? WEEKDAYS_ZH : WEEKDAYS_EN;
    return `${names[first.getDay()]}–${names[last.getDay()]} (${first.getMonth() + 1}/${first.getDate()}–${last.getMonth() + 1}/${last.getDate()})`;
  };

  return (
    <View
      testID="calendar-week"
      style={{ borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surface, overflow: "hidden" }}
    >
      <If when={windowSlice().isNarrow}>
        <View
          testID="week-narrow-window-bar"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.smOptical,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            gap: SPACE.sm,
          }}
        >
          <V2Button
            testID="week-window-prev"
            size="xs"
            variant="ghost"
            icon="chevron-left"
            accessibilityLabel={zh() ? "前一天" : "Previous day"}
            disabled={windowSlice().startIndex <= 0}
            onPress={() => narrowStart.set(Math.max(0, windowSlice().startIndex - 1))}
          />
          <Text
            testID="week-narrow-window-label"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
          >
            {narrowWindowLabel()}
          </Text>
          <V2Button
            testID="week-window-next"
            size="xs"
            variant="ghost"
            icon="chevron-right"
            accessibilityLabel={zh() ? "后一天" : "Next day"}
            disabled={windowSlice().startIndex >= windowSlice().maxStart}
            onPress={() => narrowStart.set(Math.min(windowSlice().maxStart, windowSlice().startIndex + 1))}
          />
        </View>
      </If>

      {/* Day header strip (7 days on wide, 3-day window below 720px) */}
      <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette().border, backgroundColor: palette().surfaceSubtle }}>
        <View style={{ width: 48, paddingVertical: SPACE.sm, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{zh() ? "全天" : "All"}</Text>
        </View>
        <Each of={visibleDays()} key={(d) => formatLocalDateKey(d)}>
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
                activeStyle={{ backgroundColor: palette().surfaceSubtle }}
                focusVisibleStyle={focusRingStyle({ offset: 0 })}
                style={{ flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: palette().border, paddingVertical: SPACE.sm, paddingHorizontal: SPACE.smOptical, alignItems: "center", gap: SPACE.xs }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: isToday() ? palette().accent : isWeekend() ? palette().inkSubtle : palette().inkMuted }}>
                    {zh() ? WEEKDAYS_ZH[day().getDay()] : WEEKDAYS_EN[day().getDay()]}
                  </Text>
                  <If when={info().badge !== null}>
                    <View
                      testID={`week-day-badge-${dateKey()}`}
                      style={{ paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: info().badge === "rest" ? palette().okSurface : palette().warnSurface }}
                    >
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: info().badge === "rest" ? palette().ok : palette().warn }}>
                        {info().badge === "rest" ? "休" : "班"}
                      </Text>
                    </View>
                  </If>
                </View>
                <View style={{ width: 28, height: 28, borderRadius: RADIUS.pill, alignItems: "center", justifyContent: "center", backgroundColor: isToday() ? palette().accent : "transparent" }}>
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
          <View style={{ width: 48, paddingVertical: SPACE.smOptical, alignItems: "center", justifyContent: "center" }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>{zh() ? "事项" : "Day"}</Text>
          </View>
          <Each of={visibleDays()} key={(d) => `allday-${formatLocalDateKey(d)}`}>
            {(day) => (
              <View style={{ flex: 1, minWidth: 0, borderLeftWidth: 1, borderLeftColor: palette().border, padding: SPACE.xs, gap: SPACE.xs }}>
                <Each of={allDayEventsFor(day())} key={(ev) => ev.id}>
                  {(ev) => (
                    <View
                      role="button"
                      testID={`calendar-item-event-${ev().id}`}
                      accessibilityLabel={ev().title}
                      onPress={() => props.onOpenCalendarItem(ev())}
                      hoverStyle={{ backgroundColor: palette().surfaceHover }}
                      activeStyle={{ opacity: 0.85 }}
                      focusVisibleStyle={focusRingStyle({ offset: 0 })}
                      style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: palette().infoSurface, borderLeftWidth: 2, borderLeftColor: palette().info }}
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
                      accessibilityLabel={rem().title}
                      onPress={() => props.onOpenCalendarItem(rem())}
                      hoverStyle={{ backgroundColor: palette().surfaceHover }}
                      activeStyle={{ opacity: 0.85 }}
                      focusVisibleStyle={focusRingStyle({ offset: 0 })}
                      style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: rem().completed ? palette().surfaceSubtle : palette().warnSurface, opacity: rem().completed ? 0.6 : 1 }}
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
            <View style={{ width: 48, paddingTop: SPACE.xs, paddingRight: SPACE.smOptical, alignItems: "flex-end", backgroundColor: palette().surfaceSubtle }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${pad2(hour())}:00`}
              </Text>
            </View>
            <Each of={visibleDays()} key={(d) => `${formatLocalDateKey(d)}-${hour()}`}>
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
                    activeStyle={{ backgroundColor: palette().surfaceHover }}
                    focusVisibleStyle={focusRingStyle({ offset: 0 })}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      borderLeftWidth: 1,
                      borderLeftColor: palette().border,
                      padding: SPACE.xs,
                      gap: SPACE.xs,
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
                          accessibilityLabel={ev().title}
                          onPress={() => props.onOpenCalendarItem(ev())}
                          hoverStyle={{ backgroundColor: palette().surfaceHover }}
                          activeStyle={{ opacity: 0.85 }}
                          focusVisibleStyle={focusRingStyle({ offset: 0 })}
                          style={{ paddingHorizontal: SPACE.smOptical, paddingVertical: SPACE.xxs, borderRadius: RADIUS.tag, backgroundColor: palette().infoSurface, borderLeftWidth: 2, borderLeftColor: palette().info, gap: SPACE.xxs }}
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
                            hoverStyle={{ backgroundColor: palette().surfaceHover }}
                            activeStyle={{ opacity: 0.85 }}
                            focusVisibleStyle={focusRingStyle({ offset: 0 })}
                            style={{
                              paddingHorizontal: SPACE.smOptical,
                              paddingVertical: SPACE.xxs,
                              borderRadius: RADIUS.tag,
                              backgroundColor: props.selectedScheduleId === entry().id ? palette().surfaceHover : palette().surfaceSubtle,
                              borderLeftWidth: 2,
                              borderLeftColor: insect().stroke,
                              gap: SPACE.xxs,
                            }}
                          >
                            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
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
