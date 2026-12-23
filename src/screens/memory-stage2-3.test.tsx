import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../tests/harnesses/screens/knowledge/__memory_stage2_3_harness__.tsx";

describe("Item #506 Stage 2-3 Memory Proposals & Grooming UI", () => {
  test("InspectorProposalsPanel renders basis, userQuote, badges, and strictly locks sourceProjectCwd", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:inspector-memory-proposals");
    await app.waitFor("id:proposal-open-prop-locked-ask");
    await app.press("id:proposal-open-prop-locked-ask");

    await app.waitFor("id:proposal-basis-prop-locked-ask");
    await app.waitFor("id:proposal-quote-prop-locked-ask");
    await app.waitFor("id:proposal-locked-project-prop-locked-ask");
    await app.waitFor("id:proposal-type-prop-locked-ask");
    await app.waitFor("id:proposal-layer-prop-locked-ask");

    // Must NOT show a mutable project dropdown when sourceProjectCwd is set
    expect(app.shows("id:proposal-target-project-prop-locked-ask")).toBe(false);

    const text = app.texts().join("\n");
    expect(text).toContain("来自结构化选项确认");
    expect(text).toContain("肺组织样本统一用 mt% < 15");
    expect(text).toContain("锁定写入来源项目");
    expect(text).toContain("肺肠图谱项目");

    // Accepting to project MUST pass /research/lung-gut-atlas (NOT activeProjectCwd /research/virome-pipeline!)
    await app.press("id:proposal-accept-project-prop-locked-ask");
    await app.waitFor("id:harness-resolve-log");
    expect(app.texts().join("\n")).toContain(
      "resolve:prop-locked-ask:accept_project:/research/lung-gut-atlas:project:",
    );

    // Second proposal shows @hpc-a100 host badge & reference category
    await app.press("id:proposal-open-prop-ref-host");
    await app.waitFor("id:proposal-host-prop-ref-host");
    await app.waitFor("id:proposal-basis-prop-ref-host");
    expect(app.texts().join("\n")).toContain("@hpc-a100");
    expect(app.texts().join("\n")).toContain("来自用户明确表述");
  });

  test("SharedMemoryPane shows reference host tags, user-edited badge, and filters by host", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:memory-host-filter");
    await app.waitFor("id:memory-item-host-mem-ref-hpc");
    await app.waitFor("id:memory-item-protected-mem-ref-hpc");
    await app.waitFor("id:memory-item-host-mem-ref-local");

    // Filter to @hpc-a100 -> hides @macbook-local entry
    await app.press("id:memory-host-filter-hpc-a100");
    await app.waitUntil(() => !app.shows("id:memory-item-mem-ref-local"));
    expect(app.shows("id:memory-item-mem-ref-hpc")).toBe(true);

    // Toggle back to All Hosts -> restores all entries
    await app.press("id:memory-host-filter-all");
    await app.waitFor("id:memory-item-mem-ref-local");

    // Deleting the sole @hpc-a100 entry while filtered to @hpc-a100 auto-resets filter to All Hosts
    await app.press("id:memory-host-filter-hpc-a100");
    await app.waitUntil(() => !app.shows("id:memory-item-mem-ref-local"));
    await app.press("id:memory-item-delete-mem-ref-hpc");
    await app.waitFor("id:memory-item-delete-confirm-mem-ref-hpc");
    await app.press("id:memory-item-delete-confirm-mem-ref-hpc");
    await app.waitFor("id:memory-item-mem-ref-local");
    expect(app.shows("id:memory-item-mem-user-pref")).toBe(true);
  });

  test("MemoryGroomModal previews merge/supersede/compress diff, guards userProtected, and applies item-by-item", async () => {
    const app = await open(HARNESS, { width: 1440, height: 900, platform: "macos" });

    await app.waitFor("id:memory-groom-open-btn");
    await app.press("id:memory-groom-open-btn");
    await app.waitFor("id:memory-groom-modal");
    await app.waitFor("id:groom-item-groom-merge-1");
    await app.waitFor("id:groom-item-groom-supersede-2");
    await app.waitFor("id:groom-item-groom-compress-3");

    // Verify diff preview, action badges, and user-edited protection notice
    await app.waitFor("id:groom-diff-groom-merge-1");
    await app.waitFor("id:groom-protected-groom-compress-3");
    await app.waitFor("id:groom-protected-note-groom-compress-3");
    const text = app.texts().join("\n");
    expect(text).toContain("合并");
    expect(text).toContain("取代");
    expect(text).toContain("压缩");
    expect(text).toContain("用户手改保护");
    expect(text).toContain("逐项采纳或忽略");

    // Apply single item (merge-1) -> only merge-1 disappears, others stay for manual review
    await app.press("id:groom-apply-groom-merge-1");
    await app.waitFor("id:harness-groom-apply-log");
    expect(app.texts().join("\n")).toContain("groomApply:groom-merge-1:sha256:hash-merge-v1");
    await app.waitUntil(() => !app.shows("id:groom-item-groom-merge-1"));
    expect(app.shows("id:groom-item-groom-supersede-2")).toBe(true);
    expect(app.shows("id:groom-item-groom-compress-3")).toBe(true);

    // Dismiss supersede-2 -> disappears without calling groomApply
    await app.press("id:groom-dismiss-groom-supersede-2");
    await app.waitUntil(() => !app.shows("id:groom-item-groom-supersede-2"));
  });

  test("MemoryGroomModal handles BASELINE_HASH_MISMATCH conflict and unsupported pi-core gracefully", async () => {
    const app = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomConflict: true } },
    });

    await app.waitFor("id:memory-groom-open-btn");
    await app.press("id:memory-groom-open-btn");
    await app.waitFor("id:groom-apply-groom-merge-1");

    // First apply hits BASELINE_HASH_MISMATCH -> friendly conflict banner + Refresh button
    await app.press("id:groom-apply-groom-merge-1");
    await app.waitFor("id:groom-error-groom-merge-1");
    await app.waitFor("id:groom-conflict-refresh-groom-merge-1");
    expect(app.texts().join("\n")).toContain("并发修改冲突");

    // Refresh preview fetches fresh baselineHash -> subsequent apply succeeds
    await app.press("id:groom-conflict-refresh-groom-merge-1");
    await app.waitUntil(() => !app.shows("id:groom-error-groom-merge-1"));
    await app.press("id:groom-apply-groom-merge-1");
    await app.waitFor("id:harness-groom-apply-log");
    expect(app.texts().join("\n")).toContain("groomApply:groom-merge-1:sha256:hash-merge-v1-v2");

    // Unsupported host/pi-core shows graceful degraded banner
    const degraded = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomUnsupported: true } },
    });
    await degraded.waitFor("id:memory-groom-open-btn");
    await degraded.press("id:memory-groom-open-btn");
    await degraded.waitFor("id:groom-unsupported-banner");
    expect(degraded.texts().join("\n")).toContain("低于 1.5.0");
  });

  test("MemoryGroomModal degrades on GROOM_UNSUPPORTED/METHOD_NOT_FOUND, clears stale suggestions on error, and blocks double-submit", async () => {
    // 1. groomPreview throwing GROOM_UNSUPPORTED degrades to unsupported banner (not load error)
    const unsupportedThrow = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomUnsupportedThrow: "GROOM_UNSUPPORTED" } },
    });
    await unsupportedThrow.waitFor("id:memory-groom-open-btn");
    await unsupportedThrow.press("id:memory-groom-open-btn");
    await unsupportedThrow.waitFor("id:groom-unsupported-banner");
    expect(unsupportedThrow.shows("id:groom-load-error")).toBe(false);
    expect(unsupportedThrow.texts().join("\n")).toContain("pi-core >= 1.5.0");

    // 2. groomApply returning GROOM_UNSUPPORTED and USER_PROTECTED show localized messages
    const applyUnsupported = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomApplyErrorCode: "GROOM_UNSUPPORTED" } },
    });
    await applyUnsupported.waitFor("id:memory-groom-open-btn");
    await applyUnsupported.press("id:memory-groom-open-btn");
    await applyUnsupported.waitFor("id:groom-apply-groom-merge-1");
    await applyUnsupported.press("id:groom-apply-groom-merge-1");
    await applyUnsupported.waitFor("id:groom-error-groom-merge-1");
    expect(applyUnsupported.texts().join("\n")).toContain("pi-core >= 1.5.0");

    const applyProtected = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomApplyErrorCode: "USER_PROTECTED" } },
    });
    await applyProtected.waitFor("id:memory-groom-open-btn");
    await applyProtected.press("id:memory-groom-open-btn");
    await applyProtected.waitFor("id:groom-apply-groom-merge-1");
    await applyProtected.press("id:groom-apply-groom-merge-1");
    await applyProtected.waitFor("id:groom-error-groom-merge-1");
    expect(applyProtected.texts().join("\n")).toContain("手工编辑保护");

    // 3. Failed reload clears stale suggestions so old items never remain clickable under error banner
    const staleGuard = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomFailSecondPreview: true } },
    });
    await staleGuard.waitFor("id:memory-groom-open-btn");
    await staleGuard.press("id:memory-groom-open-btn");
    await staleGuard.waitFor("id:groom-item-groom-merge-1");
    await staleGuard.press("id:groom-refresh-btn");
    await staleGuard.waitFor("id:groom-load-error");
    expect(staleGuard.shows("id:groom-item-groom-merge-1")).toBe(false);
    expect(staleGuard.shows("id:groom-suggestions-list")).toBe(false);

    // 4. Rapid double-press on Apply submits exactly once (disabled/single-flight guard)
    const doubleClick = await open(HARNESS, {
      width: 1440,
      height: 900,
      platform: "macos",
      host: { params: { groomSlowApplyMs: 120 } },
    });
    await doubleClick.waitFor("id:memory-groom-open-btn");
    await doubleClick.press("id:memory-groom-open-btn");
    await doubleClick.waitFor("id:groom-apply-groom-merge-1");
    await doubleClick.press("id:groom-apply-groom-merge-1");
    await doubleClick.press("id:groom-apply-groom-merge-1").catch(() => {});
    await doubleClick.press("id:groom-apply-groom-supersede-2").catch(() => {});
    await doubleClick.waitFor("id:harness-groom-apply-log");
    expect(doubleClick.texts().join("\n")).toContain("groomApply:groom-merge-1:sha256:hash-merge-v1:count=1");
    expect(doubleClick.shows("id:groom-item-groom-supersede-2")).toBe(true);
  });

  test("TurnProposals no longer interrupts stream with inline proposals while right inspector Links tab locks proposal.sourceProjectCwd", async () => {
    const app = await open(HARNESS, {
      width: 1080,
      height: 680,
      platform: "macos",
      host: { params: { turnProposalMode: true } },
    });

    await app.waitFor("id:turn-proposal-harness");
    // Conversation stream TurnProposals does not poll or render inline ProposalCard
    expect(app.texts("id:turn-list-proposals-calls").join("")).toBe("listProposals:0");
    expect(app.texts("id:turn-stream-slot").join("\n")).not.toContain("记到项目");

    // Proposals now live in RightInspectorPane's Links tab and still strictly lock sourceProjectCwd
    await app.waitFor("id:inspector-memory-proposals-section");
    await app.waitFor("id:proposal-accept-project-prop-locked-ask");
    await app.press("id:proposal-accept-project-prop-locked-ask");
    await app.waitFor("id:harness-turn-resolve-log");
    expect(app.texts().join("\n")).toContain(
      "turnResolve:prop-locked-ask:accept_project:/research/lung-gut-atlas:project:",
    );
  });
});
