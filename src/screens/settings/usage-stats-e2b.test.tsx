import { expect, open, test } from "nsh/test";
import { createDroneClient, RustPipeDriver, type PipeTransport } from "../../client";
import { isSafeUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";

test("E2b-ui: usage-telemetry strictly enforces safe key allowlist and silently swallows RPC failures", async () => {
  // Valid keys
  expect(isSafeUsageKey("nature-figure")).toBe(true);
  expect(isSafeUsageKey("screen:chat")).toBe(true);
  expect(isSafeUsageKey("tab:settings:skills")).toBe(true);
  expect(isSafeUsageKey("@gyoungwe:skill_v1.2")).toBe(true);

  // Forbidden / unsafe keys (paths, prompts, prototype pollution, length)
  expect(isSafeUsageKey("")).toBe(false);
  expect(isSafeUsageKey("/Users/alice/secret.pdf")).toBe(false);
  expect(isSafeUsageKey("summarize this private prompt")).toBe(false);
  expect(isSafeUsageKey("__proto__")).toBe(false);
  expect(isSafeUsageKey("constructor")).toBe(false);
  expect(isSafeUsageKey("prototype")).toBe(false);
  expect(isSafeUsageKey(".")).toBe(false);
  expect(isSafeUsageKey("..")).toBe(false);
  expect(isSafeUsageKey("a".repeat(81))).toBe(false);

  // Failing host RPC must never throw or reject unhandled
  const recorded: Array<{ category: string; key: string }> = [];
  const mockClient = createDroneClient({ kind: "mock" });
  mockClient.settings.recordUsageEvent = async (input) => {
    recorded.push(input);
    throw new Error("UNKNOWN_METHOD: settings.recordUsageEvent");
  };

  expect(trackUsageEvent(mockClient, "ui", "screen:knowledge")).toBe(true);
  expect(trackUsageEvent(mockClient, "ui", "/private/path/notes.md")).toBe(false);
  expect(trackUsageEvent(mockClient, "skills", "prompt with spaces")).toBe(false);
  expect(recorded).toEqual([{ category: "ui", key: "screen:knowledge" }]);

  // Older host without recordUsageEvent method
  const legacyClient = createDroneClient({ kind: "mock" });
  delete (legacyClient.settings as { recordUsageEvent?: unknown }).recordUsageEvent;
  expect(trackUsageEvent(legacyClient, "ui", "screen:chat")).toBe(false);
});

test("E2b-ui: mock-driver and RustPipeDriver implement E2b usage stats RPC contract", async () => {
  // 1. Mock driver: hydration, increment, recommendations, reset
  const mock = createDroneClient({ kind: "mock" });
  const initialSkills = await mock.settings.listSkills();
  const fig = initialSkills.find((s) => s.name === "nature-figure");
  const kbTidy = initialSkills.find((s) => s.name === "kb-tidy");
  expect(fig?.usageCount).toBe(18);
  expect(kbTidy?.usageCount).toBe(0);

  const report = await mock.settings.getUsageStats!();
  expect(report.version).toBe(1);
  expect(report.totals.skills).toBe(35);
  expect(report.totals.tools).toBe(95);
  expect(report.totals.ui).toBe(73);
  expect(report.recommendations.some((r) => r.kind === "promote" && r.key === "nature-figure")).toBe(true);
  expect(report.recommendations.some((r) => r.kind === "retire_candidate" && r.key === "kb-tidy")).toBe(true);

  const inc = await mock.settings.recordUsageEvent!({ category: "skills", key: "kb-tidy" });
  expect(inc.ok).toBe(true);
  expect(inc.count).toBe(1);

  const afterReset = await mock.settings.resetUsageStats!({ category: "all" });
  expect(afterReset.totals).toEqual({ skills: 0, tools: 0, ui: 0 });
  expect(afterReset.recommendations.length).toBe(0);

  // 2. RustPipeDriver wire frames match host RPC method names & arg shapes
  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 42 })),
        );
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })),
        );
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.getUsageStats!();
  await driver.settings.recordUsageEvent!({ category: "ui", key: "screen:settings" });
  await driver.settings.resetUsageStats!({ category: "skills" });
  driver.disconnect();

  expect(sentFrames).toEqual([
    { method: "settings.getUsageStats", args: [] },
    { method: "settings.recordUsageEvent", args: [{ category: "ui", key: "screen:settings" }] },
    { method: "settings.resetUsageStats", args: [{ category: "skills" }] },
  ]);
});

