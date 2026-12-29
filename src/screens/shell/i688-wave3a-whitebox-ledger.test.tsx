import { describe, expect, open, test } from "nsh/test";
import { countPendingLedgerReviews, listScopeDriftedFindingIds } from "../../client";
import { setLanguage } from "../../i18n";
import { buildAxisMicroTags, buildFourFactChipItems, deriveReceiptFourFacts } from "./ResearchFactChips";
import { resolveHumanReviewToggleVisual, resolveRecheckReasonLabel } from "./ResearchLedgerHumanReviewBar";

const HARNESS = "../../../tests/harnesses/screens/shell/__i688_wave3_ledger_harness__.tsx";

describe("Item #688 Wave 3A: Whitebox Research Ledger pure helpers", () => {
  test("maps four-fact chips and orthogonal freshness/scope micro-tags with Warm Alabaster tones", () => {
    setLanguage("zh");
    const chips = buildFourFactChipItems({
      execution: "passed",
      artifact: "stale",
      domainCheck: "signal",
      explanation: "draft",
    });
    expect(chips.map((c) => `${c.slotLabel}:${c.valueLabel}:${c.tone}`)).toEqual([
      "执行:已跑通:ok",
      "产物:文件已变:warn",
      "领域核验:统计信号:ok",
      "归因:初步推论:warn",
    ]);

    const tags = buildAxisMicroTags(
      { fileFreshness: "fresh", changedFiles: [], missingFiles: [], scopeStatus: "scope_drift" },
      undefined,
    );
    expect(tags).toEqual([
      { id: "freshness", label: "最新", tone: "ok" },
      { id: "scope", label: "口径漂移", tone: "warn" },
    ]);

    const waivedTags = buildAxisMicroTags(
      { fileFreshness: "stale_file", changedFiles: ["a.csv"], missingFiles: [], scopeStatus: "waived" },
      2,
    );
    expect(waivedTags).toEqual([
      { id: "freshness", label: "文件已变", tone: "warn" },
      { id: "scope", label: "已豁免 v2", tone: "idle" },
    ]);
  });

  test("revokes green checkmarks whenever humanReviewValidity signals file or scope recheck", () => {
    setLanguage("zh");
    expect(resolveHumanReviewToggleVisual(true, "current")).toEqual({
      checked: true,
      stale: false,
      tone: "ok",
      icon: "check-circle",
    });
    expect(resolveHumanReviewToggleVisual(true, "needs_recheck_file")).toEqual({
      checked: true,
      stale: true,
      tone: "warn",
      icon: "alert-triangle",
    });
    expect(resolveHumanReviewToggleVisual(true, "needs_recheck_scope")).toEqual({
      checked: true,
      stale: true,
      tone: "warn",
      icon: "alert-triangle",
    });
    expect(resolveHumanReviewToggleVisual(false, "needs_recheck_both")).toEqual({
      checked: false,
      stale: false,
      tone: "idle",
      icon: "circle",
    });
    expect(resolveRecheckReasonLabel("needs_recheck_file")).toBe("文件已变 · 需复核");
    expect(resolveRecheckReasonLabel("needs_recheck_scope")).toBe("口径已变 · 需复核");
    expect(resolveRecheckReasonLabel("needs_recheck_both")).toBe("文件与口径已变 · 需复核");
  });

  test("derives four-facts for SubBot scientific receipts and counts pending reviews", () => {
    const facts = deriveReceiptFourFacts({
      childSessionId: "c1",
      runId: "r1",
      botId: "beetle",
      roleName: "分析助手",
      title: "DESeq2",
      status: "completed",
      summary: "ok",
      stepCount: 2,
      childMessages: [],
      receipt: {
        receiptKey: "k",
        parentSessionId: "p",
        runId: "r1",
        handoffId: "h1",
        childSessionId: "c1",
        botId: "analysis",
        botDisplayName: "分析助手",
        revision: 1,
        createdAt: 1,
        outcome: "succeeded",
        verdict: "pass",
        summary: "done",
        artifacts: [{ path: "fig1.png" }],
        isUnreported: false,
        verification: "signed",
        scientificVerdict: "signal_detected",
      },
    });
    expect(facts).toEqual({
      execution: "passed",
      artifact: "verified",
      domainCheck: "signal",
      explanation: "draft",
    });

    const snap = {
      schemaVersion: 2 as const,
      projectDir: "/p",
      currentVerdict: "signal_detected" as const,
      hypotheses: [],
      findings: [
        { id: "F1", claim: "a", verdictClass: "supported" as const, citations: [], createdAt: "" },
        { id: "F2", claim: "b", verdictClass: "exploratory" as const, citations: [], createdAt: "", humanReview: { dataVerified: true } },
      ],
      nullChecks: [],
      auditMeta: { createdAt: "", updatedAt: "" },
      freshnessByFindingId: {
        F1: { fileFreshness: "fresh" as const, changedFiles: [], missingFiles: [], scopeStatus: "aligned" as const },
        F2: { fileFreshness: "fresh" as const, changedFiles: [], missingFiles: [], scopeStatus: "scope_drift" as const },
      },
      humanReviewValidityByFindingId: { F2: "needs_recheck_scope" as const },
    };
    expect(countPendingLedgerReviews(snap)).toBe(1);
    expect(listScopeDriftedFindingIds(snap)).toEqual(["F2"]);
  });
});

