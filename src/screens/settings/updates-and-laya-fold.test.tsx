import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type DroneEvent, type PipeTransport } from "../../client";
import { PROTOCOL_VERSION } from "../../client/protocol.generated";

const HARNESS = "../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";

function createFakePipe() {
  let onLineCb: ((line: string) => void) | null = null;
  const sent: Record<string, unknown>[] = [];
  const transport: PipeTransport = {
    listen(onLine) {
      onLineCb = onLine;
    },
    write(text) {
      for (const line of text.split("\n").filter(Boolean)) {
        const frame = JSON.parse(line) as Record<string, unknown>;
        sent.push(frame);
        if (frame.type === "hello") {
          queueMicrotask(() =>
            onLineCb?.(
              JSON.stringify({
                type: "welcome",
                protocolVersion: PROTOCOL_VERSION,
                hostPid: 4242,
                currentSeq: 0,
              }),
            ),
          );
        } else if (frame.type === "invoke") {
          queueMicrotask(() =>
            onLineCb?.(
              JSON.stringify({
                type: "result",
                id: frame.id,
                ok: true,
                data: { echoMethod: frame.method, echoArgs: frame.args },
              }),
            ),
          );
        }
      }
    },
    close() {},
  };
  return {
    transport,
    sent,
    pushEvent(seq: number, event: DroneEvent) {
      onLineCb?.(JSON.stringify({ type: "event", seq, event }));
    },
  };
}

