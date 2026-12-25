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

  test("sanitizeRecallUnavailableReason strips ANSI/OSC/C1, tokens, paths, jargon and enforces length cap", () => {
    const clean = sanitizeRecallUnavailableReason("\x1b[31m模型下载中断\x1b[0m\r\n\t\x00\x7f\x9b32m请稍后重试", true);
    expect(clean).toBe("模型下载中断 请稍后重试");
    expect(clean).not.toContain("\x1b");
    expect(clean).not.toContain("\x00");

    const oscStripped = sanitizeRecallUnavailableReason("\x1b]8;;https://evil.test\x07服务繁忙\x1b]8;;\x07", true);
    expect(oscStripped).toBe("服务繁忙");

    expect(sanitizeRecallUnavailableReason("ONNX worker_threads nsh error", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("onnxruntime sqlite3 failed", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("Bearer hf_secretToken1234567890", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("https://user:pass@host/model?token=abc", true)).toBeUndefined();

    const longInput = "a".repeat(300);
    const decodedLong = decodeContextRecallSummary({
      degradedToLexical: true,
      embeddingUnavailableReason: longInput,
    });
    expect(decodedLong?.embeddingUnavailableReason?.length).toBe(160);
    expect(sanitizeRecallUnavailableReason(longInput, true)?.length).toBe(160);

    const nonBool = resolveRecallDegradation([], {
      degradedToLexical: "true" as unknown as boolean,
      embeddingUnavailableReason: "not-installed",
    });
    expect(nonBool.degradedToLexical).toBe(false);

    // CF-2: sanitize BEFORE 160-char truncation so split tokens/userinfo never leak prefixes
    const truncatedToken = decodeContextRecallSummary({
      degradedToLexical: true,
      embeddingUnavailableReason: "Auth " + "a".repeat(142) + " ghp_SECRET123456789012345",
    });
    expect(truncatedToken?.embeddingUnavailableReason).toBeUndefined();
    expect(resolveRecallDegradation([], truncatedToken, true).reason).toBeUndefined();

    const truncatedProxy = decodeContextRecallSummary({
      degradedToLexical: true,
      embeddingUnavailableReason: "Proxy " + "a".repeat(130) + " socks5://admin:SuperSecretPass@internal.host",
    });
    expect(truncatedProxy?.embeddingUnavailableReason).toBeUndefined();

    expect(sanitizeRecallUnavailableReason("nshHost rrfScore nodejsRuntime workerThreads", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("Cannot read /Users/alice/Application Support/a.bin", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("Proxy error socks5://proxySecretToken@10.0.0.1:1080", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("Cannot open \\\\?\\UNC\\fileserver\\SecretShare\\a.bin", true)).toBeUndefined();
    expect(sanitizeRecallUnavailableReason("\x1b[31;1", true)).toBeUndefined();

    // CF-3: 120 KB ReDoS input completes in < 50 ms
    const t0 = performance.now();
    sanitizeRecallUnavailableReason("Error: " + "at f(1: ".repeat(15_000), true);
    expect(performance.now() - t0).toBeLessThan(50);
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
