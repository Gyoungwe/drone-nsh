import { describe, expect, open, test } from "nsh/test";
import { openDroneLogsDir } from "./DroneAppMainStage";
import { sanitizeRestartLabel } from "./InterruptedRestartBanner";

const HARNESS = "../../tests/harnesses/app/__w4a_restart_banner_harness__.tsx";

describe("W4-A InterruptedRestartBanner and startup Open Logs", () => {
  test("sanitizeRestartLabel strips ANSI/control/bidi chars, non-strings, and absolute paths", () => {
    expect(sanitizeRestartLabel("RNA\u0007\u202e 分析", "fallback")).toBe("RNA 分析");
    expect(sanitizeRestartLabel("\u001b[31mDESeq2\u001b[0m", "fallback")).toBe("DESeq2");
    expect(sanitizeRestartLabel("\u001b]0;spoof\u0007RNA", "fallback")).toBe("RNA");
    expect(sanitizeRestartLabel(12345, "fallback")).toBe("fallback");
    expect(sanitizeRestartLabel({ bad: true }, "fallback")).toBe("fallback");
    expect(sanitizeRestartLabel("/Users/alice/secret-lab/deseq2.R", "fallback")).toBe("deseq2.R");
    expect(sanitizeRestartLabel("检查 /home/bob/cohort/run.py", "fallback")).toBe("检查 run.py");
    expect(sanitizeRestartLabel("\\\\?\\C:\\Users\\alice\\lab\\plot.png", "fallback")).toBe("plot.png");
    expect(sanitizeRestartLabel("/Users/alice/research/rna-seq", "fallback", true)).toBe("rna-seq");
    expect(sanitizeRestartLabel("C:\\Users\\alice\\lab-project", "fallback", true)).toBe("lab-project");
    expect(sanitizeRestartLabel("   ", "默认")).toBe("默认");
  });

  test("shows interrupted sessions (max 5 + overflow), jumps on click, and clears on dismiss", async () => {
    const app = await open(HARNESS, {
      width: 960,
      height: 640,
      platform: "macos",
      host: { params: { mode: "six", lang: "zh" } },
    });
    await app.waitFor("id:interrupted-restart-banner");

    const text = app.texts().join("\n");
    expect(text).toContain("上次重启前有 6 个研究会话正在运行");
    expect(text).toContain("DESeq2 差异分析");
    expect(text).toContain("rna-seq");
    expect(text).not.toContain("/Users/alice");
    expect(text).toContain("等 1 个会话");

    await app.press("id:interrupted-restart-session-s1");
    await app.waitUntil(() => app.texts("id:w4a-events").join("").includes("opened=s1|cleared=0"));

    await app.press("id:interrupted-restart-dismiss");
    await app.waitUntil(() => app.texts("id:w4a-events").join("").includes("cleared=1"));
    expect(app.shows("id:interrupted-restart-banner")).toBe(false);
  });

  test("auto-clears snapshot when the last interrupted session is resumed", async () => {
    const app = await open(HARNESS, {
      width: 960,
      height: 640,
      platform: "macos",
      host: { params: { mode: "single", lang: "en" } },
    });
    await app.waitFor("id:interrupted-restart-banner");
    expect(app.texts().join("\n")).toContain("1 research session was running before restart");

    await app.press("id:interrupted-restart-session-only-1");
    await app.waitUntil(() => app.texts("id:w4a-events").join("").includes("opened=only-1|cleared=1"));
    expect(app.shows("id:interrupted-restart-banner")).toBe(false);
  });

  test("stays silent on null snapshot, empty sessions, or legacy host RPC errors", async () => {
    for (const mode of ["null", "empty", "reject", "legacy"]) {
      const app = await open(HARNESS, {
        width: 960,
        height: 640,
        platform: "macos",
        host: { params: { mode, lang: "zh" } },
      });
      await app.waitFor("id:w4a-events");
      expect(app.shows("id:interrupted-restart-banner")).toBe(false);
    }
  });

  test("backend-unavailable banner exposes Open Logs action and degrades gracefully on failure", async () => {
    const app = await open(HARNESS, {
      width: 960,
      height: 640,
      platform: "macos",
      host: { params: { mode: "logs-fail", lang: "zh" } },
    });
    await app.waitFor("id:backend-open-logs");
    expect(app.texts().join("\n")).toContain("打开日志");

    await app.press("id:backend-open-logs");
    await app.waitUntil(() => app.texts("id:w4a-events").join("").includes("openLogs=1"));

    expect(await openDroneLogsDir({})).toBe(false);
    expect(
      await openDroneLogsDir({
        openLogsDir: async () => {
          throw new Error("denied");
        },
      }),
    ).toBe(false);
    expect(await openDroneLogsDir({ openLogsDir: async () => true })).toBe(true);
  });
});
