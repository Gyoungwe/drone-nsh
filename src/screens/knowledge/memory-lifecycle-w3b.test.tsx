import { describe, expect, open, test } from "nsh/test";
import { coreProfileCategoryLabel } from "./CoreProfileSection";
import { formatBatchSummary, groupMemoryActivities, type MemoryActivityEntry } from "./MemoryActivityTimeline";
import { conflictReasonLabel } from "./MemoryConflictInbox";

const HARNESS = "../../../tests/harnesses/screens/knowledge/__memory_w3b_harness__.tsx";

describe("Item #650 Wave 3-B: Memory Main Screen 3-Section Overhaul", () => {
  test("pure helpers: category labels, conflict reasons, and sleep-tidy batch grouping", () => {
    expect(coreProfileCategoryLabel("compute", true)).toBe("算力");
    expect(coreProfileCategoryLabel("plotting", false)).toBe("Plotting");
    expect(conflictReasonLabel("touches_locked_rule", true)).toBe("触碰已加锁铁律");
    expect(conflictReasonLabel("contradicts_high_confidence_rule", false)).toBe("Rule contradiction");

    const entries: MemoryActivityEntry[] = [
      {
        activityId: "a1", undoGroupId: "g1", createdAt: "2026-12-27T03:00:00Z",
        layer: "global", riskTier: "L1_AUTO", origin: "sleep_tidy", action: "consolidate",
        summary: "m1", affectedFiles: ["a.md"], archiveIds: [], revisionIds: [1], reversible: true,
      },
      {
        activityId: "a2", undoGroupId: "g1", createdAt: "2026-12-27T03:00:01Z",
        layer: "global", riskTier: "L2_AUTO_ARCHIVE", origin: "sleep_tidy", action: "archive",
        summary: "m2", affectedFiles: ["b.md"], archiveIds: ["arc1"], revisionIds: [2], reversible: true,
      },
      {
        activityId: "a3", createdAt: "2026-12-27T10:00:00Z",
        layer: "global", riskTier: "L1_AUTO", origin: "auto_chat", action: "add",
        summary: "single", affectedFiles: ["c.md"], archiveIds: [], revisionIds: [3], reversible: true,
      },
    ];
    const grouped = groupMemoryActivities(entries, true);
    expect(grouped.length).toBe(2);
    expect(grouped[0]!.kind).toBe("group");
    expect(grouped[0]!.targetId).toBe("g1");
    expect(grouped[1]!.kind).toBe("single");
    expect(formatBatchSummary(entries.slice(0, 2), true)).toContain("03:00 睡眠保洁：合并 1 条、归档 1 条");
  });

  test("CoreProfileSection renders N/30 capacity, adds/locks/demotes rules", async () => {
    const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos" });

    await app.waitFor("id:core-profile-section");
    await app.waitFor("id:core-profile-capacity-pill");
    expect(app.texts().join("\n")).toContain("2 / 30");

    // Toggle lock on cp-2 (unlocked -> locked)
    await app.press("id:core-profile-lock-cp-2");
    await app.waitUntil(() => app.texts().join("\n").includes("lock:cp-2:true"));

    // Add a new locked rule via inline form
    await app.press("id:core-profile-add-btn");
    await app.waitFor("id:core-profile-form");
    await app.press("id:core-profile-cat-writing");
    await app.type("id:core-profile-text-input", "正文遵循 Nature 风格简洁表达。");
    await app.press("id:core-profile-lock-checkbox");
    await app.press("id:core-profile-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("3 / 30"));
    expect(app.texts().join("\n")).toContain("upsert:create:cp-3:writing:true");

    // Demote cp-2 to long-term memory
    await app.press("id:core-profile-demote-cp-2");
    await app.waitUntil(() => app.texts().join("\n").includes("demote:cp-2"));
    expect(app.shows("id:core-profile-row-cp-2")).toBe(false);

    // Edit locked rule cp-1 -> passes confirmLockedOverwrite: true
    await app.press("id:core-profile-edit-cp-1");
    await app.waitFor("id:core-profile-form");
    await app.type("id:core-profile-text-input", "（更新版）");
    await app.press("id:core-profile-save-btn");
    await app.waitUntil(() => app.texts("id:w3b-event-log").join("").includes("upsert:update:cp-1:"));
    expect(app.texts("id:w3b-event-log").join("")).toContain(":confirm=true");
  });

  test("MemoryConflictInbox renders side-by-side comparison, resolves conflict, and auto-hides at 0", async () => {
    const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos" });

    await app.waitFor("id:memory-conflict-inbox");
    await app.waitFor("id:memory-conflict-card-cf-1");
    await app.waitFor("id:memory-conflict-locked-cf-1");
    expect(app.texts().join("\n")).toContain("触碰已加锁铁律");

    // Resolve via keep_existing -> inbox disappears completely (0-hide)
    await app.press("id:memory-conflict-keep-cf-1");
    await app.waitUntil(() => !app.shows("id:memory-conflict-inbox"));
    expect(app.texts().join("\n")).toContain("resolve:cf-1:keep_existing");
  });

  test("MemoryActivityTimeline supports batch undo, CONFLICT feedback on single undo, and archive restore", async () => {
    const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos" });

    await app.waitFor("id:memory-activity-timeline");
    await app.waitFor("id:memory-activity-undo-latest-batch");
    expect(app.texts().join("\n")).toContain("03:00 睡眠保洁：合并 1 条、归档 1 条");

    // Batch undo from top bar
    await app.press("id:memory-activity-undo-latest-batch");
    await app.waitUntil(() => app.texts().join("\n").includes("undoGroup:grp-sleep-0300"));
    await app.waitUntil(() => !app.shows("id:memory-activity-undo-latest-batch"));

    // Expand timeline and trigger single undo that returns CONFLICT
    await app.press("id:memory-activity-toggle-btn");
    await app.waitFor("id:memory-undo-activity-act-conflict-single");
    await app.press("id:memory-undo-activity-act-conflict-single");
    await app.waitFor("id:memory-activity-conflict-banner");
    expect(app.texts().join("\n")).toContain("CONFLICT");

    // Open archive history drawer and restore archived memory
    await app.press("id:memory-archive-toggle-btn");
    await app.waitFor("id:memory-archive-item-arc-1");
    await app.press("id:memory-archive-restore-arc-1");
    await app.waitUntil(() => app.texts().join("\n").includes("restoreArchive:arc-1"));
    await app.waitFor("id:memory-archive-empty");
  });

  test("regression: CoreProfileSection blocks adding when full and all locked with clear inline warning", async () => {
    const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos", host: { params: { fullLocked: true } } });
    await app.waitFor("id:core-profile-capacity-pill");
    expect(app.texts("id:core-profile-capacity-pill").join("")).toContain("2 / 2");

    await app.press("id:core-profile-add-btn");
    await app.waitFor("id:core-profile-form");
    await app.type("id:core-profile-text-input", "新增第 3 条规则应提示满且全锁");
    await app.press("id:core-profile-save-btn");
    await app.waitFor("id:core-profile-error");
    expect(app.texts("id:core-profile-error").join("")).toContain("全部已加锁");
    expect(app.shows("id:core-profile-form")).toBe(true);
  });
});
