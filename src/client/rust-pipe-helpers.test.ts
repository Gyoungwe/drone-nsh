import { describe, expect, test } from "nsh/test";
import { createHostPipeTransport, resolveInvokeTimeoutMs, type NativeHostPipe } from "./rust-pipe-helpers";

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
});
