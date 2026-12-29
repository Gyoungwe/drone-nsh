import { describe, expect, test } from "nsh/test";
import { RustPipeDriver } from "./rust-pipe-driver";
import {
  ABORT_INVOKE_TIMEOUT_MS,
  createHostPipeTransport,
  isPriorityControlMethod,
  renderPdfPagesAsync,
  resolveInvokeTimeoutMs,
  sendFrame,
  setPdfNativeForTest,
  type NativeHostPipe,
  type PdfNativeRenderer,
  type PriorityPipeTransport,
} from "./rust-pipe-helpers";
import type { PipeTransport } from "./types";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: Error) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe("createHostPipeTransport (async HostPipe)", () => {
  test("delivers batched frames in order and triggers onExit on passive EOF", async () => {
    const first = deferred<string[]>();
    const second = deferred<string[]>();
    const third = deferred<string[]>();
    const queue = [first, second, third];
    const written: string[] = [];
    let disposed = 0;

    const nativePipe: NativeHostPipe = {
      nextBatch: () => queue.shift()!.promise,
      write: (line) => { written.push(line); },
      dispose: () => { disposed += 1; },
    };

    const transport = createHostPipeTransport(nativePipe);
    const received: string[] = [];
    const exits: Array<string | undefined> = [];

    transport.listen(
      (line) => received.push(line),
      (reason) => exits.push(reason),
    );
    transport.write('{"type":"hello"}\n');
    expect(written).toEqual(['{"type":"hello"}\n']);

    first.resolve(["frame-1\n", "frame-2\n"]);
    await flushMicrotasks();
    expect(received).toEqual(["frame-1\n", "frame-2\n"]);
    expect(exits).toEqual([]);

    second.resolve(["frame-3\n"]);
    await flushMicrotasks();
    expect(received).toEqual(["frame-1\n", "frame-2\n", "frame-3\n"]);

    third.reject(new Error("Pipe closed"));
    await flushMicrotasks();
    expect(exits).toEqual(["Pipe closed"]);
    expect(disposed).toBe(0);
  });

  test("active close() disposes once and suppresses spurious onExit while awaiting nextBatch()", async () => {
    const pending = deferred<string[]>();
    let disposed = 0;

    const nativePipe: NativeHostPipe = {
      nextBatch: () => pending.promise,
      write: () => {},
      dispose: () => {
        disposed += 1;
        pending.reject(new Error("Host pipe closed"));
      },
    };

    const transport = createHostPipeTransport(nativePipe);
    const received: string[] = [];
    const exits: Array<string | undefined> = [];

    transport.listen(
      (line) => received.push(line),
      (reason) => exits.push(reason),
    );
    await flushMicrotasks();

    transport.close();
    transport.close();
    await flushMicrotasks();

    expect(disposed).toBe(1);
    expect(received).toEqual([]);
    expect(exits).toEqual([]);
  });

  test("active close() mid-batch stops delivering remaining frames in that batch", async () => {
    const first = deferred<string[]>();
    let disposed = 0;

    const nativePipe: NativeHostPipe = {
      nextBatch: () => first.promise,
      write: () => {},
      dispose: () => { disposed += 1; },
    };

    const transport = createHostPipeTransport(nativePipe);
    const received: string[] = [];
    const exits: Array<string | undefined> = [];

    transport.listen(
      (line) => {
        received.push(line);
        transport.close();
      },
      (reason) => exits.push(reason),
    );

    first.resolve(["frame-1\n", "frame-2\n"]);
    await flushMicrotasks();

    expect(received).toEqual(["frame-1\n"]);
    expect(disposed).toBe(1);
    expect(exits).toEqual([]);
  });

  test("duplicate listen() is idempotent and close() before listen() prevents polling", async () => {
    const pending = deferred<string[]>();
    let calls = 0;

    const nativePipe: NativeHostPipe = {
      nextBatch: () => {
        calls += 1;
        return pending.promise;
      },
      write: () => {},
      dispose: () => {},
    };

    const transport = createHostPipeTransport(nativePipe);
    transport.listen(() => {}, () => {});
    transport.listen(() => {}, () => {});
    await flushMicrotasks();
    expect(calls).toBe(1);
    transport.close();

    let closedCalls = 0;
    const closedTransport = createHostPipeTransport({
      nextBatch: () => {
        closedCalls += 1;
        return Promise.resolve([]);
      },
      write: () => {},
      dispose: () => {},
    });
    closedTransport.close();
    closedTransport.listen(() => {}, () => {});
    await flushMicrotasks();
    expect(closedCalls).toBe(0);
  });

  test("preserves string rejection reason, invokes onExit once, and avoids unhandled rejection when onExit throws", async () => {
    const exits: Array<string | undefined> = [];
    const transport = createHostPipeTransport({
      nextBatch: () => Promise.reject("Host write failed"),
      write: () => {},
      dispose: () => {},
    });

    transport.listen(
      () => {},
      (reason) => {
        exits.push(reason);
        throw new Error("boom inside onExit");
      },
    );
    await flushMicrotasks();

    expect(exits).toEqual(["Host write failed"]);
  });

  test("close() racing with a resolving nextBatch() drops the late batch without invoking onLine or onExit", async () => {
    const pending = deferred<string[]>();
    const received: string[] = [];
    const exits: Array<string | undefined> = [];

    const transport = createHostPipeTransport({
      nextBatch: () => pending.promise,
      write: () => {},
      dispose: () => {},
    });

    transport.listen(
      (line) => received.push(line),
      (reason) => exits.push(reason),
    );
    pending.resolve(["late-frame\n"]);
    transport.close();
    await flushMicrotasks();

    expect(received).toEqual([]);
    expect(exits).toEqual([]);
  });

  test("resolveInvokeTimeoutMs allocates >= 360_000ms for settings.authorizeProvider", () => {
    expect(resolveInvokeTimeoutMs("settings.authorizeProvider")).toBeGreaterThanOrEqual(360_000);
  });

  test("resolveInvokeTimeoutMs allocates 480_000ms for settings.localEmbedInstall and settings.localEmbedUpdate", () => {
    expect(resolveInvokeTimeoutMs("settings.localEmbedInstall")).toBe(480_000);
    expect(resolveInvokeTimeoutMs("settings.localEmbedUpdate")).toBe(480_000);
  });

  test("sessions.abort uses 5_000ms short timeout and routes control frames via writePriority", async () => {
    expect(ABORT_INVOKE_TIMEOUT_MS).toBe(5_000);
    expect(resolveInvokeTimeoutMs("sessions.abort")).toBe(5_000);
    expect(resolveInvokeTimeoutMs("sessions.abort", 30_000)).toBe(5_000);
    expect(resolveInvokeTimeoutMs("sessions.abort", 120)).toBe(120);
    expect(isPriorityControlMethod("sessions.abort")).toBe(true);
    expect(isPriorityControlMethod("ops.approveAction")).toBe(true);
    expect(isPriorityControlMethod("sessions.send")).toBe(false);

    const normalWrites: string[] = [];
    const priorityWrites: string[] = [];
    const transport = createHostPipeTransport({
      nextBatch: () => Promise.resolve([]),
      write: (line) => { normalWrites.push(line); },
      writePriority: (line) => { priorityWrites.push(line); },
      dispose: () => {},
    });

    sendFrame(transport, { type: "invoke", id: "1", method: "sessions.send", args: ["s1", "hi"] });
    sendFrame(transport, { type: "invoke", id: "2", method: "sessions.abort", args: ["s1"] });
    sendFrame(transport, { type: "invoke", id: "3", method: "ops.approveAction", args: ["req-1", "once"] });

    expect(normalWrites.length).toBe(1);
    expect(priorityWrites.length).toBe(2);
    expect(JSON.parse(priorityWrites[0]!).method).toBe("sessions.abort");
    expect(JSON.parse(priorityWrites[1]!).method).toBe("ops.approveAction");
    transport.close();

    // Also verify RustPipeDriver routes sessions.abort & ops.approveAction to writePriority on PriorityPipeTransport.
    let pushLine: ((line: string) => void) | undefined;
    const driverNormal: string[] = [];
    const driverPriority: string[] = [];
    const pipeFactory = (): PriorityPipeTransport => ({
      listen(onLine) { pushLine = onLine; },
      write(raw) {
        driverNormal.push(raw);
        const frame = JSON.parse(raw) as { type: string; id?: string };
        if (frame.type === "hello") {
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 91 })));
        } else if (frame.type === "invoke" && frame.id) {
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data: {} })));
        }
      },
      writePriority(raw) {
        driverPriority.push(raw);
        const frame = JSON.parse(raw) as { id?: string };
        if (frame.id) {
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data: undefined })));
        }
      },
      close() {},
    });

    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory });
    await driver.connect();
    try {
      await driver.sessions.abort("sess-urgent");
      await driver.ops.approveAction("perm-1", "once");
      await driver.sessions.list();
      expect(driverPriority.map((l) => JSON.parse(l).method)).toEqual([
        "sessions.abort",
        "ops.approveAction",
      ]);
      expect(driverNormal.map((l) => JSON.parse(l).method ?? JSON.parse(l).type)).toEqual([
        "hello",
        "sessions.list",
      ]);
    } finally {
      driver.disconnect();
    }
  });

  test("RustPipeDriver passes 3-arg authorizeProvider, respondAuthPrompt, cancelAuthorize and propagates host errors", async () => {
    let pushLine: ((line: string) => void) | undefined;
    const invokes: Array<{ method: string; args: unknown[] }> = [];
    const pipeFactory = (): PipeTransport => ({
      listen(onLine) {
        pushLine = onLine;
      },
      write(raw) {
        const frame = JSON.parse(raw) as { type: string; id?: string; method?: string; args?: unknown[] };
        if (frame.type === "hello") {
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 77 })));
          return;
        }
        if (frame.type === "invoke" && frame.id && frame.method) {
          invokes.push({ method: frame.method, args: frame.args ?? [] });
          if (frame.method === "settings.respondAuthPrompt" && (frame.args?.[0] as { value?: string })?.value === "bad") {
            queueMicrotask(() =>
              pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: false, code: "INVALID_ARGS", error: "Bad callback" })),
            );
            return;
          }
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })));
        }
      },
      close() {},
    });

    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory });
    await driver.connect();
    try {
      await driver.settings.authorizeProvider!("antigravity", "oauth", { manualCallback: true, openBrowser: true });
      await driver.settings.authorizeProvider!("antigravity", "oauth", undefined);
      await driver.settings.respondAuthPrompt!({ provider: "antigravity", loginId: "l1", promptId: "p1", value: "code-1" });
      await driver.settings.cancelAuthorize!("antigravity");
      await driver.settings.cancelAuthorize!();

      expect(invokes).toEqual([
        { method: "settings.authorizeProvider", args: ["antigravity", "oauth", { manualCallback: true, openBrowser: true }] },
        { method: "settings.authorizeProvider", args: ["antigravity", "oauth"] },
        { method: "settings.respondAuthPrompt", args: [{ provider: "antigravity", loginId: "l1", promptId: "p1", value: "code-1" }] },
        { method: "settings.cancelAuthorize", args: ["antigravity"] },
        { method: "settings.cancelAuthorize", args: [] },
      ]);

      let caught: (Error & { code?: string }) | null = null;
      try {
        await driver.settings.respondAuthPrompt!({ provider: "antigravity", value: "bad" });
      } catch (err) {
        caught = err as Error & { code?: string };
      }
      expect(caught?.message).toBe("Bad callback");
      expect(caught?.code).toBe("INVALID_ARGS");
    } finally {
      driver.disconnect();
    }
  });
});

