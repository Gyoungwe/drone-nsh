import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import type { BotSquadronMember, ComputeHost, ComputeJob, DroneClient, ScheduleEntry } from "../client";
import { setLanguage } from "../i18n";
import { createOpsActions } from "./ops/actions";
import { safePreviewLinkUrl, sanitizeBotDocPreviewMarkdown } from "./ops/doc-preview";
import {
  formatScheduleNextRun,
  formatSchedulePastTime,
  SCHEDULE_PRESETS,
  validateRhythmInput,
} from "./ops/schedule-format";

describe("S3-30b Squadron, Schedules & Compute Paper Light redesign", () => {
  test("schedule-format produces human-readable local countdowns and validates rhythm presets", () => {
    setLanguage("zh");
    const now = new Date(2026, 11, 13, 18, 30, 0);
    const tomorrowMorning = new Date(2026, 11, 14, 8, 30, 0).toISOString();
    const formattedNext = formatScheduleNextRun(tomorrowMorning, now);
    expect(formattedNext).toContain("明天 08:30");
    expect(formattedNext).toContain("14 小时后");
    expect(formattedNext).not.toContain("T");
    expect(formattedNext).not.toContain("Z");

    const twoHoursAgo = new Date(2026, 11, 13, 16, 30, 0).toISOString();
    expect(formatSchedulePastTime(twoHoursAgo, now)).toBe("今天 16:30");

    // Past nextRunAt shows overdue/pending-refresh instead of "due now", and empty/invalid are safe
    expect(formatScheduleNextRun(twoHoursAgo, now)).toContain("待刷新");
    expect(formatScheduleNextRun("", now)).toBe("待排期");
    expect(formatScheduleNextRun("not-a-date", now)).toBe("not-a-date");

    // Every preset + host-supported format validates cleanly
    for (const preset of SCHEDULE_PRESETS) {
      expect(validateRhythmInput(preset.build("08:30"))).toBe(null);
    }
    expect(validateRhythmInput("每天 08:30")).toBe(null);
    expect(validateRhythmInput("工作日 09:00")).toBe(null);
    expect(validateRhythmInput("每周一三五 09:00")).toBe(null);
    expect(validateRhythmInput("每周一、三、五 09:00")).toBe(null);
    expect(validateRhythmInput("每小时")).toBe(null);
    expect(validateRhythmInput("每 4 小时 01:15")).toBe(null);
    expect(validateRhythmInput("每月 1 日 09:00")).toBe(null);
    expect(validateRhythmInput("每月 31 日 09:00")).toBe(null);

    // Expressions rejected by host parseRhythm are also rejected on client
    for (const bad of [
      "invalid-rhythm-text",
      "daily",
      "weekdays",
      "每 0 小时",
      "每 5 小时",
      "每小时 :30",
      "weekly mon/wed 09:00",
      "0 9 * * *",
    ]) {
      expect(validateRhythmInput(bad)).not.toBe(null);
    }
  });

  test("doc-preview neutralizes markdown image auto-fetch, raw HTML, and non-http(s) URLs", () => {
    const raw = [
      "# Role",
      "![tracker](https://evil.invalid/pixel.png)",
      "![local](file:///etc/passwd)",
      "![ref][x]",
      "<script>alert(1)</script><img src=x onerror=alert(1)>",
      "`![keep-inline](https://code.invalid/a.png)`",
      "```md\n<script>literal</script>\n```",
    ].join("\n");
    const safe = sanitizeBotDocPreviewMarkdown(raw);
    expect(safe).not.toContain("![tracker]");
    expect(safe).not.toContain("![local]");
    expect(safe).not.toContain("![ref]");
    expect(safe).not.toContain("<script>alert(1)");
    expect(safe).not.toContain("<img ");
    expect(safe).toContain("`![keep-inline](https://code.invalid/a.png)`");
    expect(safe).toContain("```md\n<script>literal</script>\n```");

    expect(safePreviewLinkUrl("https://pubmed.ncbi.nlm.nih.gov/123")).toBe(
      "https://pubmed.ncbi.nlm.nih.gov/123",
    );
    expect(safePreviewLinkUrl("http://localhost:8080/doc")).toBe("http://localhost:8080/doc");
    expect(safePreviewLinkUrl("javascript:alert(1)")).toBe(null);
    expect(safePreviewLinkUrl("file:///etc/passwd")).toBe(null);
    expect(safePreviewLinkUrl("data:text/html,<script>1</script>")).toBe(null);
  });

  test("ops actions update rows by original ID when schedule title or host address rename changes server ID", async () => {
    const bots = signal<BotSquadronMember[]>([]);
    const schedules = signal<ScheduleEntry[]>([
      {
        id: "bee.oldhash01",
        botId: "bee",
        title: "旧标题",
        rhythm: "每天 08:30",
        enabled: false,
        nextRunAt: "",
      },
    ]);
    const hosts = signal<ComputeHost[]>([
      { id: "hpc-01", label: "BioHPC", address: "hpc-01", scheduler: "slurm", online: true, cpuUsage: 0, memUsage: 0 },
    ]);
    const jobs = signal<ComputeJob[]>([]);
    const mockClient = {
      ops: {
        updateSchedule: async (_id: string, patch: { title?: string; enabled?: boolean }) => ({
          id: patch.title ? "bee.newhash02" : "bee.oldhash01",
          botId: "bee" as const,
          title: patch.title ?? "旧标题",
          rhythm: "每天 08:30",
          enabled: patch.enabled ?? false,
          nextRunAt: patch.enabled ? "2026-12-14T00:30:00.000Z" : "",
        }),
        updateHost: async (_id: string, patch: { label?: string; address?: string; scheduler?: "slurm" | "ssh" }) => ({
          id: patch.address ?? "hpc-01",
          label: patch.label ?? "BioHPC",
          address: patch.address ?? "hpc-01",
          scheduler: patch.scheduler ?? "slurm",
          online: true,
          cpuUsage: 0,
          memUsage: 0,
        }),
      },
    } as unknown as DroneClient;

    const actions = createOpsActions({ client: mockClient }, { bots, schedules, jobs, hosts });
    await actions.handleToggleSchedule("bee.oldhash01", true);
    expect(schedules()[0]?.enabled).toBe(true);
    expect(schedules()[0]?.nextRunAt).toBe("2026-12-14T00:30:00.000Z");

    await actions.handleUpdateSchedule("bee.oldhash01", { title: "新标题" });
    expect(schedules()[0]?.id).toBe("bee.newhash02");
    expect(schedules()[0]?.title).toBe("新标题");

    await actions.handleUpdateHost("hpc-01", { address: "hpc-02", label: "BioHPC v2" });
    expect(hosts()[0]?.id).toBe("hpc-02");
    expect(hosts()[0]?.address).toBe("hpc-02");
    expect(hosts()[0]?.label).toBe("BioHPC v2");
  });

  test("Full DroneApp keeps BotDocEditorSlot mounted across doc switch, guards tab switch, and avoids keep-editing deadlock", async () => {
    const app = await open("../../__app_harness__.tsx", {
      width: 1280,
      height: 820,
      platform: "macos",
    });

    await app.waitFor("编队与日程");
    await app.press("编队与日程");
    await app.waitFor("id:screen-squadron");

    await app.press("id:ops-bot-doc-soul");
    await app.waitFor("id:inspector-botdoc-slot");
    await app.type("id:inspector-botdoc-input", "\n- 未保存测试行");
    await app.waitFor("id:inspector-botdoc-dirty");

    // Switching to MEMORY.md while dirty must trigger unsaved guard instead of silently unmounting
    await app.press("id:ops-bot-doc-memory");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    await app.press("id:inspector-botdoc-guard-cancel");
    expect(app.shows("id:inspector-botdoc-unsaved-guard")).toBe(false);
    expect(app.texts().join("\n")).toContain("SOUL.md · 角色说明");

    // Switching squadron tab while dirty is also guarded
    await app.press("日程");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    expect(app.shows("id:ops-schedules-tab")).toBe(false);
    await app.press("id:inspector-botdoc-guard-cancel");

    // Clicking MEMORY.md a second time still opens the guard (no keep-editing deadlock), then Save & continue switches
    await app.press("id:ops-bot-doc-memory");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    await app.press("id:inspector-botdoc-guard-save");
    await app.waitUntil(() => app.texts().join("\n").includes("MEMORY.md · 长期记忆"));
    expect(app.shows("id:inspector-botdoc-dirty")).toBe(false);
  });

  test("Full DroneApp at 1080x760 narrow viewport collapses bot list to top switcher, allows resizable rail, and navigates on Chat with Assistant", async () => {
    const app = await open("../../__app_harness__.tsx", {
      width: 1080,
      height: 760,
      platform: "macos",
    });

    await app.waitFor("编队与日程");
    await app.press("编队与日程");
    await app.waitFor("id:screen-squadron");

    // Open SOUL.md in coplanar right inspector -> stageWidth drops below 720 -> narrow top switcher activates
    await app.press("id:ops-bot-doc-soul");
    await app.waitFor("id:inspector-botdoc-slot");
    await app.waitFor("id:ops-bot-narrow-switcher");
    expect(app.shows("id:ops-bot-list")).toBe(false);
    // Resizable right rail handle is enabled on squadron route
    expect(app.shows("id:rail-resize")).toBe(true);

    // Switch bot via top compact switcher
    await app.press("id:ops-bot-switcher-trigger");
    await app.waitFor("id:ops-bot-switcher-menu");
    await app.press("id:ops-bot-row-beetle");
    await app.waitFor("id:ops-bot-detail-beetle");
    expect(app.shows("id:ops-bot-switcher-menu")).toBe(false);

    // Clicking "切换至该助手对话" navigates directly to conversation screen
    await app.press("id:ops-bot-chat-btn");
    await app.waitFor("id:screen-conversation");
  });

  test("Right inspector SOUL.md/MEMORY.md editor supports preview toggle, save error preservation, and unsaved close guard", async () => {
    const app = await open("./ops/__s3_30b_harness__.tsx", {
      width: 1280,
      height: 820,
      host: {},
    });

    await app.waitFor("id:ops-bot-doc-soul");
    expect(app.texts().join("\n")).toContain("SOUL.md");
    expect(app.texts().join("\n")).toContain("MEMORY.md");

    // Expand handoff summary in detail view
    await app.press("id:ops-bot-handoff-toggle-ho-bee-1");
    await app.waitFor("id:ops-bot-handoff-detail-ho-bee-1");

    // Open SOUL.md in right inspector
    await app.press("id:ops-bot-doc-soul");
    await app.waitFor("id:inspector-botdoc-slot");
    expect(app.texts().join("\n")).toContain("SOUL.md · 角色说明");

    // Switch to Preview mode and back to Edit mode
    await app.press("id:inspector-botdoc-mode-preview");
    await app.waitFor("id:inspector-botdoc-preview");
    await app.press("id:inspector-botdoc-mode-edit");
    await app.waitFor("id:inspector-botdoc-input");

    // Type edit -> dirty indicator shows
    await app.type("id:inspector-botdoc-input", "\n- 严格复核 p 值与样本量");
    await app.waitFor("id:inspector-botdoc-dirty");

    // Inject save failure -> error banner shown, draft preserved
    await app.host.send("set_fail_doc_save", true);
    await app.press("id:inspector-botdoc-save-btn");
    await app.waitFor("id:inspector-botdoc-error");
    expect(app.shows("id:inspector-botdoc-dirty")).toBe(true);

    // Close while dirty -> unsaved guard intercepts; cancel keeps editor open
    await app.press("id:inspector-botdoc-close");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    await app.press("id:inspector-botdoc-guard-cancel");
    expect(app.shows("id:inspector-botdoc-unsaved-guard")).toBe(false);
    expect(app.shows("id:inspector-botdoc-slot")).toBe(true);

    // Clear error injection and save successfully
    await app.host.send("set_fail_doc_save", false);
    await app.press("id:inspector-botdoc-save-btn");
    await app.waitFor("id:inspector-botdoc-saved");
    expect(app.shows("id:inspector-botdoc-dirty")).toBe(false);
  });

  test("SchedulesTab supports human-readable countdown, presets, task instructions, validation, history expand, and delete confirmation", async () => {
    const app = await open("./ops/__s3_30b_harness__.tsx", {
      width: 1280,
      height: 820,
      host: {},
    });

    await app.waitFor("id:squadron-screen-tabs");
    await app.press("日程");
    await app.waitFor("id:ops-schedules-tab");

    // No raw ISO string leaked on screen
    const joined = app.texts().join("\n");
    expect(joined).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(joined).toContain("下次：");

    // Expand recent execution history
    await app.press("id:ops-schedule-history-toggle-sch-1");
    await app.waitFor("id:ops-schedule-history-sch-1");
    expect(app.texts().join("\n")).toContain("命中 6 篇新文献");

    // Open create form, test validation error, then pick preset + task instructions
    await app.press("id:ops-schedule-new-btn");
    await app.waitFor("id:ops-schedule-create-form");
    await app.type("id:ops-schedule-title-input", "一三五宏病毒组监控");
    await app.type("id:ops-schedule-task-input", "巡检 CheckV 队列并汇总完整度 > 90% 的新 contig。");
    await app.clear("id:ops-schedule-rhythm-input");
    await app.type("id:ops-schedule-rhythm-input", "随便填个错误格式");
    await app.waitFor("id:ops-schedule-rhythm-err");

    await app.press("id:ops-schedule-preset-mwf");
    await app.waitUntil(() => !app.shows("id:ops-schedule-rhythm-err"));
    await app.press("id:ops-schedule-create-submit");
    await app.waitUntil(() => app.texts().join("\n").includes("一三五宏病毒组监控"));
    expect(app.texts().join("\n")).toContain("巡检 CheckV 队列");

    // Two-step delete confirmation: keep first, then confirm
    await app.press("id:ops-schedule-delete-sch-2");
    await app.waitFor("id:ops-schedule-delete-confirm-sch-2");
    await app.press("id:ops-schedule-delete-cancel-sch-2");
    expect(app.shows("id:ops-schedule-row-sch-2")).toBe(true);

    await app.press("id:ops-schedule-delete-sch-2");
    await app.press("id:ops-schedule-delete-confirm-sch-2");
    await app.waitUntil(() => !app.shows("id:ops-schedule-row-sch-2"));
  });

  test("ComputeTab shows friendly host names, always-visible direct task entry, host edit/delete, and addHost error banner", async () => {
    const app = await open("./ops/__s3_30b_harness__.tsx", {
      width: 1280,
      height: 820,
      host: {},
    });

    await app.waitFor("id:squadron-screen-tabs");
    await app.press("算力");
    await app.waitFor("id:ops-compute-tab");

    // Always-visible direct task buttons without clicking Test Connection first
    expect(app.shows("id:ops-host-direct-host-ws-02")).toBe(true);
    expect(app.shows("id:ops-direct-task-topbar-btn")).toBe(true);

    // Job row shows friendly host name "BioHPC · Slurm GPU" instead of raw "host-hpc-01"
    const initialText = app.texts().join("\n");
    expect(initialText).toContain("BioHPC · Slurm GPU");
    expect(initialText).not.toContain("host-hpc-01");

    // Inject addHost failure -> visible error banner instead of silent swallow
    await app.host.send("set_fail_add_host", true);
    await app.press("id:ops-host-add-toggle");
    await app.type("id:ops-host-label-input", "Broken Node");
    await app.type("id:ops-host-address-input", "bad host");
    await app.press("id:ops-host-add-submit");
    await app.waitFor("id:ops-compute-error-banner");
    await app.press("id:ops-host-add-cancel");
    await app.host.send("set_fail_add_host", false);

    // Inline edit host label
    await app.press("id:ops-host-edit-host-ws-02");
    await app.waitFor("id:ops-host-edit-form-host-ws-02");
    await app.clear("id:ops-host-edit-label-host-ws-02");
    await app.type("id:ops-host-edit-label-host-ws-02", "Lab SSH Workstation · RTX 4090");
    await app.press("id:ops-host-edit-save-host-ws-02");
    await app.waitUntil(() => app.texts().join("\n").includes("Lab SSH Workstation · RTX 4090"));

    // Two-step delete host
    await app.press("id:ops-host-delete-host-ws-02");
    await app.waitFor("id:ops-host-delete-confirm-host-ws-02");
    await app.press("id:ops-host-delete-confirm-host-ws-02");
    await app.waitUntil(() => !app.shows("id:ops-host-row-host-ws-02"));
  });
});
