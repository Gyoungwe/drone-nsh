import { describe, expect, open, test } from "nsh/test";
import { createLocalEmbedSettingsRpcApi, type LocalEmbedModelId } from "../../client";
import {
  canUnloadLocalEmbed,
  containsForbiddenUiJargon,
  FORBIDDEN_UI_JARGON_RE,
  LOCAL_EMBED_MODELS,
  localEmbedT,
  nextMonotonicProgressPct,
  resolveLocalEmbedState,
  sanitizeLocalEmbedReason,
  sanitizeProgressPct,
  stripControlAndAnsiText,
} from "./local-embed-model";

const HARNESS = "../../../tests/harnesses/screens/settings/__local_embed_card_harness__.tsx";

const FORBIDDEN_TOKENS = [
  "nsh",
  "nshm",
  "stdio",
  "node",
  "onnx",
  "worker_threads",
  "sqlite",
  "pi-fastbrain",
  "__local__",
  "rrf",
];

function assertZeroJargon(text: string) {
  expect(FORBIDDEN_UI_JARGON_RE.test(text)).toBe(false);
  expect(containsForbiddenUiJargon(text)).toBe(false);
  for (const token of FORBIDDEN_TOKENS) {
    const re = new RegExp(`\\b${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i");
    expect(re.test(text)).toBe(false);
  }
}

describe("LocalEmbedCard pure model & zero-jargon guards", () => {
  test("all zh/en copy and model labels contain zero internal framework jargon", () => {
    for (const model of LOCAL_EMBED_MODELS) {
      assertZeroJargon(model.labelZh);
      assertZeroJargon(model.labelEn);
    }
    for (const lang of ["zh", "en"] as const) {
      for (const key of [
        "title",
        "subtitle",
        "loading",
        "badgeNotInstalled",
        "badgeInstalling",
        "badgeReadyIdle",
        "badgeRunning",
        "badgeError",
        "modelSelectLabel",
        "installBtn",
        "installingBtn",
        "retryBtn",
        "checkUpdateBtn",
        "checkingUpdateBtn",
        "unloadBtn",
        "unloadingBtn",
        "downloadingStage",
        "unloadedNotice",
        "updatedNotice",
        "installedNotice",
        "fallbackInstallError",
        "fallbackUpdateError",
        "fallbackUnloadError",
        "fallbackStatusError",
      ] as const) {
        assertZeroJargon(localEmbedT(key, lang));
      }
    }
  });

  test("sanitizeLocalEmbedReason strips paths, tokens, OSC/CSI ANSI, stacks and compound jargon", () => {
    const out1 = sanitizeLocalEmbedReason(
      new Error("\x1b[31mONNX worker_threads crash at /Users/bob/nsh/model.onnx\x1b[0m\n at foo (bar.js:1)"),
      "fallbackInstallError",
      "zh",
    );
    assertZeroJargon(out1);
    expect(out1).not.toContain("/Users/");
    expect(out1).not.toContain("\x1b");

    const shaOut = sanitizeLocalEmbedReason("sha256-mismatch", "fallbackInstallError", "zh");
    expect(shaOut).toContain("校验未通过");
    assertZeroJargon(shaOut);

    const tokenOut = sanitizeLocalEmbedReason(
      "HTTP 401 Authorization: Bearer hf_secretToken1234567890 sk-live-secret123456",
      "fallbackInstallError",
      "zh",
    );
    expect(tokenOut).not.toContain("hf_secret");
    expect(tokenOut).not.toContain("sk-live");
    expect(tokenOut).not.toContain("Bearer");

    const oscPathJargon = sanitizeLocalEmbedReason(
      "\x1b]8;;https://evil.test\x07\x9b31monnxruntime sqlite3 ~/secret/model.bin /Volumes/Lab/a.bin",
      "fallbackInstallError",
      "zh",
    );
    expect(oscPathJargon).not.toContain("evil.test");
    expect(oscPathJargon).not.toContain("onnxruntime");
    expect(oscPathJargon).not.toContain("sqlite3");
    expect(oscPathJargon).not.toContain("/Volumes/");
    assertZeroJargon(oscPathJargon);

    // CF-2: spaced/colon/relative/tilde paths, short tokens, non-HTTP userinfo, camelCase jargon, JSC/Python stacks, unclosed CSI
    const fallback = localEmbedT("fallbackInstallError", "zh");
    for (const bad of [
      "err1:/Users/alice/secret/model.bin",
      "dir):/Volumes/SecretLab/model.bin",
      "failed: ../../Users/alice/.ssh/id_rsa",
      "Cannot read /Users/alice/Library/Application Support/SecretProject/key.bin",
      "Cannot read C:\\Users\\Alice Smith\\SecretLab\\model.bin",
      "Read error on /Volumes/My Passport/Confidential/data.bin",
      "Read error on ~\\AppData\\Local\\secret\\token.txt",
      "Read error on file:/etc/passwd and ./local/secret.key",
      "Token hf_abc_secret_1234567890 rejected",
      "Invalid key sk-secret12345",
      "Invalid token ghp_secret123456",
      "Proxy error socks5://alice:SuperSecret@10.0.0.1:1080",
      "Connect failed wss://secretUserToken@internal.host/ws",
      "Cannot open \\\\?\\C:\\Users\\Alice\\secret\\model.bin",
      "Cannot open \\\\?\\UNC\\fileserver\\SecretShare\\a.bin",
      "Cannot open \\\\.\\pipe\\local-embed",
      "nshHost nshmWorker rrfScore nodejsRuntime onnxRuntime sqliteDb piFastbrain workerThreads",
    ]) {
      expect(sanitizeLocalEmbedReason(bad, "fallbackInstallError", "zh")).toBe(fallback);
    }
    expect(sanitizeLocalEmbedReason("Load failed\nloadModel@app.bundle.js:142:19\n@[native code]", "fallbackInstallError", "zh")).toBe("Load failed");
    const pyOut = sanitizeLocalEmbedReason('Traceback (most recent call last):\n  File "worker.py", line 10, in run\n    secret_key = load(cfg)\nRuntimeError: boom', "fallbackInstallError", "zh");
    expect(pyOut).not.toContain("secret_key");
    expect(stripControlAndAnsiText("\x1b[31;1")).toBe("");
    expect(stripControlAndAnsiText("\x9b31;1")).toBe("");

    // CF-3: 120 KB adversarial input stays strictly linear (< 50 ms)
    const t0 = performance.now();
    const redosOut = sanitizeLocalEmbedReason("Error: " + "at f(1: ".repeat(15_000), "fallbackInstallError", "zh");
    expect(performance.now() - t0).toBeLessThan(50);
    expect(redosOut.length).toBeLessThanOrEqual(160);
  });

  test("localEmbed RPC client enforces strict plain-object allowlist and monotonic progress clamps NaN/bounds", async () => {
    const calls: Array<{ method: string; args: readonly unknown[] }> = [];
    const api = createLocalEmbedSettingsRpcApi(async (method, args) => {
      calls.push({ method, args });
      return {} as never;
    });
    await api.localEmbedInstall({ modelId: "bge-small-zh-v1.5" });
    expect(calls[0]).toEqual({
      method: "settings.localEmbedInstall",
      args: [{ modelId: "bge-small-zh-v1.5" }],
    });
    for (const bad of ["https://evil.test/model.bin", "../../etc/passwd", "__proto__", "unknown-model"]) {
      expect(() => api.localEmbedInstall({ modelId: bad as LocalEmbedModelId })).toThrow();
      expect(() => api.localEmbedUpdate({ modelId: bad as LocalEmbedModelId })).toThrow();
    }
    // CF-1: reject unknown keys, own __proto__, non-plain instances, null, Symbols, extra args
    const sym = Symbol("extra");
    for (const badOpt of [
      { modelId: "multilingual-e5-small", downloadUrl: "https://evil.test/payload.onnx" },
      { url: "https://evil.test/payload.onnx" },
      JSON.parse('{"__proto__":{"polluted":true}}'),
      new URL("https://evil.test/model.onnx"),
      Object.create(null),
      { [sym]: "x" },
      null,
    ]) {
      expect(() => api.localEmbedInstall(badOpt as never)).toThrow();
      expect(() => api.localEmbedUpdate(badOpt as never)).toThrow();
    }
    expect(() => (api.localEmbedInstall as (...a: unknown[]) => unknown)({ modelId: "multilingual-e5-small" }, "extra")).toThrow();
    expect(() => (api.localEmbedStatus as (...a: unknown[]) => unknown)("extra")).toThrow();
    expect(() => (api.localEmbedUnload as (...a: unknown[]) => unknown)("extra")).toThrow();

    expect(sanitizeProgressPct(Number.NaN)).toBeNull();
    expect(sanitizeProgressPct(Number.POSITIVE_INFINITY)).toBeNull();
    expect(sanitizeProgressPct(-12)).toBe(0);
    expect(sanitizeProgressPct(145)).toBe(100);
    expect(nextMonotonicProgressPct(Number.NaN, 42)).toBe(42);
    expect(nextMonotonicProgressPct(18, 42)).toBe(42);
    expect(nextMonotonicProgressPct(88.4, 42)).toBe(88);
  });

  test("resolveLocalEmbedState and canUnloadLocalEmbed track idle vs running accurately", () => {
    const idleSnap = {
      provider: "local" as const,
      modelId: "multilingual-e5-small",
      dimension: 384,
      installed: true,
      downloading: false,
      state: "ready-idle" as const,
      degradedToLexical: false,
      embedTimeoutCount: 0,
      embedTimeoutRate: 0,
      cacheHitCount: 0,
      inFlightDedupCount: 0,
      workerPid: null,
    };
    expect(resolveLocalEmbedState(idleSnap)).toBe("ready-idle");
    expect(canUnloadLocalEmbed(idleSnap)).toBe(false);

    const runningSnap = { ...idleSnap, state: "running" as const, workerPid: 999 };
    expect(resolveLocalEmbedState(runningSnap)).toBe("running");
    expect(canUnloadLocalEmbed(runningSnap)).toBe(true);
  });
});

describe("LocalEmbedCard UI state machine", () => {
  test("not-installed -> one-click install (re-entry locked) -> local_embed_progress -> running -> unload -> ready-idle", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 760,
      host: { params: { mode: "lifecycle", language: "zh" } },
    });
    await app.waitFor("id:settings-local-embed-card");
    await app.waitFor("id:local-embed-install-btn");
    expect(app.texts().join("\n")).toContain("本地语义检索模型");
    expect(app.texts().join("\n")).toContain("未下载");
    assertZeroJargon(app.texts().join("\n"));

    // Select Chinese enhanced model and trigger install; re-entry lock disables button & keeps call count at 1.
    await app.press("id:local-embed-model-bge-small-zh-v1.5");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-progress");
    let secondPressRejected = false;
    try {
      await app.press("id:local-embed-install-btn");
    } catch {
      secondPressRejected = true;
    }
    expect(secondPressRejected).toBe(true);
    expect(app.texts().join("\n")).toContain("install:1");

    // Stream progress event -> 42%; NaN and regressive 18% events never show NaN or move backwards.
    await app.press("id:harness-emit-42");
    await app.waitFor("id:local-embed-progress-pct");
    expect(app.texts().join("\n")).toContain("42%");
    expect(app.texts().join("\n")).toContain("下载中");
    await app.press("id:harness-emit-bad-progress");
    await app.wait(20);
    const afterBad = app.texts().join("\n");
    expect(afterBad).toContain("42%");
    expect(afterBad).not.toContain("NaN");
    expect(afterBad).not.toContain("18%");

    // Finish install -> running state with active unload button.
    await app.press("id:harness-finish-install");
    await app.waitFor("id:local-embed-unload-btn");
    expect(app.texts().join("\n")).toContain("已就绪（常驻）");
    assertZeroJargon(app.texts().join("\n"));

    // Release memory -> ready-idle; button becomes disabled when idle and unload stays at 1.
    await app.press("id:local-embed-unload-btn");
    await app.waitFor("id:local-embed-notice");
    expect(app.texts().join("\n")).toContain("已就绪（待命省内存）");
    expect(app.texts().join("\n")).toContain("unload:1");
    let idleUnloadRejected = false;
    try {
      await app.press("id:local-embed-unload-btn");
    } catch {
      idleUnloadRejected = true;
    }
    expect(idleUnloadRejected).toBe(true);
    expect(app.texts().join("\n")).toContain("unload:1");
    assertZeroJargon(app.texts().join("\n"));
  });

  test("failure shows sanitized InlineBanner without leaking paths/jargon and succeeds on retry", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 760,
      host: { params: { mode: "failure-retry", language: "zh" } },
    });
    await app.waitFor("id:local-embed-install-btn");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-error");

    const errorViewText = app.texts().join("\n");
    expect(errorViewText).toContain("校验未通过");
    expect(errorViewText).not.toContain("/Users/alice");
    assertZeroJargon(errorViewText);

    // Retry succeeds -> transitions to ready-idle.
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-notice");
    expect(app.texts().join("\n")).toContain("已就绪（待命省内存）");
    expect(app.texts().join("\n")).toContain("install:2");
  });

  test("old host returning METHOD_NOT_FOUND silently hides card without red error", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 400,
      host: { params: { mode: "method-not-found", language: "zh" } },
    });
    await app.waitFor("id:local-embed-harness-root");
    await app.wait(40);
    expect(app.shows("id:settings-local-embed-card")).toBe(false);
    expect(app.shows("id:local-embed-error")).toBe(false);
  });

  test("unavailable install snapshot shows sanitized error banner instead of false success notice", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 760,
      host: { params: { mode: "unavailable-install", language: "zh" } },
    });
    await app.waitFor("id:local-embed-install-btn");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-error");
    expect(app.shows("id:local-embed-notice")).toBe(false);
    expect(app.texts().join("\n")).toContain("暂不可用");
    assertZeroJargon(app.texts().join("\n"));
  });

  test("mid-download failure clears installing deadlock and update resets progress from 100% to 10%", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 760,
      host: { params: { mode: "mid-download-fail-and-update", language: "zh" } },
    });
    await app.waitFor("id:local-embed-install-btn");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-progress-pct");
    expect(app.texts().join("\n")).toContain("42%");

    // Fail mid-download -> must clear installing deadlock so retry button works immediately.
    await app.press("id:harness-fail-install");
    await app.waitFor("id:local-embed-error");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-update-btn");
    expect(app.texts().join("\n")).toContain("install:2");

    // Trigger update from ready-idle (previous progress 100%) -> progress resets to 10%.
    await app.press("id:local-embed-update-btn");
    await app.waitFor("id:local-embed-progress-pct");
    expect(app.texts().join("\n")).toContain("10%");
    expect(app.texts().join("\n")).not.toContain("100%");
    await app.press("id:harness-finish-update");
    await app.waitFor("id:local-embed-notice");
    expect(app.texts().join("\n")).toContain("已就绪（常驻）");
  });

  test("active local_embed_progress event clears stale error banner", async () => {
    const app = await open(HARNESS, {
      width: 820,
      height: 760,
      host: { params: { mode: "failure-retry", language: "zh" } },
    });
    await app.waitFor("id:local-embed-install-btn");
    await app.press("id:local-embed-install-btn");
    await app.waitFor("id:local-embed-error");
    expect(app.shows("id:local-embed-error")).toBe(true);

    // Receiving an active error-free installing progress event clears the stale error banner.
    await app.press("id:harness-emit-42");
    await app.waitFor("id:local-embed-progress-pct");
    expect(app.shows("id:local-embed-error")).toBe(false);
    expect(app.texts().join("\n")).toContain("42%");
    expect(app.texts().join("\n")).toContain("下载中");
  });
});