describe("renderPdfPagesAsync & RustPipeDriver async os.renderPdfPages", () => {
  const validArgs = [{
    format: "png",
    path: "/tmp/sample.pdf",
    outputDir: "/tmp/drone-pdf-test",
    dpi: 180,
    maxEdgePx: 1800,
    pages: [1, 2],
  }];

  test("uses renderStagedPageAsync when available and propagates rejection errors", async () => {
    const asyncCalls: number[] = [];
    let syncCalls = 0;
    const mockNative: PdfNativeRenderer = {
      renderStagedPage() {
        syncCalls += 1;
        throw new Error("sync should not be called");
      },
      async renderStagedPageAsync(_pdf, page, maxEdge, _dpi, outputDir) {
        asyncCalls.push(page);
        return JSON.stringify({
          ok: true,
          pageCount: 5,
          bytes: 1024 * page,
          width: maxEdge,
          height: 1200,
          path: `${outputDir}/page-${page}.png`,
        });
      },
    };

    const result = await renderPdfPagesAsync(validArgs, mockNative);
    expect(syncCalls).toBe(0);
    expect(asyncCalls).toEqual([1, 2]);
    expect(result.totalPages).toBe(5);
    expect(result.pages).toEqual([
      { page: 1, mimeType: "image/png", path: "/tmp/drone-pdf-test/page-1.png", width: 1800, height: 1200, bytes: 1024 },
      { page: 2, mimeType: "image/png", path: "/tmp/drone-pdf-test/page-2.png", width: 1800, height: 1200, bytes: 2048 },
    ]);

    const failingNative: PdfNativeRenderer = {
      renderStagedPage() { return ""; },
      async renderStagedPageAsync() { throw new Error("PDF rendering failed"); },
    };
    let errMsg = "";
    try {
      await renderPdfPagesAsync(validArgs, failingNative);
    } catch (err) {
      errMsg = err instanceof Error ? err.message : String(err);
    }
    expect(errMsg).toBe("PDF rendering failed");
  });

  test("falls back gracefully to sync renderStagedPage when renderStagedPageAsync is absent", async () => {
    const syncCalls: number[] = [];
    const legacyNative: PdfNativeRenderer = {
      renderStagedPage(_pdf, page, maxEdge, _dpi, outputDir) {
        syncCalls.push(page);
        return JSON.stringify({
          ok: true,
          pageCount: 3,
          bytes: 2048,
          width: maxEdge,
          height: 1000,
          path: `${outputDir}/page-${page}.png`,
        });
      },
    };

    const result = await renderPdfPagesAsync(validArgs, legacyNative);
    expect(syncCalls).toEqual([1, 2]);
    expect(result.totalPages).toBe(3);
    expect(result.pages.length).toBe(2);
  });

  test("rejects invalid arguments and enforces 4 MiB per-page and 12 MiB total byte limits", async () => {
    const dummyNative: PdfNativeRenderer = {
      renderStagedPage: () => "",
      renderStagedPageAsync: async () => "",
    };

    const invalidCases: unknown[][] = [
      [],
      [{ ...validArgs[0], format: "jpeg" }],
      [{ ...validArgs[0], pages: [] }],
      [{ ...validArgs[0], pages: [1, 2, 3, 4, 5] }],
      [{ ...validArgs[0], pages: [0] }],
      [{ ...validArgs[0], pages: [10001] }],
      [{ ...validArgs[0], pages: [1.5] }],
      [{ ...validArgs[0], maxEdgePx: 1800.5 }],
      [{ ...validArgs[0], dpi: Number.NaN }],
    ];
    for (const bad of invalidCases) {
      let failed = false;
      try {
        await renderPdfPagesAsync(bad, dummyNative);
      } catch (err) {
        failed = (err as Error).message === "Invalid PDF request";
      }
      expect(failed).toBe(true);
    }

    // > 4 MiB single page
    const overSingleNative: PdfNativeRenderer = {
      renderStagedPage: () => "",
      renderStagedPageAsync: async () => JSON.stringify({
        ok: true, pageCount: 1, bytes: 4 * 1024 * 1024 + 1, width: 1000, height: 1000, path: "/tmp/p1.png",
      }),
    };
    let singleErr = "";
    try {
      await renderPdfPagesAsync([{ ...validArgs[0], pages: [1] }], overSingleNative);
    } catch (err) {
      singleErr = (err as Error).message;
    }
    expect(singleErr).toBe("PDF output too large");

    // 4 pages × 3.5 MiB = 14 MiB > 12 MiB total
    const overTotalNative: PdfNativeRenderer = {
      renderStagedPage: () => "",
      renderStagedPageAsync: async (_pdf, page) => JSON.stringify({
        ok: true, pageCount: 4, bytes: 3_600_000, width: 1000, height: 1000, path: `/tmp/p${page}.png`,
      }),
    };
    let totalErr = "";
    try {
      await renderPdfPagesAsync([{ ...validArgs[0], pages: [1, 2, 3, 4] }], overTotalNative);
    } catch (err) {
      totalErr = (err as Error).message;
    }
    expect(totalErr).toBe("PDF output too large");
  });

  test("RustPipeDriver sends async host_call_result and silently drops stale results when pipe closes mid-flight", async () => {
    let pushLine: ((line: string) => void) | undefined;
    const sentFrames: Array<Record<string, unknown>> = [];
    let closed = false;
    const pipeFactory = (): PipeTransport => ({
      listen(onLine) {
        pushLine = onLine;
      },
      write(raw) {
        if (closed) throw new Error("Pipe already closed");
        const frame = JSON.parse(raw) as Record<string, unknown>;
        sentFrames.push(frame);
        if (frame.type === "hello") {
          queueMicrotask(() => pushLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 88 })));
        }
      },
      close() {
        closed = true;
      },
    });

    const firstRender = deferred<string>();
    const staleRender = deferred<string>();
    const failRender = deferred<string>();
    const queue = [firstRender, failRender, staleRender];

    setPdfNativeForTest({
      renderStagedPage: () => { throw new Error("unexpected sync"); },
      renderStagedPageAsync: () => queue.shift()!.promise,
    });

    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory });
    try {
      await driver.connect();

      // 1. Successful async host_call
      pushLine?.(JSON.stringify({
        type: "host_call",
        id: "hc-ok",
        method: "os.renderPdfPages",
        args: [{ ...validArgs[0], pages: [1] }],
      }));
      // 2. Failing async host_call
      pushLine?.(JSON.stringify({
        type: "host_call",
        id: "hc-fail",
        method: "os.renderPdfPages",
        args: [{ ...validArgs[0], pages: [2] }],
      }));

      firstRender.resolve(JSON.stringify({
        ok: true, pageCount: 4, bytes: 4096, width: 1200, height: 1600, path: "/tmp/drone-pdf-test/page-1.png",
      }));
      failRender.reject(new Error("boom"));
      await flushMicrotasks();

      const okFrame = sentFrames.find((f) => f.type === "host_call_result" && f.id === "hc-ok");
      expect(okFrame?.ok).toBe(true);
      expect((okFrame?.data as { totalPages?: number })?.totalPages).toBe(4);

      const errFrame = sentFrames.find((f) => f.type === "host_call_result" && f.id === "hc-fail");
      expect(errFrame).toEqual({
        type: "host_call_result",
        id: "hc-fail",
        ok: false,
        code: "PDF_RENDER_FAILED",
        error: "PDF rendering failed",
      });

      // 3. Pipe closes while render is still in flight: stale result must be dropped silently
      pushLine?.(JSON.stringify({
        type: "host_call",
        id: "hc-stale",
        method: "os.renderPdfPages",
        args: [{ ...validArgs[0], pages: [3] }],
      }));
      const countBeforeDisconnect = sentFrames.length;
      driver.disconnect();
      staleRender.resolve(JSON.stringify({
        ok: true, pageCount: 4, bytes: 2048, width: 1200, height: 1600, path: "/tmp/drone-pdf-test/page-3.png",
      }));
      await flushMicrotasks();

      expect(sentFrames.length).toBe(countBeforeDisconnect);
    } finally {
      driver.disconnect();
      setPdfNativeForTest();
    }
  });
});
