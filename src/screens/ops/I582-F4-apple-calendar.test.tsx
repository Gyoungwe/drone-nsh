import { describe, expect, open, test } from "nsh/test";
import {
  clearHolidayOverrides,
  formatLocalDateKey,
  getCnDayInfo,
  registerHolidayOverrides,
} from "./cn-holidays";

describe("I582-F4 Apple Calendar, Chinese statutory holidays & realtime sync", () => {
  test("cn-holidays accurately resolves 2026 statutory holidays, adjusted workdays, solar terms & holiday-cn overrides", () => {
    clearHolidayOverrides();

    // 2026 statutory rest days ("休")
    expect(getCnDayInfo("2026-01-01")).toMatchObject({ badge: "rest", holidayName: "元旦" });
    expect(getCnDayInfo("2026-02-17")).toMatchObject({ badge: "rest", holidayName: "春节", lunarLabel: "正月" });
    expect(getCnDayInfo("2026-04-05")).toMatchObject({ badge: "rest", holidayName: "清明", solarTerm: "清明" });
    expect(getCnDayInfo("2026-05-01")).toMatchObject({ badge: "rest", holidayName: "劳动节" });
    expect(getCnDayInfo("2026-06-19")).toMatchObject({ badge: "rest", holidayName: "端午" });
    expect(getCnDayInfo("2026-09-25")).toMatchObject({ badge: "rest", holidayName: "中秋" });
    expect(getCnDayInfo("2026-10-01")).toMatchObject({ badge: "rest", holidayName: "国庆节" });

    // 2026 adjusted workdays ("班")
    expect(getCnDayInfo("2026-01-04")).toMatchObject({ badge: "work", holidayName: "元旦" });
    expect(getCnDayInfo("2026-02-14")).toMatchObject({ badge: "work", holidayName: "春节" });
    expect(getCnDayInfo("2026-05-09")).toMatchObject({ badge: "work", holidayName: "劳动节" });
    expect(getCnDayInfo("2026-10-10")).toMatchObject({ badge: "work", holidayName: "国庆节" });

    // Ordinary weekday has no rest/work badge and keeps lunar day
    const normal = getCnDayInfo("2026-03-11");
    expect(normal.badge).toBe(null);
    expect(normal.holidayName).toBe(null);
    expect(normal.lunarLabel.length).toBeGreaterThan(0);

    // holiday-cn compatible JSON override hook
    registerHolidayOverrides({
      year: 2027,
      days: [
        { date: "2027-03-15", name: "实验室开放日", isOffDay: true },
        { date: "2027-03-20", name: "春季补班", isOffDay: false },
      ],
    });
    expect(getCnDayInfo("2027-03-15")).toMatchObject({ badge: "rest", holidayName: "实验室开放日" });
    expect(getCnDayInfo("2027-03-20")).toMatchObject({ badge: "work", holidayName: "春季补班" });

    clearHolidayOverrides();
    expect(getCnDayInfo("2027-03-15").badge).toBe(null);
  });

  test("defaults to week view, creates timed event from clicking a time slot, and supports month cell click", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i582_f4_calendar_harness__.tsx", {
      width: 1220,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedules-tab");
    // Default view MUST be week
    await app.waitFor("id:calendar-week");
    expect(app.shows("id:calendar-month")).toBe(false);

    // Seeded event & reminder appear immediately
    const initial = app.texts().join("\n");
    expect(initial).toContain("单细胞图谱组会");
    expect(initial).toContain("提交论文补充材料");

    // Click an hourly slot in week view -> opens unified editor modal prefilled with that date & hour
    const todayKey = formatLocalDateKey(new Date());
    await app.press(`id:week-slot-${todayKey}-14`);
    await app.waitFor("id:schedule-editor-modal");
    await app.type("id:schedule-editor-title", "生信流程代码评审");
    await app.press("id:schedule-editor-save");
    await app.waitUntil(() => app.texts().join("\n").includes("生信流程代码评审"));

    // Switch to month view & click a day cell -> opens editor modal
    await app.press("id:schedule-view-month");
    await app.waitFor("id:calendar-month");
    await app.press(`id:month-day-cell-${todayKey}`);
    await app.waitFor("id:schedule-editor-modal");
    await app.press("id:schedule-editor-mode-reminder");
    await app.type("id:schedule-editor-title", "核对测序批次清单");
    await app.press("id:schedule-editor-save");
    await app.waitUntil(() => app.texts().join("\n").includes("核对测序批次清单"));
  });

  test("reminders pane supports quick-add, completion toggle, filter switch, collapse, and realtime schedule_updated sync", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i582_f4_calendar_harness__.tsx", {
      width: 1220,
      height: 860,
      host: {},
    });

    await app.waitFor("id:reminders-pane");
    // Quick-add reminder via Enter / add button
    await app.type("id:reminders-quick-add-input", "整理 Figure 3 图注");
    await app.press("id:reminders-quick-add-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("整理 Figure 3 图注"));

    // Toggle completion on seeded reminder -> moves out of Today into Completed
    await app.press("id:reminder-check-rem-seed-1");
    await app.press("id:reminders-filter-completed");
    await app.waitUntil(() => app.texts().join("\n").includes("提交论文补充材料"));

    // Collapse & expand reminders pane
    await app.press("id:reminders-pane-toggle");
    await app.waitFor("id:reminders-pane-collapsed");
    await app.press("id:reminders-pane-toggle");
    await app.waitFor("id:reminders-pane");

    // Realtime sync: Bot writes a calendar reminder via schedule_updated(reason: "calendar")
    await app.press("id:reminders-filter-today");
    await app.host.send("push_bot_calendar_item", {
      id: "bot-rem-99",
      kind: "reminder",
      title: "Bot 实时提醒：检查 Slurm 队列",
    });
    await app.waitUntil(() => app.texts().join("\n").includes("Bot 实时提醒：检查 Slurm 队列"));

    // Realtime sync: Bot creates a routine via schedule_updated(reason: "routine")
    await app.host.send("push_bot_routine", { title: "Bot 实时同步文献巡航" });
    await app.press("id:schedule-view-list");
    await app.waitUntil(() => app.texts().join("\n").includes("Bot 实时同步文献巡航"));
  });
});
