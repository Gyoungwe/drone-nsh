import { TerminalPty } from "drone-host-nshm";

export interface NativeTerminalPty {
  nextChunk(): Promise<string>;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  recentOutput(maxBytes: number): string;
  close?(): void;
  dispose(): void;
}

export interface TerminalSession {
  listen(onData: (chunk: string) => void, onExit?: (reason?: string) => void): void;
  write(data: string): void;
  resize(cols: number, rows: number): void;
  recentOutput(maxBytes?: number): string;
  close(): void;
}

export function createTerminalSession(nativePty: NativeTerminalPty): TerminalSession {
  let closed = false;
  let listening = false;
  let exited = false;

  return {
    listen(onData, onExit) {
      if (listening || closed) return;
      listening = true;
      void (async () => {
        try {
          while (!closed) {
            const chunk = await nativePty.nextChunk();
            if (closed) return;
            if (chunk) onData(chunk);
          }
        } catch (error) {
          if (!closed && !exited) {
            exited = true;
            const message =
              error instanceof Error && error.message
                ? error.message
                : typeof error === "string" && error
                  ? error
                  : "PTY closed";
            try {
              onExit?.(message);
            } catch {
              // Prevent unhandled rejection if onExit throws.
            }
          }
        }
      })();
    },
    write(data) {
      if (closed) return;
      nativePty.write(data);
    },
    resize(cols, rows) {
      if (closed) return;
      nativePty.resize(cols, rows);
    },
    recentOutput(maxBytes = 16384) {
      return nativePty.recentOutput(maxBytes);
    },
    close() {
      if (closed) return;
      closed = true;
      try {
        nativePty.close?.();
      } finally {
        nativePty.dispose();
      }
    },
  };
}

export function spawnLocalTerminal(cwd = "", cols = 80, rows = 24): TerminalSession {
  return createTerminalSession(TerminalPty.spawnShell(cwd, cols, rows));
}

export function spawnSshTerminal(
  target: string,
  port = 0,
  cwdHint = "",
  cols = 80,
  rows = 24,
): TerminalSession {
  return createTerminalSession(TerminalPty.spawnSsh(target, port, cwdHint, cols, rows));
}