describe("Item #688 Wave 3A: Interactive Inspector Overview, Whitebox Ledger, Drift & Human Review", () => {
  test("Overview entry jumps to Ledger tab, shows 4-fact chips, scope drift waive/recalc, inline setScope, and human recheck", async () => {
    const app = await open(HARNESS, { width: 640, height: 920, platform: "macos", host: { params: { mode: "drift", defaultTab: "overview" } } });
    await app.waitFor("id:inspector-ledger-overview-row");
    const overviewText = app.texts("id:inspector-ledger-overview-row").join(" ");
    expect(overviewText).toContain("科研账本");
    expect(overviewText).toContain("2 条发现");
    expect(overviewText).toContain("1 项待复核");

    // Clicking Overview ledger row jumps straight to Ledger tab
    await app.press("id:inspector-ledger-overview-btn");
    await app.waitFor("id:research-ledger-scope-banner");
    expect(app.texts("id:research-ledger-scope-version").join("")).toBe("v2");
    expect(app.shows("id:research-ledger-scope-drift-warning")).toBe(true);
    expect(app.texts("id:research-ledger-scope-drift-warning").join(" ")).toContain("口径已更新 v1→v2 · 1 条结论待复核");

    // Four-fact chips & orthogonal axis tags render on F001 and F002
    expect(app.shows("id:research-ledger-facts-F001-chips")).toBe(true);
    expect(app.shows("id:research-ledger-facts-F002-axis-scope")).toBe(true);
    expect(app.texts("id:research-ledger-facts-F002-axis-scope").join("")).toBe("口径漂移");

    // F002 has invalidated human review -> warm-amber recheck badge visible!
    expect(app.shows("id:research-ledger-recheck-badge-F002")).toBe(true);
    expect(app.texts("id:research-ledger-recheck-badge-F002").join("")).toContain("口径已变 · 需复核");

    // Clicking re-confirm on F002 updates via updateHumanReview and clears recheck badge
    await app.press("id:research-ledger-review-data-F002");
    await app.waitUntil(() => !app.shows("id:research-ledger-recheck-badge-F002"));
    expect(app.texts("id:i688-action-log").join("")).toContain("review:F002:true:");

    // Clicking「按新口径重算」emits structured recalculate prompt
    await app.press("id:research-ledger-scope-recalc-btn");
    await app.waitUntil(() => app.texts("id:i688-last-prompt").join("").includes("F002"));

    // Clicking「标记仍适用」waives F002 with current scopeVersion v2 and clears drift banner
    await app.press("id:research-ledger-scope-waive-all-btn");
    await app.waitUntil(() => !app.shows("id:research-ledger-scope-drift-warning"));
    expect(app.texts("id:i688-action-log").join("")).toContain("waive:F002:v2");

    // Inline scope editor updates scope to v3 via setScope
    await app.press("id:research-ledger-scope-edit-btn");
    await app.waitFor("id:research-ledger-scope-editor");
    await app.press("id:research-ledger-scope-save-btn");
    await app.waitUntil(() => app.texts("id:research-ledger-scope-version").join("") === "v3");
    expect(app.texts("id:i688-action-log").join("")).toContain("setScope:");
  });

  test("honest empty state exposes 1-click extractFromSession button and hydrates ledger immediately", async () => {
    const app = await open(HARNESS, { width: 640, height: 820, platform: "macos", host: { params: { mode: "empty", defaultTab: "ledger" } } });
    await app.waitFor("id:inspector-research-ledger-empty");
    expect(app.texts("id:inspector-research-ledger-empty").join(" ")).toContain("当前项目暂无科研账本");
    expect(app.shows("id:research-ledger-extract-btn")).toBe(true);

    await app.press("id:research-ledger-extract-btn");
    await app.waitFor("id:research-ledger-scope-banner");
    expect(app.shows("id:inspector-research-ledger-empty")).toBe(false);
    expect(app.texts("id:i688-action-log").join("")).toContain("extractFromSession");
  });

  test("SubBotReceiptRow expanded detail reuses ResearchFactChips cleanly", async () => {
    const app = await open(HARNESS, { width: 520, height: 420, platform: "macos", host: { params: { mode: "receipt" } } });
    await app.waitFor("id:subbot-receipt-facts-m-w3-1-chips");
    const chipText = app.texts("id:subbot-receipt-facts-m-w3-1-chips").join(" ");
    expect(chipText).toContain("执行 已跑通");
    expect(chipText).toContain("产物 已校验");
    expect(chipText).toContain("领域核验 统计信号");
    expect(chipText).toContain("归因 初步推论");
  });

  test("switching session drops stale extractFromSession reply without polluting current session", async () => {
    const app = await open(HARNESS, { width: 640, height: 820, platform: "macos", host: { params: { mode: "race_extract", defaultTab: "ledger" } } });
    await app.waitFor("id:research-ledger-extract-btn");
    await app.press("id:research-ledger-extract-btn");
    await app.waitUntil(() => app.texts("id:i688-action-log").join("").includes("extractFromSession:sess-i688-w3"));

    // Switch session before extraction finishes, then resolve the old session's extraction
    await app.press("id:i688-switch-session-btn");
    await app.press("id:i688-resolve-extract-btn");
    await new Promise((r) => setTimeout(r, 60));

    // Stale extraction response must NOT hydrate the new session or leave extract disabled
    expect(app.shows("id:inspector-research-ledger-empty")).toBe(true);
    expect(app.shows("id:research-ledger-scope-banner")).toBe(false);
  });

  test("concurrent export + mutation never deadlocks buttons, and failed setScope keeps editor open", async () => {
    const app = await open(HARNESS, { width: 640, height: 920, platform: "macos", host: { params: { mode: "race_concurrent", defaultTab: "ledger" } } });
    await app.waitFor("id:research-ledger-export-btn");
    await app.waitFor("id:research-ledger-review-data-F002");

    // Start slow export AND concurrently click human review
    await app.press("id:research-ledger-export-btn");
    await app.press("id:research-ledger-review-data-F002");
    await app.waitUntil(() => app.texts("id:i688-action-log").join("").includes("review:F002:true:"));

    // Resolve export and verify subsequent mutations are NOT deadlocked
    await app.press("id:i688-resolve-export-btn");
    await app.waitUntil(() => app.texts("id:i688-action-log").join("").includes("exportBundle"));
    await app.press("id:research-ledger-review-interp-F002");
    await app.waitUntil(() => app.texts("id:i688-action-log").join("").includes("review:F002::true"));

    // Failed setScope must preserve the open editor instead of discarding draft
    await app.press("id:i688-fail-next-scope-btn");
    await app.press("id:research-ledger-scope-edit-btn");
    await app.waitFor("id:research-ledger-scope-editor");
    await app.press("id:research-ledger-scope-save-btn");
    await app.waitUntil(() => app.texts("id:i688-action-log").join("").includes("setScope:fail"));
    expect(app.shows("id:research-ledger-scope-editor")).toBe(true);
  });
});
