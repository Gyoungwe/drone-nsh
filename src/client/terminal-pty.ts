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

const MAX_RECENT_BYTES = 65536;
const MAX_U16 = 65535;

function clampU16(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(MAX_U16, Math.trunc(value)));
}

function clampRecentBytes(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(MAX_RECENT_BYTES, Math.trunc(value)));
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
            if (chunk) {
              try {
                onData(chunk);
              } catch {
                // Isolate consumer callback errors so the PTY pump stays alive and never fires a spurious onExit.
              }
            }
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
      nativePty.resize(clampU16(cols, 80), clampU16(rows, 24));
    },
    recentOutput(maxBytes = 16384) {
      if (closed) return "";
      return nativePty.recentOutput(clampRecentBytes(maxBytes));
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
  return createTerminalSession(
    TerminalPty.spawnShell(cwd, clampU16(cols, 80), clampU16(rows, 24)),
  );
}

export function spawnSshTerminal(
  target: string,
  port = 0,
  cwdHint = "",
  cols = 80,
  rows = 24,
): TerminalSession {
  if (!Number.isInteger(port) || port < 0 || port > MAX_U16) {
    throw new Error("Invalid SSH port");
  }
  return createTerminalSession(
    TerminalPty.spawnSsh(target, port, cwdHint, clampU16(cols, 80), clampU16(rows, 24)),
  );
}