describe("AppUpdatesCard & TaskAssistance Laya 6-point fold", () => {
  test("AppUpdatesCard checks updates, applies signed hot update, and upgrades via Homebrew", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 920,
      platform: "macos",
      host: { params: { initialTab: "fastbrain" } },
    });

    await app.waitFor("id:settings-updates-card");
    await app.waitUntil(() => app.texts().join("\n").includes("v0.40.0"));
    expect(app.texts().join("\n")).toContain("Homebrew Cask");
    expect(app.shows("id:updates-check-btn")).toBe(true);
    expect(app.shows("id:updates-upgrade-brew-btn")).toBe(true);
    expect(app.shows("id:updates-apply-hot-btn")).toBe(false);

    // 1. Check for updates -> shows verified signature + v0.40.1 + hot update button
    await app.press("id:updates-check-btn");
    await app.waitFor("id:updates-check-details");
    await app.waitFor("id:updates-apply-hot-btn");
    const afterCheck = app.texts().join("\n");
    expect(afterCheck).toContain("v0.40.1");
    expect(afterCheck).toContain("签名已验证");

    // 2. Apply signed hot update -> switches to v0.40.1, shows auto-restart banner, then calls restartApp()
    await app.press("id:updates-apply-hot-btn");
    await app.waitFor("id:updates-hot-steps");
    await app.waitFor("id:updates-banner");
    const afterHot = app.texts().join("\n");
    expect(afterHot).toContain("热更新已就绪（v0.40.1），正在自动重启生效…");
    expect(afterHot).toContain("slot: slot-b");
    await app.waitUntil(() => app.texts().join("\n").includes("正在重启 Drone…"));

    // 3. Upgrade via Homebrew -> shows command output and success banner
    await app.press("id:updates-upgrade-brew-btn");
    await app.waitFor("id:updates-brew-output");
    const afterBrew = app.texts().join("\n");
    expect(afterBrew).toContain("brew upgrade --cask drone");
    expect(afterBrew).toContain("Homebrew 升级完成");
  });

  test("AppUpdatesCard switches to rolling channel, shows seq/commitSha/UI tags, and restarts app", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 920,
      platform: "macos",
      host: { params: { initialTab: "fastbrain", language: "zh" } },
    });

    await app.waitFor("id:updates-channel-rolling");
    expect(app.shows("id:updates-restart-btn")).toBe(false);

    // 1. Switch channel to rolling -> automatically triggers update check
    await app.press("id:updates-channel-rolling");
    await app.waitFor("id:updates-rolling-hint");
    await app.waitFor("id:updates-check-details");
    await app.waitFor("id:updates-apply-hot-btn");
    const afterSwitch = app.texts().join("\n");
    expect(afterSwitch).toContain("无需发大版，合入主干 2 分钟内即可热更 UI 与后端");
    expect(afterSwitch).toContain("主干热更 #42");
    expect(afterSwitch).toContain("a8f3c19");
    expect(afterSwitch).toContain("含 UI + 后端");

    // 2. Apply rolling hot update -> shows active seq/sha/UI tags, auto-restart banner & disabled restarting button
    await app.press("id:updates-apply-hot-btn");
    await app.waitFor("id:updates-restart-btn");
    await app.waitFor("id:updates-active-seq");
    await app.waitFor("id:updates-active-sha");
    await app.waitFor("id:updates-ui-fullstack-tag");
    const afterApply = app.texts().join("\n");
    expect(afterApply).toContain("热更 #42");
    expect(afterApply).toContain("a8f3c19");
    expect(afterApply).toContain("热更新已就绪（v0.40.0），正在自动重启生效…");
    expect(afterApply).toContain("正在重启…");
    let duplicatePressErr = "";
    try {
      await app.press("id:updates-restart-btn");
    } catch (err) {
      duplicatePressErr = String(err);
    }
    expect(duplicatePressErr).toContain("disabled");

    // 3. After short delay, updates.restartApp() is triggered automatically without manual click
    await app.waitUntil(() => app.texts().join("\n").includes("正在重启 Drone…"));
    expect(app.texts().join("\n")).toContain("正在重启 Drone…");
  });

  test("AppUpdatesCard renders Windows Portable label in both Chinese and English", async () => {
    const appZh = await open(HARNESS, {
      width: 1120,
      height: 920,
      platform: "macos",
      host: { params: { initialTab: "fastbrain", installMethod: "windows-portable", language: "zh" } },
    });
    await appZh.waitFor("id:updates-install-method");
    await appZh.waitUntil(() => appZh.texts().join("\n").includes("Windows 便携版"));
    expect(appZh.texts().join("\n")).toContain("Windows 便携版");

    const appEn = await open(HARNESS, {
      width: 1120,
      height: 920,
      platform: "macos",
      host: { params: { initialTab: "fastbrain", installMethod: "windows-portable", language: "en" } },
    });
    await appEn.waitFor("id:updates-install-method");
    await appEn.waitUntil(() => appEn.texts().join("\n").includes("Windows Portable"));
    expect(appEn.texts().join("\n")).toContain("Windows Portable");
  });

  test("TaskAssistance Laya 6-point fold is collapsed by default, toggles points/corpus, exports, and clears", async () => {
    const app = await open(HARNESS, {
      width: 1120,
      height: 960,
      platform: "macos",
      host: { params: { initialTab: "fastbrain" } },
    });

    await app.waitFor("id:fastbrain-advanced-fold-trigger");
    expect(app.shows("id:fastbrain-point-catalogClassify")).toBe(false);
    expect(app.texts().join("\n")).toContain("5/6 已启用");

    // Expand fold
    await app.press("id:fastbrain-advanced-fold-trigger");
    await app.waitFor("id:fastbrain-point-catalogClassify");
    await app.waitFor("id:fastbrain-point-memoryWriteGate");
    await app.waitFor("id:fastbrain-corpus-capture-switch");
    await app.waitFor("id:fastbrain-corpus-dir");
    await app.waitFor("id:fastbrain-corpus-stats");

    const expandedText = app.texts().join("\n");
    expect(expandedText).toContain("~/.pi/agent/drone/decision-corpus/");
    expect(expandedText).toContain("总条数 42");
    expect(expandedText).toContain("裁判标注 18");

    // Toggle 6th decision point on -> 6/6
    await app.press("id:fastbrain-point-memoryWriteGate");
    await app.waitUntil(() => app.texts().join("\n").includes("6/6 已启用"));

    // Export clean-open & all
    await app.press("id:fastbrain-export-clean-btn");
    await app.waitFor("id:fastbrain-advanced-banner");
    expect(app.texts().join("\n")).toContain("已导出 18 条（公开脱敏版）");

    await app.press("id:fastbrain-export-all-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("已导出 42 条（完整版）"));

    // Two-step clear corpus -> resets total to 0
    await app.press("id:fastbrain-clear-corpus-btn");
    await app.waitFor("id:fastbrain-clear-corpus-confirm-btn");
    await app.press("id:fastbrain-clear-corpus-confirm-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("总条数 0"));
    expect(app.texts().join("\n")).toContain("已清空 42 条本地脱敏语料");
  });

  test("RustPipeDriver invokes updates.* / fastBrain RPCs and forwards update_progress events", async () => {
    const fake = createFakePipe();
    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fake.transport });
    const received: DroneEvent[] = [];
    const unsub = driver.events.subscribe((ev) => received.push(ev));

    await driver.connect();
    await driver.updates.status();
    await driver.updates.check();
    await driver.updates.setUpdateChannel("rolling");
    await driver.updates.applyHotUpdate();
    await driver.updates.restartApp();
    await driver.updates.upgradeHomebrew();
    await driver.settings.setFastBrain!({ points: { turnRouting: false }, corpusCaptureEnabled: true });
    await driver.settings.exportFastBrainCorpus!({ mode: "clean-open" });
    await driver.settings.clearFastBrainCorpus!();

    fake.pushEvent(1, {
      type: "update_progress",
      stage: "verifying",
      percent: 72,
      message: "Verifying Ed25519 signature",
      version: "0.40.1",
    });

    const invokeFrames = fake.sent.filter((f) => f.type === "invoke");
    const methods = invokeFrames.map((f) => f.method);
    expect(methods).toEqual([
      "updates.status",
      "updates.check",
      "updates.setChannel",
      "updates.applyHotUpdate",
      "updates.restartApp",
      "updates.upgradeHomebrew",
      "settings.setFastBrain",
      "settings.exportFastBrainCorpus",
      "settings.clearFastBrainCorpus",
    ]);
    const setChannelFrame = invokeFrames.find((f) => f.method === "updates.setChannel");
    expect(setChannelFrame?.args).toEqual(["rolling"]);
    expect(received.some((e) => e.type === "update_progress" && e.stage === "verifying" && e.percent === 72)).toBe(true);

    unsub();
    driver.disconnect();
  });
});
