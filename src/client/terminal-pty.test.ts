import { describe, expect, test } from "nsh/test";
import { createTerminalSession, spawnSshTerminal, type NativeTerminalPty } from "./terminal-pty";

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

describe("createTerminalSession (async TerminalPty)", () => {
  test("streams chunks in order, proxies write/resize/recentOutput, and fires onExit on passive EOF", async () => {
    const c1 = deferred<string>();
    const c2 = deferred<string>();
    const c3 = deferred<string>();
    const queue = [c1, c2, c3];
    const written: string[] = [];
    const resizes: Array<[number, number]> = [];
    let recent = "";

    const nativePty: NativeTerminalPty = {
      nextChunk: () => queue.shift()!.promise,
      write: (data) => {
        written.push(data);
      },
      resize: (cols, rows) => {
        resizes.push([cols, rows]);
      },
      recentOutput: (maxBytes) => recent.slice(-maxBytes),
      dispose: () => {},
    };

    const session = createTerminalSession(nativePty);
    const chunks: string[] = [];
    const exits: Array<string | undefined> = [];

    session.listen(
      (chunk) => chunks.push(chunk),
      (reason) => exits.push(reason),
    );
    session.write("ls -la\n");
    session.resize(120, 40);
    expect(written).toEqual(["ls -la\n"]);
    expect(resizes).toEqual([[120, 40]]);

    recent = "hello ";
    c1.resolve("hello ");
    await flushMicrotasks();
    recent += "world\r\n";
    c2.resolve("world\r\n");
    await flushMicrotasks();

    expect(chunks).toEqual(["hello ", "world\r\n"]);
    expect(session.recentOutput(1024)).toBe("hello world\r\n");
    expect(exits).toEqual([]);

    c3.reject(new Error("PTY closed"));
    await flushMicrotasks();
    expect(exits).toEqual(["PTY closed"]);
  });

  test("active close() is idempotent and suppresses spurious onExit while awaiting nextChunk()", async () => {
    const pending = deferred<string>();
    let closedCount = 0;
    let disposedCount = 0;

    const nativePty: NativeTerminalPty = {
      nextChunk: () => pending.promise,
      write: () => {},
      resize: () => {},
      recentOutput: () => "",
      close: () => {
        closedCount += 1;
        pending.reject(new Error("PTY closed"));
      },
      dispose: () => {
        disposedCount += 1;
      },
    };

    const session = createTerminalSession(nativePty);
    const chunks: string[] = [];
    const exits: Array<string | undefined> = [];

    session.listen(
      (chunk) => chunks.push(chunk),
      (reason) => exits.push(reason),
    );
    session.close();
    session.close();
    await flushMicrotasks();

    expect(closedCount).toBe(1);
    expect(disposedCount).toBe(1);
    expect(chunks).toEqual([]);
    expect(exits).toEqual([]);
  });

  test("duplicate listen() is ignored, throwing onData does not kill pump or fire spurious onExit, and recentOutput guards closed state", async () => {
    const c1 = deferred<string>();
    const c2 = deferred<string>();
    const c3 = deferred<string>();
    const queue = [c1, c2, c3];
    let nextChunkCalls = 0;
    let recentCalls = 0;
    let lastMaxBytes = -1;
    let disposed = false;

    const nativePty: NativeTerminalPty = {
      nextChunk: () => {
        nextChunkCalls += 1;
        return queue.shift()!.promise;
      },
      write: () => {},
      resize: () => {},
      recentOutput: (maxBytes) => {
        if (disposed) throw new Error("Instance has been disposed");
        recentCalls += 1;
        lastMaxBytes = maxBytes;
        return "ok";
      },
      close: () => {},
      dispose: () => {
        disposed = true;
      },
    };

    const session = createTerminalSession(nativePty);
    const received: string[] = [];
    const exits: Array<string | undefined> = [];

    session.listen(
      (chunk) => {
        received.push(chunk);
        if (chunk === "boom") throw new Error("UI render failed");
      },
      (reason) => exits.push(reason),
    );
    // Second listen() must be a no-op and not start a second pump.
    session.listen(
      () => received.push("duplicate"),
      () => exits.push("duplicate"),
    );
    expect(nextChunkCalls).toBe(1);

    c1.resolve("boom");
    await flushMicrotasks();
    // Pump must continue to nextChunk() after onData threw and NOT fire onExit.
    expect(exits).toEqual([]);
    expect(nextChunkCalls).toBe(2);

    c2.resolve("after-error");
    await flushMicrotasks();
    expect(received).toEqual(["boom", "after-error"]);
    expect(exits).toEqual([]);

    // Clamps invalid/negative/oversized maxBytes safely before hitting native u32.
    expect(session.recentOutput(-5)).toBe("ok");
    expect(lastMaxBytes).toBe(0);
    expect(session.recentOutput(999999)).toBe("ok");
    expect(lastMaxBytes).toBe(65536);
    expect(session.recentOutput(Number.NaN)).toBe("ok");
    expect(lastMaxBytes).toBe(0);

    // After close() + dispose(), recentOutput() must return "" instead of throwing on disposed instance.
    session.close();
    const callsBeforeClose = recentCalls;
    expect(session.recentOutput(1024)).toBe("");
    expect(recentCalls).toBe(callsBeforeClose);
    expect(exits).toEqual([]);
  });

  test("spawnSshTerminal rejects invalid port values before crossing FFI boundary", () => {
    for (const badPort of [-1, 65536, 22.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => spawnSshTerminal("localhost", badPort)).toThrow("Invalid SSH port");
    }
  });
});
