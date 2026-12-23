import { host, mount, View } from "nsh";
import type { DroneEvent } from "../../../../src/client";
import type {
  CalendarItem,
  CreateCalendarItemInput,
  UpdateCalendarItemPatch,
} from "../../../../src/client/protocol.generated";
import type { DroneClientWithCalendar } from "../../../../src/client/calendar-client";
import { setLanguage } from "../../../../src/i18n";
import { SquadronScheduleScreen } from "../../../../src/screens/ops/SquadronScheduleScreen";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { createMockFixtureDriver } from "../../../mocks";

export function I582F4CalendarHarness() {
  applyDroneTheme();
  setLanguage("zh");

  const baseClient = createMockFixtureDriver();
  const listeners = new Set<(event: DroneEvent) => void>();
  const origSubscribe = baseClient.events.subscribe.bind(baseClient.events);

  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0, 0, 0).getTime();
  const todayDue = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 17, 30, 0, 0).getTime();

  let seq = 100;
  let calendarStore: CalendarItem[] = [
    {
      id: "ev-seed-1",
      kind: "event",
      title: "单细胞图谱组会",
      startAt: todayStart,
      endAt: todayStart + 3_600_000,
      allDay: false,
      source: "user",
      createdAt: todayStart - 1000,
      updatedAt: todayStart - 1000,
    },
    {
      id: "rem-seed-1",
      kind: "reminder",
      title: "提交论文补充材料",
      dueAt: todayDue,
      completed: false,
      priority: "high",
      source: "user",
      createdAt: todayStart - 1000,
      updatedAt: todayStart - 1000,
    },
  ];

  const emitEvent = (event: DroneEvent) => {
    for (const fn of [...listeners]) fn(event);
  };

  let nextListDelayMs = 0;
  let delayedSnapshot: CalendarItem[] | null = null;

  const client: DroneClientWithCalendar = {
    ...baseClient,
    events: {
      subscribe: (listener) => {
        listeners.add(listener);
        const unsubBase = origSubscribe(listener);
        return () => {
          listeners.delete(listener);
          unsubBase();
        };
      },
    },
    ops: {
      ...baseClient.ops,
      listCalendarItems: async () => {
        if (nextListDelayMs > 0) {
          const delay = nextListDelayMs;
          const snap = delayedSnapshot ?? [...calendarStore];
          nextListDelayMs = 0;
          delayedSnapshot = null;
          await new Promise((r) => setTimeout(r, delay));
          return snap;
        }
        return [...calendarStore];
      },
      createCalendarItem: async (input: CreateCalendarItemInput) => {
        seq += 1;
        const ts = Date.now();
        const created: CalendarItem =
          input.kind === "event"
            ? {
                id: `cal-${seq}`,
                kind: "event",
                title: input.title,
                startAt: input.startAt,
                endAt: input.endAt,
                allDay: input.allDay,
                color: input.color,
                notes: input.notes,
                projectDir: input.projectDir,
                source: input.source ?? "user",
                createdAt: ts,
                updatedAt: ts,
              }
            : {
                id: `cal-${seq}`,
                kind: "reminder",
                title: input.title,
                dueAt: input.dueAt,
                completed: Boolean(input.completed),
                priority: input.priority,
                notes: input.notes,
                projectDir: input.projectDir,
                source: input.source ?? "user",
                createdAt: ts,
                updatedAt: ts,
              };
        calendarStore = [...calendarStore, created];
        return created;
      },
      updateCalendarItem: async (id: string, patch: UpdateCalendarItemPatch) => {
        const idx = calendarStore.findIndex((i) => i.id === id);
        if (idx < 0) throw new Error(`Not found: ${id}`);
        const cur = calendarStore[idx]!;
        const updated: CalendarItem =
          cur.kind === "event"
            ? {
                ...cur,
                title: patch.title ?? cur.title,
                startAt: patch.startAt ?? cur.startAt,
                endAt: patch.endAt ?? cur.endAt,
                allDay: patch.allDay ?? cur.allDay,
                notes: patch.notes === null ? undefined : (patch.notes ?? cur.notes),
                updatedAt: Date.now(),
              }
            : {
                ...cur,
                title: patch.title ?? cur.title,
                dueAt: patch.dueAt ?? cur.dueAt,
                completed: patch.completed ?? cur.completed,
                priority: patch.priority === null ? undefined : (patch.priority ?? cur.priority),
                notes: patch.notes === null ? undefined : (patch.notes ?? cur.notes),
                updatedAt: Date.now(),
              };
        calendarStore = calendarStore.map((i) => (i.id === id ? updated : i));
        return updated;
      },
      deleteCalendarItem: async (id: string) => {
        calendarStore = calendarStore.filter((i) => i.id !== id);
        return { deleted: true, id };
      },
    },
  };

  host.on("push_bot_calendar_item", (payload: unknown) => {
    const p = (payload ?? {}) as { id?: string; title?: string; kind?: "event" | "reminder" };
    const ts = Date.now();
    const id = p.id ?? `bot-cal-${++seq}`;
    const item: CalendarItem =
      p.kind === "event"
        ? {
            id,
            kind: "event",
            title: p.title ?? "Bot 文献综述讨论",
            startAt: todayStart + 7_200_000,
            endAt: todayStart + 10_800_000,
            source: "bot",
            createdAt: ts,
            updatedAt: ts,
          }
        : {
            id,
            kind: "reminder",
            title: p.title ?? "Bot 自动提醒：复核 DESeq2 结果",
            dueAt: todayDue,
            completed: false,
            priority: "high",
            source: "bot",
            createdAt: ts,
            updatedAt: ts,
          };
    calendarStore = [...calendarStore, item];
    emitEvent({ type: "schedule_updated", reason: "calendar", itemId: id, updatedAt: ts });
  });

  host.on("push_race_calendar_updates", () => {
    const ts = Date.now();
    // First schedule_updated triggers a slow listCalendarItems returning a stale snapshot.
    const staleItem: CalendarItem = {
      id: "race-stale-item",
      kind: "reminder",
      title: "旧请求晚到数据",
      dueAt: todayDue,
      completed: false,
      priority: "low",
      source: "bot",
      createdAt: ts,
      updatedAt: ts,
    };
    delayedSnapshot = [...calendarStore, staleItem];
    nextListDelayMs = 120;
    emitEvent({ type: "schedule_updated", reason: "calendar", itemId: "race-stale-item", updatedAt: ts });

    // Second schedule_updated immediately resolves with the newer authoritative state (without staleItem).
    const freshItem: CalendarItem = {
      id: "race-fresh-item",
      kind: "reminder",
      title: "最新权威提醒状态",
      dueAt: todayDue,
      completed: false,
      priority: "high",
      source: "bot",
      createdAt: ts + 1,
      updatedAt: ts + 1,
    };
    calendarStore = [...calendarStore, freshItem];
    emitEvent({ type: "schedule_updated", reason: "calendar", itemId: "race-fresh-item", updatedAt: ts + 1 });
  });

  host.on("push_bot_routine", async (payload: unknown) => {
    const p = (payload ?? {}) as { title?: string };
    await baseClient.ops.createSchedule({
      botId: "dragonfly",
      title: p.title ?? "Bot 实时同步巡航",
      rhythm: "每天 11:00",
    });
    emitEvent({ type: "schedule_updated", reason: "routine", updatedAt: Date.now() });
  });

  return (
    <View style={{ flex: 1, width: "100%", height: "100%", backgroundColor: palette().canvas }}>
      <SquadronScheduleScreen client={client} activeTab="schedules" stageWidth={1180} />
    </View>
  );
}

mount(() => <I582F4CalendarHarness />);
