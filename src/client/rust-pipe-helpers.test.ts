import { describe, expect, test } from "nsh/test";
import { RustPipeDriver } from "./rust-pipe-driver";
import { createHostPipeTransport, resolveInvokeTimeoutMs, type NativeHostPipe } from "./rust-pipe-helpers";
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