test("E2b-ui: Skills heat badges, repo/usage sort toggle, insights panel & reset confirmation loop", async () => {
  const app = await open("./__s3_32b_harness__.tsx", { width: 1200, height: 860, platform: "macos" });
  await app.waitFor("id:settings-left-nav");

  // Preserve exact 5-domain left nav
  expect(app.shows("id:settings-nav-models")).toBe(true);
  expect(app.shows("id:settings-nav-skills")).toBe(true);
  expect(app.shows("id:settings-nav-integrations")).toBe(true);
  expect(app.shows("id:settings-nav-fastbrain")).toBe(true);
  expect(app.shows("id:settings-nav-sync")).toBe(true);

  // Switch to Skills & Extensions
  await app.press("id:settings-nav-skills");
  await app.waitFor("id:settings-tab-skills");
  await app.waitFor("id:settings-skill-usage-skill-nature-figure");

  // Default repo-grouped mode shows heat badges
  expect(app.texts().join("\n")).toContain("18 次");
  expect(app.texts().join("\n")).toContain("6 次");

  // Clicking a skill records telemetry & increments usage badge (18 次 -> 19 次)
  await app.press("id:settings-skill-select-skill-nature-figure");
  await app.waitUntil(() => app.texts().join("\n").includes("19 次"));

  // Switch sort mode to "按使用频次" -> flat list sorted DESC (nature-figure, scvi-batch-qc, nature-ref-verifier, kb-tidy)
  await app.press("id:settings-skills-sort-usage");
  await app.waitFor("id:settings-skills-usage-list");
  await app.waitFor("id:settings-skill-usage-skill-kb-tidy");
  const usageTexts = app.texts().join("\n");
  expect(usageTexts).toContain("19 次");
  expect(usageTexts).toContain("11 次");
  expect(usageTexts).toContain("未用");
  expect(usageTexts.indexOf("nature-figure")).toBeLessThan(usageTexts.indexOf("scvi-batch-qc"));
  expect(usageTexts.indexOf("scvi-batch-qc")).toBeLessThan(usageTexts.indexOf("nature-ref-verifier"));
  expect(usageTexts.indexOf("nature-ref-verifier")).toBeLessThan(usageTexts.indexOf("kb-tidy"));

  // Expand "使用频次" insights panel
  await app.press("id:settings-usage-insights-toggle");
  await app.waitFor("id:settings-usage-insights-panel");
  await app.waitFor("id:usage-metrics-strip");
  await app.waitFor("id:usage-recommendations-section");

  // Verify bars and promote + retire_candidate recommendations
  await app.waitFor("id:usage-bar-row-nature-figure");
  await app.waitFor("id:usage-rec-promote-nature-figure");
  await app.waitFor("id:usage-rec-retire_candidate-kb-tidy");
  const panelText = app.texts().join("\n");
  expect(panelText).toContain("高频置顶");
  expect(panelText).toContain("可精简");

  // Switch insights category to Tools and UI modules
  await app.press("id:usage-cat-tools");
  await app.waitFor("id:usage-bar-row-read_file");
  await app.press("id:usage-cat-ui");
  await app.waitFor("id:usage-bar-row-screen:chat");

  // Reset stats via secondary confirmation modal
  await app.press("id:usage-reset-btn");
  await app.waitFor("id:usage-reset-confirm-modal");
  await app.press("id:usage-reset-confirm-btn");

  // Verify metrics zeroed, empty state shown, and notice displayed
  await app.waitFor("id:usage-items-empty");
  await app.waitFor("id:usage-rec-empty");
  await app.waitFor("id:settings-skills-notice");
  expect(app.texts().join("\n")).toContain("已清空本机使用频次统计");
});
