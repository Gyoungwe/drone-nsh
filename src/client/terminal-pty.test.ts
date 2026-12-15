import { describe, expect, test } from "nsh/test";
import { createTerminalSession, type NativeTerminalPty } from "./terminal-pty";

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
});
