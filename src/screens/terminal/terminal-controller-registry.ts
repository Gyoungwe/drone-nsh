import type { TerminalTabController } from "./terminal-tab-controller";

/**
 * App-level PTY controller registry (Item #519, Orca #68808 / #70159).
 *
 * Terminal controllers outlive the `<EmbeddedTerminalPanel>` view that renders them, so moving the
 * terminal panel between the main window and a secondary window only detaches/re-attaches the native
 * `<Terminal>` view (output replayed from the controller's ring buffer) and never kills the PTY.
 * PTYs are closed only on an explicit close (`release(key, "dispose")`) or app exit (`disposeAll()`).
 */
export interface TerminalControllerRegistry {
  /** Reuse the live controller for `key`, or create one with `factory` (`created: true`). */
  acquire(key: string, factory: () => TerminalTabController): { controller: TerminalTabController; created: boolean };
  get(key: string): TerminalTabController | null;
  /** `"detach"` keeps PTYs running (view moved/remounted); `"dispose"` closes every PTY of `key`. */
  release(key: string, mode: "detach" | "dispose"): void;
  /** Close every PTY of every controller (app exit): zero orphan processes. */
  disposeAll(): void;
  size(): number;
}

export function createTerminalControllerRegistry(): TerminalControllerRegistry {
  const controllers = new Map<string, TerminalTabController>();

  const release = (key: string, mode: "detach" | "dispose") => {
    const ctrl = controllers.get(key);
    if (!ctrl) return;
    if (mode === "detach") {
      ctrl.detachTerminalRef();
      return;
    }
    controllers.delete(key);
    try {
      ctrl.disposeAll();
    } catch {
      /* a failing PTY close must not block the others */
    }
  };

  return {
    acquire(key, factory) {
      const existing = controllers.get(key);
      if (existing) return { controller: existing, created: false };
      const controller = factory();
      controllers.set(key, controller);
      return { controller, created: true };
    },
    get: (key) => controllers.get(key) ?? null,
    release,
    disposeAll() {
      for (const key of [...controllers.keys()]) release(key, "dispose");
    },
    size: () => controllers.size,
  };
}

/** Output kept per tab for replay when the terminal view remounts in another window. */
export const TERMINAL_RING_BUFFER_BYTES = 65536;

/** Trim ring buffer to `maxChars` without splitting UTF-16 surrogate pairs or partial ANSI CSI/OSC sequences. */
export function trimTerminalRingBuffer(buf: string, maxChars = TERMINAL_RING_BUFFER_BYTES): string {
  if (buf.length <= maxChars) return buf;
  let start = buf.length - maxChars;
  const code = buf.charCodeAt(start);
  if (code >= 0xdc00 && code <= 0xdfff) start += 1;
  const prevEsc = buf.lastIndexOf("\x1B", start - 1);
  if (prevEsc >= 0 && start - prevEsc <= 64) {
    const seq = buf.slice(prevEsc, Math.min(buf.length, start + 64));
    const m = /^\x1B(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1B]*(?:\x07|\x1B\\)|[@-Z\\-_])/.exec(seq);
    if (m && prevEsc + m[0].length > start) start = prevEsc + m[0].length;
  }
  return buf.slice(start);
}

/** Process-wide singleton; `DroneApp` calls `terminalControllerRegistry.disposeAll()` on quit. */
export const terminalControllerRegistry: TerminalControllerRegistry = createTerminalControllerRegistry();
