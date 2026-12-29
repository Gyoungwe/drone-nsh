import { describe, expect, open, test } from "nsh/test";
import { setLanguage } from "../../i18n";
import {
  COMPACTION_MAX_TOKENS,
  COMPACTION_MIN_TOKENS,
  COMPACTION_PRESET_240K,
  COMPACTION_PRESET_400K,
  formatCustomKInput,
  normalizeCompactionTokens,
  parseCompactionCustomInput,
  resolveCompactionMode,
} from "./compaction-threshold-model";

const HARNESS = "../../../tests/harnesses/screens/settings/__compaction_threshold_harness__.tsx";

describe("compaction-threshold-model pure helpers", () => {
  test("normalizes and maps null/0/invalid/presets/custom onto exact segment modes", () => {
    expect(normalizeCompactionTokens(null)).toBeNull();
    expect(normalizeCompactionTokens(undefined)).toBeNull();
    expect(normalizeCompactionTokens(0)).toBeNull();
    expect(normalizeCompactionTokens(-10)).toBeNull();
    expect(normalizeCompactionTokens(Number.NaN)).toBeNull();
    expect(normalizeCompactionTokens(Number.POSITIVE_INFINITY)).toBeNull();
    expect(normalizeCompactionTokens(123_456)).toBe(123_456);

    expect(resolveCompactionMode(null)).toBe("auto");
    expect(resolveCompactionMode(undefined)).toBe("auto");
    expect(resolveCompactionMode(0)).toBe("auto");
    expect(resolveCompactionMode(-5)).toBe("auto");
    expect(resolveCompactionMode(Number.NaN)).toBe("auto");
    expect(resolveCompactionMode(COMPACTION_PRESET_240K)).toBe("240k");
    expect(resolveCompactionMode(COMPACTION_PRESET_400K)).toBe("400k");
    expect(resolveCompactionMode(180_000)).toBe("custom");
    expect(resolveCompactionMode(123_456)).toBe("custom");
    expect(resolveCompactionMode(COMPACTION_MIN_TOKENS)).toBe("custom");
    expect(resolveCompactionMode(COMPACTION_MAX_TOKENS)).toBe("custom");
  });

  test("formats K-unit input values cleanly without floating-point drift", () => {
    expect(formatCustomKInput(null)).toBe("");
    expect(formatCustomKInput(0)).toBe("");
    expect(formatCustomKInput(-100)).toBe("");
    expect(formatCustomKInput(Number.NaN)).toBe("");
    expect(formatCustomKInput(180_000)).toBe("180");
    expect(formatCustomKInput(180_500)).toBe("180.5");
    expect(formatCustomKInput(32_500)).toBe("32.5");
    expect(formatCustomKInput(123_456)).toBe("123.456");
    expect(formatCustomKInput(32_001)).toBe("32.001");
    expect(formatCustomKInput(100_290)).toBe("100.29");
    expect(formatCustomKInput(2_000_000)).toBe("2000");
  });

  test("parses valid K-unit inputs including decimals/boundaries and rejects malformed or out-of-range strings", () => {
    expect(parseCompactionCustomInput("32")).toEqual({ ok: true, tokens: 32_000 });
    expect(parseCompactionCustomInput("32K")).toEqual({ ok: true, tokens: 32_000 });
    expect(parseCompactionCustomInput(" 32.5k ")).toEqual({ ok: true, tokens: 32_500 });
    expect(parseCompactionCustomInput("123.456")).toEqual({ ok: true, tokens: 123_456 });
    expect(parseCompactionCustomInput("100.29")).toEqual({ ok: true, tokens: 100_290 });
    expect(parseCompactionCustomInput("0032.500")).toEqual({ ok: true, tokens: 32_500 });
    expect(parseCompactionCustomInput("300")).toEqual({ ok: true, tokens: 300_000 });
    expect(parseCompactionCustomInput("180.5")).toEqual({ ok: true, tokens: 180_500 });
    expect(parseCompactionCustomInput("1,234.567K")).toEqual({ ok: true, tokens: 1_234_567 });
    expect(parseCompactionCustomInput("2000")).toEqual({ ok: true, tokens: 2_000_000 });
    expect(parseCompactionCustomInput("2,000k")).toEqual({ ok: true, tokens: 2_000_000 });

    for (const exact of [32_000, 32_500, 100_290, 123_456, 180_000, 2_000_000]) {
      expect(parseCompactionCustomInput(formatCustomKInput(exact))).toEqual({ ok: true, tokens: exact });
    }

    expect(parseCompactionCustomInput("")).toEqual({ ok: false, reason: "empty" });
    expect(parseCompactionCustomInput("   ")).toEqual({ ok: false, reason: "empty" });
    for (const outOfRange of ["0", "0K", "31", "31.999", "2000.001", "2001", "32000", "9".repeat(400)]) {
      expect(parseCompactionCustomInput(outOfRange)).toEqual({ ok: false, reason: "range" });
    }
    for (const malformed of [
      "-50", "+50", "abc", "100.1234", "240Kabc", "240KK", "1M", "1m", "1e3",
      "1.2.3", "100.", ".5", "Infinity", "NaN", ",", "32,5", "1,2,3", ",300", "300,", "32.5,0",
    ]) {
      expect(parseCompactionCustomInput(malformed)).toEqual({ ok: false, reason: "format" });
    }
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
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);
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
    // Unchanged effective custom value keeps Apply quiet & disabled (P2-1)
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);

    // Changing to a valid new value activates Apply; once applied it returns to quiet disabled state
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "260");
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(true);
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:1");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":260000}');
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);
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

  test("normalizes initial 0 to auto without redundant patch and round-trips exact decimal K values", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: 0, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-opt-auto");
    expect(app.accessibility("id:settings-compaction-opt-auto")?.pressed).toBe("true");
    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    await app.press("id:settings-compaction-opt-auto");
    expect(app.texts("id:harness-patch-count").join("")).toBe("patches:0");

    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "32.5K");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:1");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":32500}');
    expect(app.value("id:settings-compaction-custom-input")).toBe("32.5");

    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "123.456");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:2");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":123456}');
    expect(app.value("id:settings-compaction-custom-input")).toBe("123.456");
  });

  test("toggling autoCompact switch off clears stale error and re-enabling preserves threshold state", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: 180_000, initialAutoCompact: true, language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-custom-input");
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "31");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitFor("id:settings-compaction-threshold-error");

    await app.press("id:settings-autocompact-switch");
    await app.waitFor("id:settings-compaction-disabled-hint");
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);
    expect(app.enabled("id:settings-compaction-opt-240k")).toBe(false);
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);

    await app.press("id:settings-autocompact-switch");
    await app.waitUntil(() => !app.shows("id:settings-compaction-disabled-hint"));
    expect(app.enabled("id:settings-compaction-opt-240k")).toBe(true);
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(true);
    expect(app.value("id:settings-compaction-custom-input")).toBe("31");
  });

  test("recovers cleanly from sync-throwing INVALID_ARGS without sticking in saving state", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: {
        params: {
          initialCap: null,
          patchMode: "sync-throw",
          failMessage: "INVALID_ARGS: out of bounds",
          language: "zh",
        },
      },
    });

    await app.waitFor("id:settings-compaction-opt-custom");
    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "300");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.texts("id:settings-compaction-threshold-error").join("")).toContain("INVALID_ARGS");
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(true);
    expect(app.value("id:settings-compaction-custom-input")).toBe("300");

    // Editing clears error; retrying after clearing failure succeeds
    await app.clear("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "350");
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);
    await app.press("id:harness-clear-fail");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-patch-count").join("") === "patches:2");
    expect(app.texts("id:harness-patch-log").join("")).toContain('{"compactionMaxTriggerTokens":350000}');
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);
  });

  test("guards rapid preset switches, out-of-order responses, confirmed-value rollback, and unmount", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: null, patchMode: "deferred", language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-opt-240k");
    // Rapid 240K (#0) -> 400K (#1); stale #0 rejects first and must not override 400K or show error
    await app.press("id:settings-compaction-opt-240k");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:1");
    await app.press("id:settings-compaction-opt-400k");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:2");
    await app.press("id:harness-reject-0");
    await app.waitUntil(() => app.accessibility("id:settings-compaction-opt-400k")?.pressed === "true");
    expect(app.shows("id:settings-compaction-threshold-error")).toBe(false);
    await app.press("id:harness-resolve-1");

    // Double failure (#2 240K -> #3 auto) must roll back to last confirmed 400K, not uncommitted 240K
    await app.press("id:settings-compaction-opt-240k");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:3");
    await app.press("id:settings-compaction-opt-auto");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:4");
    await app.press("id:harness-reject-2");
    await app.press("id:harness-reject-3");
    await app.waitFor("id:settings-compaction-threshold-error");
    expect(app.accessibility("id:settings-compaction-opt-400k")?.pressed).toBe("true");
  });

  test("supersedes in-flight custom apply when preset clicked and stays safe on unmount", async () => {
    const app = await open(HARNESS, {
      width: 1400,
      height: 1400,
      platform: "macos",
      host: { params: { initialCap: null, patchMode: "deferred", language: "zh" } },
    });

    await app.waitFor("id:settings-compaction-opt-custom");
    await app.press("id:settings-compaction-opt-custom");
    await app.waitFor("id:settings-compaction-custom-input");
    await app.type("id:settings-compaction-custom-input", "300");
    await app.press("id:settings-compaction-custom-apply");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:1");
    expect(app.enabled("id:settings-compaction-custom-apply")).toBe(false);

    // Click auto while custom apply is in flight -> supersedes #0 with #1 (null)
    await app.press("id:settings-compaction-opt-auto");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:2");
    expect(app.shows("id:settings-compaction-custom-panel")).toBe(false);
    await app.press("id:harness-resolve-0");
    expect(app.accessibility("id:settings-compaction-opt-auto")?.pressed).toBe("true");
    expect(app.shows("id:settings-compaction-custom-panel")).toBe(false);
    await app.press("id:harness-resolve-1");

    // Start #2 (240K), unmount row by switching tab, then settle #2 after unmount safely
    await app.press("id:settings-compaction-opt-240k");
    await app.waitUntil(() => app.texts("id:harness-pending-count").join("") === "pending:3");
    await app.press("id:harness-switch-tab");
    await app.waitUntil(() => !app.shows("id:settings-compaction-threshold-row"));
    await app.press("id:harness-resolve-2");
    expect(app.shows("id:settings-compaction-threshold-row")).toBe(false);
  });
});
