import { Text, View } from "nsh";
import type { ScheduleEntry } from "../../client";
import type { CalendarEventItem, CalendarItem, ReminderItem } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { assistantTheme, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatLocalDateKey, getCnDayInfo } from "./cn-holidays";
import { calendarEventMatchesDay, eventTime, reminderMatchesDay } from "./ScheduleCalendar";

export interface ScheduleMonthGridProps {
  rows: readonly (readonly Date[])[];
  cursorMonth: number;
  schedules: readonly ScheduleEntry[];
  calendarItems: readonly CalendarItem[];
  selectedScheduleId: string;
  now: Date;
  onOpenSchedule: (entry: ScheduleEntry) => void;
  onOpenCalendarItem: (item: CalendarItem) => void;
  onSelectSlot: (dateKey: string, hour: number) => void;
}

const WEEK_LABELS_ZH = ["一", "二", "三", "四", "五", "六", "日"] as const;
const WEEK_LABELS_EN = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

type MonthPill =
  | { readonly key: string; readonly kind: "event"; readonly item: CalendarEventItem; readonly label: string }
  | { readonly key: string; readonly kind: "reminder"; readonly item: ReminderItem; readonly label: string }
  | { readonly key: string; readonly kind: "schedule"; readonly entry: ScheduleEntry; readonly time: string; readonly label: string };

/**
 * Compact Apple-style month grid:
 * - Every day cell is clickable to create a new event/reminder for that date
 * - Shows statutory holiday "休"/"班" badge + solar term / lunar label
 * - Renders up to 3 compact pills per cell with "+N" overflow summary
 */
export function ScheduleMonthGrid(props: ScheduleMonthGridProps) {
  const zh = () => language() === "zh";
  const todayKey = () => formatLocalDateKey(props.now);

  const pillsForDay = (day: Date): MonthPill[] => {
    const out: MonthPill[] = [];
    for (const item of props.calendarItems) {
      if (item.kind === "event" && calendarEventMatchesDay(item, day)) {
        out.push({ key: `ev-${item.id}`, kind: "event", item, label: item.title });
      } else if (item.kind === "reminder" && reminderMatchesDay(item, day)) {
        out.push({
          key: `rem-${item.id}`,
          kind: "reminder",
          item,
          label: `${item.completed ? "✓" : "○"} ${item.title}`,
        });
      }
    }
    for (const entry of props.schedules) {
      const hhmm = eventTime(entry, day);
      if (hhmm) {
        out.push({
          key: `sch-${entry.id}`,
          kind: "schedule",
          entry,
          time: hhmm,
          label: `${hhmm} ${entry.title}`,
        });
      }
    }
    return out;
  };

  return (
    <View
      testID="calendar-month"
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      {/* Weekday header */}
      <View
        style={{
          flexDirection: "row",
          borderBottomWidth: 1,
          borderBottomColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          paddingVertical: 6,
        }}
      >
        <Each of={zh() ? WEEK_LABELS_ZH : WEEK_LABELS_EN} key={(d) => d}>
          {(label) => (
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: "600",
                color: palette().inkMuted,
                textAlign: "center",
              }}
            >
              {label()}
            </Text>
          )}
        </Each>
      </View>

      {/* Month week rows */}
      <Each of={props.rows} key={(week) => formatLocalDateKey(week[0]!)}>
        {(week, rowIdx) => (
          <View
            style={{
              flexDirection: "row",
              borderTopWidth: rowIdx() === 0 ? 0 : 1,
              borderTopColor: palette().border,
            }}
          >
            <Each of={week()} key={(d) => formatLocalDateKey(d)}>
              {(day, colIdx) => {
                const dateKey = () => formatLocalDateKey(day());
                const isToday = () => dateKey() === todayKey();
                const inMonth = () => day().getMonth() === props.cursorMonth;
                const info = () => getCnDayInfo(dateKey());
                const pills = () => pillsForDay(day());
                const visiblePills = () => pills().slice(0, 3);
                const overflowCount = () => Math.max(0, pills().length - 3);
                return (
                  <View
                    role="button"
                    testID={`month-day-cell-${dateKey()}`}
                    accessibilityLabel={`${dateKey()} ${info().secondaryLabel}`}
                    onPress={() => props.onSelectSlot(dateKey(), 9)}
                    hoverStyle={{ backgroundColor: palette().surfaceSubtle }}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      minHeight: 88,
                      borderLeftWidth: colIdx() === 0 ? 0 : 1,
                      borderLeftColor: palette().border,
                      padding: 6,
                      gap: 4,
                      backgroundColor: isToday() ? palette().paperTint : palette().surface,
                      opacity: inMonth() ? 1 : 0.55,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 4,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <View
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: RADIUS.pill,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: isToday() ? palette().accent : "transparent",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              fontWeight: isToday() ? "700" : "600",
                              color: isToday() ? palette().primaryForeground : palette().ink,
                              fontVariant: [...TYPOGRAPHY.tabularNums],
                            }}
                          >
                            {day().getDate()}
                          </Text>
                        </View>
                        <If when={Boolean(info().secondaryLabel)}>
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.dense,
                              color: info().holidayName ? palette().ok : palette().inkSubtle,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {info().secondaryLabel}
                          </Text>
                        </If>
                      </View>
                      <If when={info().badge !== null}>
                        <View
                          testID={`month-day-badge-${dateKey()}`}
                          style={{
                            paddingHorizontal: SPACE.xs,
                            paddingVertical: SPACE.xxs,
                            borderRadius: RADIUS.tag,
                            backgroundColor:
                              info().badge === "rest" ? palette().okSurface : palette().warnSurface,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.dense,
                              fontWeight: "600",
                              color: info().badge === "rest" ? palette().ok : palette().warn,
                            }}
                          >
                            {info().badge === "rest" ? "休" : "班"}
                          </Text>
                        </View>
                      </If>
                    </View>

                    <Each of={visiblePills()} key={(p) => p.key}>
                      {(pill) => (
                        <View
                          role="button"
                          testID={
                            pill().kind === "schedule"
                              ? `calendar-event-${(pill() as Extract<MonthPill, { kind: "schedule" }>).entry.id}-${day().getDate()}`
                              : `month-pill-${pill().key}`
                          }
                          onPress={() => {
                            const p = pill();
                            if (p.kind === "schedule") props.onOpenSchedule(p.entry);
                            else props.onOpenCalendarItem(p.item);
                          }}
                          style={{
                            paddingHorizontal: SPACE.smOptical,
                            paddingVertical: SPACE.xxs,
                            borderRadius: RADIUS.tag,
                            backgroundColor:
                              pill().kind === "event"
                                ? palette().infoSurface
                                : pill().kind === "reminder"
                                  ? palette().warnSurface
                                  : palette().surfaceSubtle,
                            borderLeftWidth: pill().kind === "schedule" ? 2 : 0,
                            borderLeftColor:
                              pill().kind === "schedule"
                                ? assistantTheme(
                                    (pill() as Extract<MonthPill, { kind: "schedule" }>).entry.botId,
                                  ).stroke
                                : "transparent",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.dense,
                              color: palette().ink,
                              numberOfLines: 1,
                              textOverflow: "ellipsis",
                            }}
                          >
                            {pill().label}
                          </Text>
                        </View>
                      )}
                    </Each>

                    <If when={overflowCount() > 0}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle }}>
                        {zh() ? `还有 ${overflowCount()} 项` : `+${overflowCount()} more`}
                      </Text>
                    </If>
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
