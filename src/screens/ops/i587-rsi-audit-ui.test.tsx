import { describe, expect, open, test } from "nsh/test";
import { resolveInvokeTimeoutMs } from "../../client/rust-pipe-helpers";
import { canonicalBotId, SCHEDULE_PRESETS, validateRhythmInput } from "./schedule-format";

describe("I587-D Periodic RSI Audit UI, TemplatesBar, Proposal Approval & Schedule Loop", () => {
  test("schedule-format supports Sunday 21:00 preset, canonicalBotId mapping, and rsi.runAuditNow timeout", () => {
    const sunday = SCHEDULE_PRESETS.find((p) => p.key === "sunday");
    expect(sunday).toBeDefined();
    expect(sunday!.labelZh).toBe("每周日");
    expect(sunday!.build("21:00")).toBe("每周日 21:00");
    expect(validateRhythmInput("每周日 21:00")).toBeNull();

    expect(canonicalBotId("mantis")).toBe("review");
    expect(canonicalBotId("dragonfly")).toBe("literature");
    expect(canonicalBotId("beetle")).toBe("analysis");
    expect(canonicalBotId("ant")).toBe("knowledge");
    expect(canonicalBotId("bee")).toBe("main");
    expect(canonicalBotId("review")).toBe("review");

    expect(resolveInvokeTimeoutMs("rsi.runAuditNow")).toBe(210_000);
  });

  test("enables recommended template, creates schedule with canonical botId 'review' and Sunday preset", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i587_rsi_audit_harness__.tsx", {
      width: 1260,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedule-templates-bar");
    expect(app.texts().join("\n")).toContain("每周科研工作台进化巡检");
    expect(app.texts().join("\n")).toContain("只读审阅");

    // 1. One-click enable recommended template -> switches to enabled pill + latest report entry
    await app.press("id:ops-template-enable-weekly-rsi-audit");
    await app.waitFor("id:ops-template-enabled-weekly-rsi-audit");
    await app.waitFor("id:ops-template-latest-report-weekly-rsi-audit");

    // 2. Create a new routine in ScheduleEditorModal using Sunday preset & mantis pill -> submits canonical botId "review"
    //    (harness rejects non-canonical IDs with "NOT_FOUND: Unknown bot" just like real backend)
    await app.press("id:schedule-view-list");
    await app.press("id:ops-schedule-new-btn");
    await app.waitFor("id:schedule-editor-modal");
    await app.press("id:ops-schedule-bot-mantis");
    await app.type("id:schedule-editor-title", "周日实验复核");
    await app.press("id:ops-schedule-preset-sunday");
    await app.clear("id:ops-schedule-rhythm-input");
    await app.type("id:ops-schedule-rhythm-input", "每周日 21:00");
    await app.press("id:schedule-editor-save");
    await app.waitUntil(() => app.texts().join("\n").includes("周日实验复核"));
    expect(app.texts().join("\n")).toContain("每周日 21:00");
    expect(app.shows("id:schedule-editor-error")).toBe(false);
  });

  test("RsiAuditReportModal enforces max 3 unchecked proposals, apply/dismiss, BASELINE_HASH_MISMATCH, blocked fold & MemoryGroomModal", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i587_rsi_audit_harness__.tsx", {
      width: 1260,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedule-templates-bar");
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:rsi-audit-report-modal");
    await app.waitFor("id:rsi-health-snapshot");

    // Max 3 cards shown (4th overflow card must not render)
    expect(app.shows("id:rsi-proposal-card-prop-harness-1")).toBe(true);
    expect(app.shows("id:rsi-proposal-card-prop-skill-2")).toBe(true);
    expect(app.shows("id:rsi-proposal-card-prop-laya-3")).toBe(true);
    expect(app.shows("id:rsi-proposal-card-prop-overflow-4")).toBe(false);

    // Zero silent mutation: batch apply starts at (0)
    expect(app.texts().join("\n")).toContain("应用已勾选 (0)");

    // Blocked candidates fold expands to show intercepted candidate & regressed case ID
    await app.press("id:rsi-blocked-candidates-toggle");
    await app.waitFor("id:rsi-blocked-item-blk-1");
    expect(app.texts().join("\n")).toContain("core-short-neg-04");

    // BASELINE_HASH_MISMATCH conflict guidance + refresh button
    await app.host.send("set_conflict_proposal", { proposalId: "prop-harness-1" });
    await app.press("id:rsi-proposal-apply-prop-harness-1");
    await app.waitFor("id:rsi-proposal-error-prop-harness-1");
    expect(app.texts().join("\n")).toContain("BASELINE_HASH_MISMATCH");
    await app.waitFor("id:rsi-proposal-refresh-prop-harness-1");

    // Clear conflict, refresh, then apply card 1 and dismiss card 2
    await app.host.send("set_conflict_proposal", { proposalId: null });
    await app.press("id:rsi-proposal-refresh-prop-harness-1");
    await app.waitUntil(() => !app.shows("id:rsi-proposal-error-prop-harness-1"));

    await app.press("id:rsi-proposal-apply-prop-harness-1");
    await app.waitFor("id:rsi-proposal-status-prop-harness-1");
    expect(app.texts().join("\n")).toContain("已应用");

    await app.press("id:rsi-proposal-dismiss-prop-skill-2");
    await app.waitFor("id:rsi-proposal-status-prop-skill-2");
    expect(app.texts().join("\n")).toContain("已忽略");

    // Memory grooming read-only strip opens existing MemoryGroomModal
    expect(app.texts().join("\n")).toContain("合并 2 / 替换 1 / 压缩 1");
    await app.press("id:rsi-open-memory-groom-btn");
    await app.waitFor("id:memory-groom-modal");
  });

  test("schedule_run_updated refreshes history, shows Toast with View Report action, and renders empty-week 0 Token report", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i587_rsi_audit_harness__.tsx", {
      width: 1260,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedule-templates-bar");
    await app.press("id:ops-template-enable-weekly-rsi-audit");
    await app.waitFor("id:ops-template-enabled-weekly-rsi-audit");

    // Push real-time schedule_run_updated for an empty-week 0 Token audit
    await app.host.send("emit_schedule_run_updated", {
      auditRunId: "rsi-run-empty",
      outcome: "passed",
      summary: "空周短路完成（0 Token）",
    });

    // Toast appears with "查看周报" action
    await app.waitUntil(() => app.texts().join("\n").includes("本周工作台进化巡检已完成"));
    await app.press("查看周报");
    await app.waitFor("id:rsi-audit-report-modal");
    await app.waitFor("id:rsi-empty-week-banner");
    expect(app.texts().join("\n")).toContain("0 Token");
  });
});
