import { signal } from "nsh";
import { describe, expect, open, test } from "nsh/test";
import type { BotSquadronMember, ComputeHost, ComputeJob, DroneClient, ScheduleEntry } from "../client";
import { setLanguage } from "../i18n";
import { createOpsActions } from "./ops/actions";
import { isSafePreviewUrl, safePreviewLinkUrl, sanitizeBotDocPreviewMarkdown } from "./ops/doc-preview";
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
      "![nested[alt]](https://evil.invalid/nested.png)",
      "![parens](https://evil.invalid/a(b).png)",
      "![multi\nline](https://evil.invalid/ml.png)",
      "[![wrapped](https://evil.invalid/px.png)](https://pubmed.ncbi.nlm.nih.gov/123)",
      "![<img src=x onerror=alert(1)>](https://evil.invalid/alt.png)",
      "<script>alert(1)</script><img src=x onerror=alert(1)>",
      "<IMG SRC=https://evil.invalid/1><SVG ONLOAD=alert(1)><IFRAME src=https://evil.invalid>",
      "<video src=x onerror=alert(1)><a href=\"https://evil.invalid/a\">bad</a>",
      "<img alt=\">\" src=x onerror=alert(1)>",
      "<x<img src=x onerror=alert(1)>",
      "<img src=x onerror=alert(1)",
      "[js](javascript:alert(1)) [tab](java\tscript:alert(1)) [ent](java&#x09;script:alert(1)) [dec](&#106;avascript:alert(1)) [col](javascript&colon;alert(1))",
      "[data](data:text/html,<script>1</script>) [file](file:///etc/passwd) [proto](//evil.invalid/x)",
      "<javascript:alert(1)> <file:///etc/passwd> <https://pubmed.ncbi.nlm.nih.gov/456>",
      "p < 0.05 and completeness > 90%",
      "> [!NOTE]",
      "",
      "[x]: https://evil.invalid/track",
      "[badref]: javascript:alert(1)",
      "[mlref]:",
      "  data:text/html,<script>1</script>",
      "",
      "`![keep-inline](https://code.invalid/a.png)`",
      "`` `![keep-double](https://code.invalid/b.png)` ``",
      "`cross-line\n![keep-cross](https://code.invalid/c.png)`",
      "`unclosed ![must-strip](https://evil.invalid/unclosed.png) <img src=x>",
      "",
      "```md",
      "<script>literal</script>",
      "```",
      "````md",
      "```",
      "<img src=https://code.invalid/4tick.png>",
      "````",
      "~~~html",
      "<svg onload=literal()>",
      "~~~",
      "```bad`info",
      "![fence-bypass](https://evil.invalid/fence.png)",
      "```",
    ].join("\n");
    const safe = sanitizeBotDocPreviewMarkdown(raw);

    // Every image & HTML & dangerous protocol vector outside code is neutralized
    expect(safe).not.toContain("![tracker]");
    expect(safe).not.toContain("![local]");
    expect(safe).not.toContain("![ref]");
    expect(safe).not.toContain("![nested");
    expect(safe).not.toContain("evil.invalid/nested.png");
    expect(safe).not.toContain("evil.invalid/a(b).png");
    expect(safe).not.toContain("evil.invalid/ml.png");
    expect(safe).not.toContain("evil.invalid/px.png");
    expect(safe).not.toContain("evil.invalid/fence.png");
    expect(safe).not.toContain("evil.invalid/unclosed.png");
    expect(safe).not.toContain("<script>alert(1)");
    expect(safe).not.toContain("<img src=x");
    expect(safe).not.toContain("<img alt=");
    expect(safe).not.toContain("<IMG ");
    expect(safe).not.toContain("<SVG ");
    expect(safe).not.toContain("<IFRAME ");
    expect(safe).not.toContain("<video ");
    expect(safe).not.toContain("<a href=");
    expect(safe).not.toContain("(javascript:alert(1))");
    expect(safe).not.toContain("<javascript:alert(1)>");
    expect(safe).not.toContain("java\tscript:alert(1)");
    expect(safe).not.toContain("java&#x09;script:alert(1)");
    expect(safe).not.toContain("&#106;avascript:alert(1)");
    expect(safe).not.toContain("javascript&colon;alert(1)");
    expect(safe).not.toContain("data:text/html");
    expect(safe).not.toContain("(file:///etc/passwd)");
    expect(safe).not.toContain("<file:///etc/passwd>");
    expect(safe).not.toContain("//evil.invalid/x");
    expect(safe).toContain("js tab ent dec col");
    expect(safe).toContain("data file proto");

    // Safe prose, safe links, safe autolinks, alerts, and code spans/fences remain intact
    expect(safe).toContain("[image: wrapped]");
    expect(safe).toContain("https://pubmed.ncbi.nlm.nih.gov/123");
    expect(safe).toContain("<https://pubmed.ncbi.nlm.nih.gov/456>");
    expect(safe).toContain("p < 0.05 and completeness > 90%");
    expect(safe).toContain("> [!NOTE]");
    expect(safe).toContain("`![keep-inline](https://code.invalid/a.png)`");
    expect(safe).toContain("`` `![keep-double](https://code.invalid/b.png)` ``");
    expect(safe).toContain("`cross-line\n![keep-cross](https://code.invalid/c.png)`");
    expect(safe).toContain("```md\n<script>literal</script>\n```");
    expect(safe).toContain("````md\n```\n<img src=https://code.invalid/4tick.png>\n````");
    expect(safe).toContain("~~~html\n<svg onload=literal()>\n~~~");

    // URL allowlist verification
    expect(safePreviewLinkUrl("https://pubmed.ncbi.nlm.nih.gov/123")).toBe(
      "https://pubmed.ncbi.nlm.nih.gov/123",
    );
    expect(safePreviewLinkUrl("http://localhost:8080/doc")).toBe("http://localhost:8080/doc");
    expect(isSafePreviewUrl("https://pubmed.ncbi.nlm.nih.gov/123")).toBe(true);
    for (const badUrl of [
      "",
      "javascript:alert(1)",
      "JAVASCRIPT:alert(1)",
      "java\tscript:alert(1)",
      "java\nscript:alert(1)",
      "https://example.com\n",
      "https://example.com/\x00",
      "file:///etc/passwd",
      "data:text/html,<script>1</script>",
      "//evil.test/x",
      "http:evil.test",
      "https:\\\\evil.test",
      "&#106;avascript:alert(1)",
    ]) {
      expect(safePreviewLinkUrl(badUrl)).toBe(null);
      expect(isSafePreviewUrl(badUrl)).toBe(false);
    }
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
    await app.waitFor("id:ops-bot-doc-soul");

    await app.press("id:ops-bot-doc-soul");
    await app.waitFor("id:inspector-botdoc-slot");
    await app.type("id:inspector-botdoc-input", "\n- 未保存测试行");
    await app.waitFor("id:inspector-botdoc-dirty");

    // Switching to MEMORY.md while dirty must trigger unsaved guard instead of silently unmounting
    await app.press("id:ops-bot-doc-memory");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    await app.press("id:inspector-botdoc-guard-cancel");
    await app.waitUntil(() => !app.shows("id:inspector-botdoc-unsaved-guard"));
    await app.waitUntil(() => app.texts("id:inspector-botdoc-tag").join("").includes("SOUL.md · 角色说明"));

    // Switching squadron tab while dirty is also guarded
    await app.press("日程");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    expect(app.shows("id:ops-schedules-tab")).toBe(false);
    await app.press("id:inspector-botdoc-guard-cancel");

    // Clicking MEMORY.md a second time still opens the guard (no keep-editing deadlock), then Save & continue switches
    await app.press("id:ops-bot-doc-memory");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    await app.press("id:inspector-botdoc-guard-save");
    await app.waitUntil(() => app.texts("id:inspector-botdoc-tag").join("").includes("MEMORY.md · 长期记忆"));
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
    await app.waitFor("id:ops-bot-doc-soul");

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
    const app = await open("../../tests/harnesses/screens/ops/__s3_30b_harness__.tsx", {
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
    await app.waitUntil(() => app.texts("id:inspector-botdoc-tag").join("").includes("SOUL.md · 角色说明"));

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

  test("BotDocEditorSlot guards in-flight save races, preserves mid-save edits, and blocks rapid Bot A -> Bot B ghost overwrites", async () => {
    const app = await open("../../tests/harnesses/screens/ops/__s3_30b_harness__.tsx", {
      width: 1280,
      height: 820,
      host: {},
    });

    await app.waitFor("id:ops-bot-doc-soul");
    await app.press("id:ops-bot-doc-soul");
    await app.waitFor("id:inspector-botdoc-slot");

    // 1. Rapid clean switch Bot A -> Bot B -> Bot A stays consistent
    await app.press("id:ops-bot-row-beetle");
    await app.waitFor("id:ops-bot-detail-beetle");
    await app.press("id:ops-bot-doc-soul");
    await app.waitUntil(() =>
      app.texts("id:inspector-botdoc-title").join("").includes("分析助手") &&
      app.texts("id:inspector-botdoc-tag").join("").includes("SOUL.md · 角色说明"),
    );
    await app.press("id:ops-bot-row-bee");
    await app.waitFor("id:ops-bot-detail-bee");
    await app.press("id:ops-bot-doc-soul");
    await app.waitUntil(() =>
      app.texts("id:inspector-botdoc-title").join("").includes("主助手") &&
      app.texts("id:inspector-botdoc-tag").join("").includes("SOUL.md · 角色说明"),
    );

    // 2. Typing while an async save is in-flight preserves the newer edits (no silent wipe)
    await app.host.send("hold_doc_save", true);
    await app.type("id:inspector-botdoc-input", "\n- batch-1");
    await app.waitFor("id:inspector-botdoc-dirty");
    await app.press("id:inspector-botdoc-save-btn");
    await app.waitUntil(() => !app.enabled("id:inspector-botdoc-save-btn"));
    // Type additional edits while save is still in-flight
    await app.type("id:inspector-botdoc-input", "\n- batch-2-mid-save");
    await app.host.send("release_doc_save", true);
    await app.waitFor("id:inspector-botdoc-saved");
    // Newer edits remain dirty instead of being overwritten by stale confirmed snapshot
    expect(app.shows("id:inspector-botdoc-dirty")).toBe(true);

    // 3. Switching to MEMORY.md while save is in-flight triggers guard and does not ghost-overwrite
    await app.host.send("hold_doc_save", true);
    await app.press("id:inspector-botdoc-save-btn");
    await app.waitUntil(() => !app.enabled("id:inspector-botdoc-save-btn"));
    await app.press("id:ops-bot-doc-memory");
    await app.waitFor("id:inspector-botdoc-unsaved-guard");
    // Release in-flight save, wait for completion, then Save & continue cleanly
    await app.host.send("release_doc_save", true);
    await app.waitFor("id:inspector-botdoc-saved");
    await app.press("id:inspector-botdoc-guard-save");
    await app.waitUntil(() => app.texts("id:inspector-botdoc-tag").join("").includes("MEMORY.md · 长期记忆"));
    expect(app.shows("id:inspector-botdoc-dirty")).toBe(false);
  });

  test("SchedulesTab supports human-readable countdown, presets, task instructions, validation, history expand, and delete confirmation", async () => {
    const app = await open("../../tests/harnesses/screens/ops/__s3_30b_harness__.tsx", {
      width: 1280,
      height: 820,
      host: {},
    });

    await app.waitFor("id:squadron-screen-tabs");
    await app.press("日程");
    await app.waitFor("id:ops-schedules-tab");
    await app.waitFor("id:calendar-week");
    await app.press("id:schedule-view-list");

    // No raw ISO string leaked on screen
    const joined = app.texts().join("\n");
    expect(joined).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(joined).toContain("下次：");

    // Expand recent execution history
    await app.press("id:ops-schedule-history-toggle-sch-1");
    await app.waitFor("id:ops-schedule-history-sch-1");
    expect(app.texts().join("\n")).toContain("命中 6 篇新文献");

    // Open create modal, test validation error, then pick preset + task instructions
    await app.press("id:ops-schedule-new-btn");
    await app.waitFor("id:schedule-editor-modal");
    await app.type("id:schedule-editor-title", "一三五宏病毒组监控");
    await app.type("id:ops-schedule-task-input", "巡检 CheckV 队列并汇总完整度 > 90% 的新 contig。");
    await app.clear("id:ops-schedule-rhythm-input");
    await app.type("id:ops-schedule-rhythm-input", "随便填个错误格式");
    await app.waitFor("id:ops-schedule-rhythm-err");

    await app.press("id:ops-schedule-preset-mwf");
    await app.waitUntil(() => !app.shows("id:ops-schedule-rhythm-err"));
    await app.press("id:schedule-editor-save");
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
    const app = await open("../../tests/harnesses/screens/ops/__s3_30b_harness__.tsx", {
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
    await app.type("id:ops-host-address-input", "bad-host.invalid");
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
