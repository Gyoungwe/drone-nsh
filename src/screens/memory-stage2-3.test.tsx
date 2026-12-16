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
});
