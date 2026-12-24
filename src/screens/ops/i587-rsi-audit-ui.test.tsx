import { describe, expect, open, test } from "nsh/test";
import type { RsiProposalCard } from "../../client";
import { resolveInvokeTimeoutMs } from "../../client/rust-pipe-helpers";
import {
  buildRsiApplyPayload,
  formatRsiActionError,
  formatRsiProposalError,
  formatScheduleUiError,
  sanitizeScheduleSummary,
} from "./rsi-audit-helpers";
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
    expect(canonicalBotId("butterfly")).toBe("literature");
    expect(canonicalBotId("beetle")).toBe("analysis");
    expect(canonicalBotId("ant")).toBe("knowledge");
    expect(canonicalBotId("bee")).toBe("main");
    expect(canonicalBotId("review")).toBe("review");

    expect(resolveInvokeTimeoutMs("rsi.runAuditNow")).toBe(210_000);
  });

  test("rsi-audit-helpers enforces 64-hex hashes, strict fail-closed gates/laya schema, and scrubs secrets/BiDi/transport terms", () => {
    const validSha = "a".repeat(64);
    const validShaUpper = "B".repeat(64);
    const passingGate = {
      status: "passed" as const,
      baselinePassed: 48,
      baselineTotal: 48,
      candidatePassed: 49,
      candidateTotal: 49,
      regressions: 0,
      regressedCaseIds: [],
      newFixes: 1,
      fixedCaseIds: ["c1"],
      promptCharDelta: 10,
      maxAliasesInDomain: 5,
      requiresLayaEval: false,
      layaOnline: true,
      evaluatedAt: "2026-12-23T21:00:00Z",
      durationMs: 120,
      reasons: [],
    };
    const harnessNoHash: RsiProposalCard = {
      schema: "rsi-proposal-card/1",
      id: "p-h1",
      kind: "harness_patch",
      title: "Patch",
      benefit: "Benefit",
      status: "pending",
      checkedByDefault: false,
      evidence: [],
      regressionGate: passingGate,
      harnessPatch: { scope: "global", baseHash: "   ", patch: {}, unifiedDiff: "" },
    };
    // C1: blank & non-64-hex baseHash blocked
    const resNoBase = buildRsiApplyPayload("run-1", harnessNoHash, undefined, true);
    expect(resNoBase.ok).toBe(false);
    if (!resNoBase.ok) expect(resNoBase.error.conflict).toBe(true);
    expect(
      buildRsiApplyPayload("run-1", { ...harnessNoHash, harnessPatch: { scope: "global", baseHash: "not-a-64-hex-sha256", patch: {}, unifiedDiff: "" } }, undefined, true).ok,
    ).toBe(false);

    // C1: missing regressionGate or regressions > 0 blocked even with valid 64-hex baseHash
    expect(
      buildRsiApplyPayload("run-1", { ...harnessNoHash, regressionGate: undefined, harnessPatch: { scope: "global", baseHash: validSha, patch: {}, unifiedDiff: "" } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...harnessNoHash, regressionGate: { ...passingGate, regressions: 2 }, harnessPatch: { scope: "global", baseHash: validSha, patch: {}, unifiedDiff: "" } }, undefined, true).ok,
    ).toBe(false);

    // C1: valid 64-hex harness patch passes and normalizes digest to lowercase
    const harnessOk: RsiProposalCard = {
      ...harnessNoHash,
      harnessPatch: { scope: "global", baseHash: validShaUpper, patch: {}, unifiedDiff: "" },
    };
    const resHarnessOk = buildRsiApplyPayload("run-1", harnessOk, "/proj", true);
    expect(resHarnessOk.ok).toBe(true);
    if (resHarnessOk.ok) {
      expect(resHarnessOk.input.expectedSha256).toBe("b".repeat(64));
      expect(resHarnessOk.input.projectCwd).toBe("/proj");
    }

    // C1: skill_draft rejects empty/non-64-hex digest, staticChecksPassed !== true, reviewVerdict === "fail"
    const skillNoHash: RsiProposalCard = {
      schema: "rsi-proposal-card/1",
      id: "p-s1",
      kind: "skill_draft",
      title: "Skill",
      benefit: "Benefit",
      status: "pending",
      checkedByDefault: false,
      evidence: [],
      skillDraft: { slug: "qc", description: "desc", content: "# QC", expectedSha256: "", staticChecksPassed: true },
    };
    expect(buildRsiApplyPayload("run-1", skillNoHash, undefined, true).ok).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...skillNoHash, skillDraft: { ...skillNoHash.skillDraft!, expectedSha256: "abc123" } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...skillNoHash, skillDraft: { ...skillNoHash.skillDraft!, expectedSha256: validSha, staticChecksPassed: false } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...skillNoHash, skillDraft: { ...skillNoHash.skillDraft!, expectedSha256: validSha, reviewVerdict: "fail" } }, undefined, true).ok,
    ).toBe(false);

    // C1: laya_regression rejects malformed items & unknown card.kind
    const badLaya = {
      schema: "rsi-proposal-card/1",
      id: "p-l1",
      kind: "laya_regression",
      title: "Laya",
      benefit: "Benefit",
      status: "pending",
      checkedByDefault: false,
      evidence: [],
      layaRegression: { cases: [null] },
    } as unknown as RsiProposalCard;
    expect(buildRsiApplyPayload("run-1", badLaya, undefined, true).ok).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...badLaya, layaRegression: { cases: [{ id: "../evil", question: "bot-dispatch.v1", input: {}, expected: {} }] } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...badLaya, layaRegression: { cases: [{ id: "CON", question: "bot-dispatch.v1", input: {}, expected: {} }] } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...badLaya, kind: "unknown_kind" as unknown as "laya_regression", layaRegression: { cases: [{ id: "ok-1", question: "bot-dispatch.v1", input: { a: 1 }, expected: { r: "none" } }] } }, undefined, true).ok,
    ).toBe(false);
    expect(
      buildRsiApplyPayload("run-1", { ...badLaya, layaRegression: { cases: [{ id: "ok-1", question: "bot-dispatch.v1", input: { a: 1 }, expected: { r: "none" } }] } }, undefined, true).ok,
    ).toBe(true);

    // C2: internal transport words, zero-width bypass, BiDi/C1 control chars, and credentials
    const rawTransportErr = new Error("Pipe invoke timeout: rsi.applyProposal via Node stdio nsh");
    expect(formatRsiProposalError(rawTransportErr, true).text).not.toMatch(/Pipe invoke|stdio|Node|nsh/i);
    expect(formatRsiActionError(new Error("Pipe disconnected on stdio node:fs"), "失败", "Failed")).not.toMatch(/Pipe disconnected|stdio|node|nsh/i);
    expect(formatScheduleUiError(new Error("Invalid pipe welcome"), "失败", "Failed")).not.toMatch(/pipe welcome/i);
    expect(formatScheduleUiError(new Error("Auth failed Bearer sk-live-1234567890abcdef123456"), "失败", "Failed")).not.toContain("sk-live-");

    expect(sanitizeScheduleSummary("Pipe invoke failed on nsh stdio")).toBeUndefined();
    expect(sanitizeScheduleSummary("Invalid pipe welcome")).toBeUndefined();
    expect(sanitizeScheduleSummary("Invalid pipe event")).toBeUndefined();
    expect(sanitizeScheduleSummary("drone-host-nshm crashed")).toBeUndefined();
    expect(sanitizeScheduleSummary("Error at /app/node_modules/pkg/index.js:12")).toBeUndefined();
    expect(sanitizeScheduleSummary("Pipe\u200b invoke timeout via n\u200bsh std\u200bio")).toBeUndefined();

    const scrubbedBidi = sanitizeScheduleSummary("Summary \u200f\u061c\u009b31mspoofed");
    expect(scrubbedBidi).toBe("Summary 31mspoofed");
    const scrubbedCred = sanitizeScheduleSummary("Failed https://admin:hunter2@api.example.com?api_key=AIzaSyA1234567890abcdef_12345678 Bearer sk-live-1234567890abcdef123456");
    expect(scrubbedCred).toBeDefined();
    expect(scrubbedCred).not.toContain("hunter2");
    expect(scrubbedCred).not.toContain("AIzaSyA");
    expect(scrubbedCred).not.toContain("sk-live-");
    expect(sanitizeScheduleSummary("空周短路完成（0 Token）")).toBe("空周短路完成（0 Token）");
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

  test("blocks apply when expectedSha256/baseHash is missing, enforces re-entrancy lock, zero silent groomApply, and scrubs transport errors", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i587_rsi_audit_harness__.tsx", {
      width: 1260,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedule-templates-bar");

    // 1. runAuditNow failure with raw transport/framework words must be caught and sanitized (no Pipe/stdio/Node/nsh leak)
    await app.host.send("set_audit_mode", {
      failError: "Pipe invoke timeout: rsi.runAuditNow via Node stdio nsh",
    });
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:ops-template-error-banner");
    const errText = app.texts().join("\n");
    expect(errText).not.toMatch(/Pipe invoke|stdio|Node|nsh/i);

    // 2. Open report with missing baseHash & missing expectedSha256 -> client blocks submission (0 applyProposal RPCs)
    await app.host.send("set_audit_mode", { reportId: "rsi-run-nohash", failError: null });
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:rsi-proposal-card-prop-harness-nohash");
    await app.press("id:rsi-proposal-apply-prop-harness-nohash");
    await app.waitFor("id:rsi-proposal-error-prop-harness-nohash");
    await app.press("id:rsi-proposal-apply-prop-skill-nohash");
    await app.waitFor("id:rsi-proposal-error-prop-skill-nohash");

    // Close and open normal rich report with held apply to verify re-entrancy lock & hash forwarding
    await app.press("id:rsi-audit-close-btn");
    await app.host.send("set_audit_mode", { reportId: "rsi-run-20261223", holdApply: true });
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:rsi-proposal-card-prop-harness-1");

    // Start applying card 1 (held in-flight) -> sibling card Apply/Dismiss & Refresh must be locked/disabled
    await app.press("id:rsi-proposal-apply-prop-harness-1");
    await app.waitUntil(() => app.texts().join("\n").includes("应用中…"));
    let siblingBlocked = false;
    try {
      await app.press("id:rsi-proposal-apply-prop-skill-2");
    } catch {
      siblingBlocked = true;
    }
    expect(siblingBlocked).toBe(true);
    let refreshBlocked = false;
    try {
      await app.press("id:rsi-audit-refresh-btn");
    } catch {
      refreshBlocked = true;
    }
    expect(refreshBlocked).toBe(true);
    await app.host.send("release_apply", {});
    await app.waitFor("id:rsi-proposal-status-prop-harness-1");

    // Open MemoryGroomModal and verify groomApply was never called silently
    await app.press("id:rsi-open-memory-groom-btn");
    await app.waitFor("id:memory-groom-modal");

    await app.host.send("get_stats", {});
    await app.waitFor("id:i587-harness-stats");
    const statsText = app.texts().find((t) => t.startsWith("{\"applyCalls\":")) ?? "{}";
    const stats = JSON.parse(statsText) as {
      applyCalls: number;
      maxConcurrentApplies: number;
      groomApplyCalls: number;
      applyInputs: Array<{ proposalId: string; expectedSha256?: string }>;
    };

    expect(stats.applyCalls).toBe(1);
    expect(stats.maxConcurrentApplies).toBe(1);
    expect(stats.groomApplyCalls).toBe(0);
    expect(stats.applyInputs[0]).toEqual({
      proposalId: "prop-harness-1",
      expectedSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    });
  });

  test("C3: closing modal during in-flight apply and reopening another report isolates busy tokens", async () => {
    const app = await open("../../../tests/harnesses/screens/ops/__i587_rsi_audit_harness__.tsx", {
      width: 1260,
      height: 860,
      host: {},
    });

    await app.waitFor("id:ops-schedule-templates-bar");
    await app.host.send("set_audit_mode", { reportId: "rsi-run-20261223", holdApply: true });
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:rsi-proposal-card-prop-harness-1");

    // Start in-flight apply on run-1, then close modal immediately
    await app.press("id:rsi-proposal-apply-prop-harness-1");
    await app.waitUntil(() => app.texts().join("\n").includes("应用中…"));
    await app.press("id:rsi-audit-close-btn");

    // Reopen with a different report (run-2, without holding apply): must NOT be locked by stale run-1 busy state
    await app.host.send("set_audit_mode", { reportId: "rsi-run-second", holdApply: false });
    await app.press("id:ops-template-run-now-weekly-rsi-audit");
    await app.waitFor("id:rsi-proposal-card-prop-harness-1");
    expect(app.texts().join("\n")).not.toContain("应用中…");

    // Release the old in-flight run-1 promise -> must NOT mark run-2's card as applied
    await app.host.send("release_apply", {});
    await new Promise((r) => setTimeout(r, 80));
    expect(app.shows("id:rsi-proposal-status-prop-harness-1")).toBe(false);

    // New modal's apply button works cleanly
    await app.press("id:rsi-proposal-apply-prop-harness-1");
    await app.waitFor("id:rsi-proposal-status-prop-harness-1");
  });
});
