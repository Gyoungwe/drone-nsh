import { describe, expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import {
  COMPACTION_MAX_TOKENS,
  COMPACTION_MIN_TOKENS,
  COMPACTION_PRESET_240K,
  COMPACTION_PRESET_400K,
  formatCustomKInput,
  parseCompactionCustomInput,
  resolveCompactionMode,
} from "./compaction-threshold-model";

const HARNESS = "../../../tests/harnesses/screens/settings/__compaction_threshold_harness__.tsx";

describe("compaction-threshold-model pure helpers", () => {
  test("maps null/0/presets/custom onto exact segment modes", () => {
    expect(resolveCompactionMode(null)).toBe("auto");
    expect(resolveCompactionMode(undefined)).toBe("auto");
    expect(resolveCompactionMode(0)).toBe("auto");
    expect(resolveCompactionMode(COMPACTION_PRESET_240K)).toBe("240k");
    expect(resolveCompactionMode(COMPACTION_PRESET_400K)).toBe("400k");
    expect(resolveCompactionMode(180_000)).toBe("custom");
    expect(resolveCompactionMode(COMPACTION_MIN_TOKENS)).toBe("custom");
    expect(resolveCompactionMode(COMPACTION_MAX_TOKENS)).toBe("custom");
  });

  test("formats K-unit input values cleanly", () => {
    expect(formatCustomKInput(null)).toBe("");
    expect(formatCustomKInput(0)).toBe("");
    expect(formatCustomKInput(180_000)).toBe("180");
    expect(formatCustomKInput(180_500)).toBe("180.5");
    expect(formatCustomKInput(2_000_000)).toBe("2000");
  });

  test("parses valid K-unit inputs including exact boundaries and rejects out-of-range / invalid strings", () => {
    expect(parseCompactionCustomInput("32")).toEqual({ ok: true, tokens: 32_000 });
    expect(parseCompactionCustomInput("32K")).toEqual({ ok: true, tokens: 32_000 });
    expect(parseCompactionCustomInput("300")).toEqual({ ok: true, tokens: 300_000 });
    expect(parseCompactionCustomInput("180.5")).toEqual({ ok: true, tokens: 180_500 });
    expect(parseCompactionCustomInput("2000")).toEqual({ ok: true, tokens: 2_000_000 });
    expect(parseCompactionCustomInput("2,000k")).toEqual({ ok: true, tokens: 2_000_000 });

    expect(parseCompactionCustomInput("")).toEqual({ ok: false, reason: "empty" });
    expect(parseCompactionCustomInput("   ")).toEqual({ ok: false, reason: "empty" });
    expect(parseCompactionCustomInput("31")).toEqual({ ok: false, reason: "range" });
    expect(parseCompactionCustomInput("0")).toEqual({ ok: false, reason: "range" });
    expect(parseCompactionCustomInput("2001")).toEqual({ ok: false, reason: "range" });
    expect(parseCompactionCustomInput("32000")).toEqual({ ok: false, reason: "range" });
    expect(parseCompactionCustomInput("-50")).toEqual({ ok: false, reason: "format" });
    expect(parseCompactionCustomInput("abc")).toEqual({ ok: false, reason: "format" });
    expect(parseCompactionCustomInput("100.1234")).toEqual({ ok: false, reason: "format" });
  });
});

describe("Item #713: CompactionThresholdRow settings UI", () => {
  test("default null renders 自动（模型窗口）selected and emits exact settings.patch for 240K, 400K, and 自动", async () => {
    setLanguage("zh");
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: null, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-threshold-row");
    await app.waitFor("id:settings-compaction-opt-auto");

    const rowTexts = app.texts("id:settings-compaction-threshold-row").join("\n");
    expect(rowTexts).toContain("自动压缩触发阈值");
    expect(rowTexts).toContain("自动（模型窗口）");
    expect(rowTexts).toContain("240K");
    expect(rowTexts).toContain("400K");
    expect(rowTexts).toContain("自定义");
    expect(rowTexts).not.toMatch(/soft-cap|evaporation\.json|\bnsh\b/i);
    expect(app.shows("id:settings-compaction-custom-panel")).toBe(false);
    expect(app.accessibility("id:settings-compaction-opt-auto")?.pressed).toBe("true");

    // Click 240K
    await app.press("id:settings-compaction-opt-240k");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:1");
    expect(app.texts("id:harness-patch-log").join("")).toBe('{"compactionMaxTriggerTokens":240000}');
    expect(app.accessibility("id:settings-compaction-opt-240k")?.pressed).toBe("true");

    // Click 400K
    await app.press("id:settings-compaction-opt-400k");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:2");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":400000}');
    expect(app.accessibility("id:settings-compaction-opt-400k")?.pressed).toBe("true");

    // Click 自动（模型窗口） -> resets to null
    await app.press("id:settings-compaction-opt-auto");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:3");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":null}');
    expect(app.accessibility("id:settings-compaction-opt-auto")?.pressed).toBe("true");
  });

  test("custom input validates 32K–2000K bounds, rejects out-of-range locally, and submits exact boundary values", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: null, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-opt-custom");
    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    expect(app.texts("id:settings-compaction-custom-unit").join("")).toBe("K tokens");
    expect(app.texts("id:settings-compaction-range-hint").join("")).toContain("32K – 2000K");

    // Reject below min (31) without calling settings.patch
    await app.type("id:settings-compaction-custom-input", "31");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.texts("id:harness-patch-count").join("")).toBe("patches:0");

    // Reject above max (2001) without calling settings.patch
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "2001");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.texts("id:harness-patch-count").join("")).toBe("patches:0");

    // Accept exact lower bound 32 -> 32_000
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "32");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:1");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":32000}');
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);

    // Accept exact upper bound 2000 -> 2_000_000
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "2000");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:2");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":2000000}');
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);
  });

  test("echoes non-preset custom value (180_000) from settings.get on load", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: 180_000, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-custom-input");
    expect(app.accessibility("id:settings-compaction-opt-custom")?.pressed).toBe("true");
    expect(app.value("id:settings-compaction-custom-input")).toBe("180");
  });

  test("disables controls and shows muted hint when autoCompact is off", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: 180_000, initialAutoCompact: false, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-disabled-hint");
    expect(app.texts("id:settings-compaction-disabled-hint").join("")).toContain("自动上下文压缩");
    expect(app.enabled("id:settings-compaction-opt-240k")).toBe(false);
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);
  });

  test("shows graceful inline error and keeps recoverable state when settings.patch fails", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: {
        params: {
          initialCap: null,
          failPatch: true,
          failMessage: "后端暂不可用",
          language: "zh",
        },
      },
    });

    await app.waitFor("id:settings-compaction-opt-240k");
    // Preset click fails -> rolls back to auto and shows inline error
    await app.press("id:settings-compaction-opt-240k");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.texts("id:settings-compaction-threshold-error").join("")).toContain("后端暂不可用");
    expect(app.accessibility("id:settings-compaction-opt-auto")?.pressed).toBe("true");

    // Custom submit fails -> keeps typed draft and shows inline error
    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "300");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.texts("id:settings-compaction-threshold-error").join("")).toContain("后端暂不可用");
    expect(app.value("id:settings-compaction-custom-input")).toBe("300");
  });
});
