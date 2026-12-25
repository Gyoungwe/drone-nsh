import { describe, expect, open, test } from "nsh/test";
import {
  decodeContextRecallSummary,
  resolveRecallDegradation,
  sanitizeRecallUnavailableReason,
} from "./RecallDegradation";

const HARNESS = "../../../tests/harnesses/screens/conversation/__recall_degradation_harness__.tsx";

describe("PM-474 recall degradation decoding & sanitization", () => {
  test("decodeContextRecallSummary handles top-level, nested recallRerank, and legacy payloads", () => {
    const legacy = decodeContextRecallSummary({
      durableCount: 2,
      observationCount: 1,
      knowledgeCount: 0,
    });
    expect(legacy?.degradedToLexical).toBeUndefined();
    expect(legacy?.embeddingUnavailableReason).toBeUndefined();

    const nested = decodeContextRecallSummary({
      durableCount: 1,
      recallRerank: {
        degradedToLexical: true,
        embeddingUnavailableReason: "\x1b[33mnot-installed\x1b[0m\r\n",
      },
    });
    expect(nested?.recallRerank?.degradedToLexical).toBe(true);
    expect(nested?.recallRerank?.embeddingUnavailableReason).toBe("not-installed");

    const resolved = resolveRecallDegradation([], nested, true);
    expect(resolved.degradedToLexical).toBe(true);
    expect(resolved.reason).toContain("设置 → 本地模型");
  });

  test("sanitizeRecallUnavailableReason strips ANSI/control chars, paths, and internal jargon", () => {
    const clean = sanitizeRecallUnavailableReason("\x1b[31m模型下载中断\x1b[0m\r\n\t\x00请稍后重试", true);
    expect(clean).toBe("模型下载中断 请稍后重试");
    expect(clean).not.toContain("\x1b");
    expect(clean).not.toContain("\x00");

    const jargonOnly = sanitizeRecallUnavailableReason("ONNX worker_threads nsh error", true);
    expect(jargonOnly).toBeUndefined();
  });
});

describe("PM-474 recall degradation badge & notice UI", () => {
  test("degradedToLexical: true shows header badge and sanitized expanded reason", async () => {
    const app = await open(HARNESS, {
      width: 720,
      height: 420,
      host: { params: { mode: "degraded-with-reason", language: "zh", initialOpen: true } },
    });
    await app.waitFor("id:recall-degraded-badge-msg-pm474");
    await app.waitFor("id:recall-degraded-notice-msg-pm474");

    const joined = app.texts().join("\n");
    expect(joined).toContain("关键词检索");
    expect(joined).toContain("模型下载中断 请稍后重试");
    expect(joined).not.toContain("\x1b");
    expect(joined).not.toContain("\x00");
  });

  test("degradedToLexical: true without reason guides user to Settings -> Local Models", async () => {
    const app = await open(HARNESS, {
      width: 720,
      height: 420,
      host: { params: { mode: "degraded-default-guide", language: "zh", initialOpen: true } },
    });
    await app.waitFor("id:recall-degraded-badge-msg-pm474");
    await app.waitFor("id:recall-degraded-notice-msg-pm474");
    expect(app.texts().join("\n")).toContain("设置 → 本地模型");
  });

  test("normal hybrid recall (degradedToLexical: false) renders zero extra badge or notice", async () => {
    const app = await open(HARNESS, {
      width: 720,
      height: 420,
      host: { params: { mode: "hybrid-normal", language: "zh", initialOpen: true } },
    });
    await app.waitFor("id:msg-process-bar-msg-pm474");
    expect(app.shows("id:recall-degraded-badge-msg-pm474")).toBe(false);
    expect(app.shows("id:recall-degraded-notice-msg-pm474")).toBe(false);
  });

  test("legacy history payload without PM-474 fields renders cleanly with zero extra badge", async () => {
    const app = await open(HARNESS, {
      width: 720,
      height: 420,
      host: { params: { mode: "legacy-payload", language: "zh", initialOpen: true } },
    });
    await app.waitFor("id:msg-process-bar-msg-pm474");
    expect(app.shows("id:recall-degraded-badge-msg-pm474")).toBe(false);
    expect(app.shows("id:recall-degraded-notice-msg-pm474")).toBe(false);
  });
});
