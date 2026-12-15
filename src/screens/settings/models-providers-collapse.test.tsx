import { describe, expect, open, test } from "nsh/test";

describe("ModelsProvidersSection collapse & hide controls (W4)", () => {
  test("collapses and expands individual providers and toggles all collapse/expand", async () => {
    const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 1120,
      height: 860,
      platform: "macos",
    });

    await app.waitFor("id:settings-tab-providers");
    await app.waitFor("id:provider-collapse-anthropic");
    // All providers start collapsed by default (Perf P2)
    expect(app.shows("id:provider-models-list-anthropic")).toBe(false);
    expect(app.shows("id:provider-models-list-deepseek")).toBe(false);
    expect(app.texts().join("\n")).toContain("全部展开");

    // Summary badge displays enabled / total models
    await app.waitFor("id:provider-summary-anthropic");
    expect(app.texts().join("\n")).toContain("已启用");

    // Expand Anthropic individually -> its model list opens while DeepSeek stays collapsed
    await app.press("id:provider-collapse-anthropic");
    await app.waitFor("id:provider-models-list-anthropic");
    expect(app.shows("id:provider-models-list-deepseek")).toBe(false);

    // Collapse Anthropic back
    await app.press("id:provider-collapse-anthropic");
    await app.waitUntil(() => !app.shows("id:provider-models-list-anthropic"));

    // Expand all providers via top toggle button
    await app.press("id:providers-toggle-all-collapse");
    await app.waitFor("id:provider-models-list-anthropic");
    await app.waitFor("id:provider-models-list-deepseek");
    expect(app.texts().join("\n")).toContain("全部收起");

    // Collapse all providers back
    await app.press("id:providers-toggle-all-collapse");
    await app.waitUntil(
      () =>
        !app.shows("id:provider-models-list-anthropic") &&
        !app.shows("id:provider-models-list-deepseek"),
    );
    expect(app.texts().join("\n")).toContain("全部展开");
  });

  test("hides unwanted providers and restores individually or all via the bottom drawer", async () => {
    const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
      width: 1120,
      height: 860,
      platform: "macos",
    });

    await app.waitFor("id:settings-provider-group-deepseek");
    await app.waitFor("id:settings-provider-group-anthropic");
    expect(app.shows("id:providers-hidden-drawer")).toBe(false);

    // Hide DeepSeek -> disappears from main list and bottom drawer appears
    await app.press("id:provider-hide-deepseek");
    await app.waitUntil(() => !app.shows("id:settings-provider-group-deepseek"));
    await app.waitFor("id:providers-hidden-drawer");
    expect(app.texts().join("\n")).toContain("已隐藏 1 个供应商");

    // Hide Anthropic too -> count updates to 2
    await app.press("id:provider-hide-anthropic");
    await app.waitUntil(() => !app.shows("id:settings-provider-group-anthropic"));
    await app.waitUntil(() => app.texts().join("\n").includes("已隐藏 2 个供应商"));

    // Open hidden drawer and restore DeepSeek individually
    await app.press("id:providers-hidden-drawer");
    await app.waitFor("id:providers-hidden-drawer-body");
    await app.waitFor("id:provider-restore-deepseek");
    await app.press("id:provider-restore-deepseek");

    await app.waitFor("id:settings-provider-group-deepseek");
    await app.waitUntil(() => app.texts().join("\n").includes("已隐藏 1 个供应商"));

    // Restore remaining hidden providers via "全部恢复"
    await app.press("id:providers-restore-all");
    await app.waitFor("id:settings-provider-group-anthropic");
    await app.waitUntil(() => !app.shows("id:providers-hidden-drawer"));
  });
});
