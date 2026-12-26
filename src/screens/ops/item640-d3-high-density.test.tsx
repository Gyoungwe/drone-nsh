import { describe, expect, open, test } from "nsh/test";
import { CARBON_DENSITY } from "../../theme";
import { buildLiteratureTableColumns } from "../literature/LiteratureTable";
import { computeCompactHeatmapDimensions } from "../settings/UsageBentoRow1";
import {
  buildComputeJobColumns,
  COMPUTE_JOBS_COMPACT_MAX_WIDTH,
} from "./ComputeJobsSection";
import { calendarRows } from "./ScheduleCalendar";
import {
  isScheduleRemindersSideBySide,
  SCHEDULE_REMINDERS_SIDE_BY_SIDE_MIN_WIDTH,
} from "./SchedulesTab";
import {
  resolveWeekVisibleDays,
  SCHEDULE_WEEK_NARROW_MAX_WIDTH,
  SCHEDULE_WEEK_NARROW_SPAN,
} from "./ScheduleWeekGrid";

describe("Item #640 Wave D3 · High-Density Scientific UI Polish", () => {
  test("P1-4 Literature table uses Carbon medium density (48/36) and clamps columns", () => {
    expect(CARBON_DENSITY.medium.row).toBe(48);
    expect(CARBON_DENSITY.medium.header).toBe(36);

    const compactCols = buildLiteratureTableColumns({ compact: true, tableWidth: 500 });
    expect(compactCols.map((c) => c.key)).toEqual(["title", "year", "verification"]);

    const wideCols = buildLiteratureTableColumns({ compact: false, tableWidth: 900 });
    expect(wideCols.map((c) => c.key)).toEqual(["title", "authors", "journal", "year", "verification"]);
  });

  test("P1-4 Compute jobs table switches between 5-col wide and 3-col compact at 640px", () => {
    expect(COMPUTE_JOBS_COMPACT_MAX_WIDTH).toBe(640);

    const wideCols = buildComputeJobColumns(false, true);
    expect(wideCols.map((c) => c.key)).toEqual(["title", "host", "state", "elapsed", "actions"]);

    const compactCols = buildComputeJobColumns(true, true);
    expect(compactCols.map((c) => c.key)).toEqual(["title", "state", "actions"]);
  });

  test("P1-5 Schedule reminders pane stacks below calendar until stageWidth >= 1040", () => {
    expect(SCHEDULE_REMINDERS_SIDE_BY_SIDE_MIN_WIDTH).toBe(1040);
    // 1080x760 laptop minus 256px sidebar (~800px stage) and 768x1007 tablet (~680px stage)
    expect(isScheduleRemindersSideBySide(680)).toBe(false);
    expect(isScheduleRemindersSideBySide(800)).toBe(false);
    expect(isScheduleRemindersSideBySide(1039)).toBe(false);
    // Large desktop stage
    expect(isScheduleRemindersSideBySide(1040)).toBe(true);
    expect(isScheduleRemindersSideBySide(1160)).toBe(true);
  });

  test("P1-5 Schedule week grid degrades to 3-day sliding window below 720px", () => {
    expect(SCHEDULE_WEEK_NARROW_MAX_WIDTH).toBe(720);
    expect(SCHEDULE_WEEK_NARROW_SPAN).toBe(3);

    const week = calendarRows(new Date(2026, 3, 15), "week")[0]!; // Wed 2026-04-15 (Mon Apr 13 – Sun Apr 19)
    expect(week.length).toBe(7);

    // Wide stage: all 7 days visible
    const wide = resolveWeekVisibleDays(week, 800, null, "2026-04-15");
    expect(wide.isNarrow).toBe(false);
    expect(wide.visibleDays.length).toBe(7);

    // Narrow stage (< 720px): 3-day window centered around Wednesday (Tue–Thu, startIndex=1)
    const narrowAuto = resolveWeekVisibleDays(week, 680, null, "2026-04-15");
    expect(narrowAuto.isNarrow).toBe(true);
    expect(narrowAuto.visibleDays.length).toBe(3);
    expect(narrowAuto.startIndex).toBe(1);
    expect(narrowAuto.maxStart).toBe(4);

    // Explicit paging clamps safely within [0, maxStart]
    const narrowStart = resolveWeekVisibleDays(week, 680, -2, "2026-04-15");
    expect(narrowStart.startIndex).toBe(0);
    const narrowEnd = resolveWeekVisibleDays(week, 680, 99, "2026-04-15");
    expect(narrowEnd.startIndex).toBe(4);
    expect(narrowEnd.visibleDays.length).toBe(3);
  });

  test("P1-6 Usage compact heatmap keeps square 12x12 cell proportions", () => {
    const dims = computeCompactHeatmapDimensions(12);
    expect(dims.cellSize).toBe(12);
    expect(dims.width).toBe(12 * 12 + 11 * dims.gap);
    expect(dims.height).toBe(7 * 12 + 6 * dims.gap);
  });

  test("P2-2/P3-1 ScheduleWeekGrid <720px resets narrowStart on Today click and week switch", async () => {
    const app = await open("../../../tests/harnesses/screens/shell/__i640_d2_harness__.tsx", {
      width: 680,
      height: 820,
      platform: "macos",
      host: { params: { mode: "schedule-week-narrow", stageWidth: 680 } },
    });

    await app.waitFor("id:week-narrow-window-bar");
    await app.waitFor("id:week-day-header-2026-04-13");
    expect(app.shows("id:week-day-header-2026-04-19")).toBe(false);

    // Slide to Fri–Sun (4 steps of +1 day)
    for (let i = 0; i < 4; i++) {
      await app.press("id:week-window-next");
    }
    await app.waitFor("id:week-day-header-2026-04-19");
    expect(app.shows("id:week-day-header-2026-04-13")).toBe(false);

    // Clicking Today resets narrowStart so Monday (today) is visible again
    await app.press("id:calendar-today");
    await app.waitFor("id:week-day-header-2026-04-13");
    expect(app.shows("id:week-day-header-2026-04-19")).toBe(false);

    // Slide to Fri–Sun again, then switch to next week -> resets to start of next week (Mon Apr 20)
    for (let i = 0; i < 4; i++) {
      await app.press("id:week-window-next");
    }
    await app.waitFor("id:week-day-header-2026-04-19");

    await app.press("id:calendar-next");
    await app.waitFor("id:week-day-header-2026-04-20");
    expect(app.shows("id:week-day-header-2026-04-26")).toBe(false);
  });
});
