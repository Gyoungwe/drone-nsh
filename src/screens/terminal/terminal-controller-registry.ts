import { normalizeScopePath } from "../../app/job-project-scope";
import type { TerminalTabController } from "./terminal-tab-controller";

/** Default LRU cap for scoped terminal controllers to avoid leaking PTYs over long sessions. */
export const DEFAULT_MAX_SCOPED_TERMINALS = 12;

export interface TerminalScopeTarget {
  readonly sessionId?: string | null;
  readonly projectCwd?: string | null;
}

export interface TerminalControllerRegistryOptions {
  /** Maximum number of live controllers kept in memory (oldest unpinned evicted first). */
  readonly maxControllers?: number;
}

/**
 * Derive a deterministic controller bucket key for a terminal panel:
 * - Main docked `"terminal"` panel follows the active `sessionId` first, then normalized `projectCwd`.
 * - Split-off panes (`"terminal:<n>"`) keep their own pane key unless explicitly opted in.
 */
export function buildScopedTerminalKey(panelKey: string, scope: TerminalScopeTarget = {}): string {
  const sid = scope.sessionId?.trim();
  if (sid) return `${panelKey}::session:${sid}`;
  const rawCwd = scope.projectCwd?.trim() ?? "";
  if (rawCwd && rawCwd !== "~") {
    const norm = normalizeScopePath(rawCwd) || rawCwd.replace(/[\\/]+$/, "");
    if (norm) return `${panelKey}::cwd:${norm}`;
  }
  return panelKey;
}

/**
 * App-level PTY controller registry (Item #519, Orca #68808 / #70159; I582-F2 session scoping).
 *
 * Terminal controllers outlive the `<EmbeddedTerminalPanel>` view that renders them, so switching
 * main sessions or moving the terminal panel between windows only detaches/re-attaches the native
 * `<Terminal>` view (output replayed from the controller's ring buffer) and never kills the PTY.
 * PTYs are closed on LRU eviction (beyond `maxControllers`), explicit close (`release` / `releasePanel`),
 * session removal (`disposeSession`), or app exit (`disposeAll`).
 */
export interface TerminalControllerRegistry {
  /** Reuse the live controller for `key` (bumping LRU order), or create one with `factory`. */
  acquire(key: string, factory: () => TerminalTabController): { controller: TerminalTabController; created: boolean };
  get(key: string): TerminalTabController | null;
  /** Record which scoped controller bucket is currently displayed by `panelKey` (pinning it against LRU eviction). */
  setActiveKey(panelKey: string, controllerKey: string | null): void;
  /** Return the active scoped controller key for `panelKey`, falling back to `panelKey`. */
  resolveActiveKey(panelKey: string): string;
  /** `"detach"` keeps PTYs running (view moved/remounted); `"dispose"` closes every PTY of `key`. */
  release(key: string, mode: "detach" | "dispose"): void;
  /** Release `panelKey` and every scoped bucket owned by it (`${panelKey}::*`). */
  releasePanel(panelKey: string, mode: "detach" | "dispose"): void;
  /** Dispose every controller bucket scoped to `sessionId` (session closed/deleted). */
  disposeSession(sessionId: string): number;
  /** Close oldest unpinned controllers until `size() <= maxControllers`. Returns evicted keys. */
  prune(maxControllers?: number): string[];
  /** Close every PTY of every controller (app exit): zero orphan processes. */
  disposeAll(): void;
  keys(): string[];
  size(): number;
}

export function createTerminalControllerRegistry(
  options: TerminalControllerRegistryOptions = {},
): TerminalControllerRegistry {
  const maxLimit = options.maxControllers ?? DEFAULT_MAX_SCOPED_TERMINALS;
  const controllers = new Map<string, TerminalTabController>();
  const activeByPanel = new Map<string, string>();

  const touchOrder = (key: string) => {
    const ctrl = controllers.get(key);
    if (!ctrl) return;
    controllers.delete(key);
    controllers.set(key, ctrl);
  };

  const isPinned = (key: string): boolean => {
    for (const active of activeByPanel.values()) {
      if (active === key) return true;
    }
    return false;
  };

  const release = (key: string, mode: "detach" | "dispose") => {
    const ctrl = controllers.get(key);
    if (!ctrl) return;
    if (mode === "detach") {
      ctrl.detachTerminalRef();
      return;
    }
    controllers.delete(key);
    for (const [panel, active] of [...activeByPanel.entries()]) {
      if (active === key) activeByPanel.delete(panel);
    }
    try {
      ctrl.disposeAll();
    } catch {
      /* a failing PTY close must not block the others */
    }
  };

  const prune = (limit = maxLimit, keepKey?: string): string[] => {
    if (!Number.isFinite(limit) || limit <= 0) return [];
    const evicted: string[] = [];
    for (const key of [...controllers.keys()]) {
      if (controllers.size <= limit) break;
      if (key === keepKey || isPinned(key)) continue;
      release(key, "dispose");
      evicted.push(key);
    }
    return evicted;
  };

  return {
    acquire(key, factory) {
      const existing = controllers.get(key);
      if (existing) {
        touchOrder(key);
        return { controller: existing, created: false };
      }
      const controller = factory();
      controllers.set(key, controller);
      prune(maxLimit, key);
      return { controller, created: true };
    },
    get(key) {
      const existing = controllers.get(key);
      if (!existing) return null;
      touchOrder(key);
      return existing;
    },
    setActiveKey(panelKey, controllerKey) {
      if (controllerKey === null) {
        activeByPanel.delete(panelKey);
        return;
      }
      activeByPanel.set(panelKey, controllerKey);
      touchOrder(controllerKey);
    },
    resolveActiveKey(panelKey) {
      const active = activeByPanel.get(panelKey);
      if (active && controllers.has(active)) return active;
      return panelKey;
    },
    release,
    releasePanel(panelKey, mode) {
      const prefix = `${panelKey}::`;
      const targets = [...controllers.keys()].filter((k) => k === panelKey || k.startsWith(prefix));
      if (mode === "dispose") activeByPanel.delete(panelKey);
      for (const k of targets) release(k, mode);
    },
    disposeSession(sessionId) {
      const sid = sessionId.trim();
      if (!sid) return 0;
      const suffix = `::session:${sid}`;
      const targets = [...controllers.keys()].filter((k) => k.endsWith(suffix));
      for (const k of targets) release(k, "dispose");
      return targets.length;
    },
    prune: (limit) => prune(limit),
    disposeAll() {
      activeByPanel.clear();
      for (const key of [...controllers.keys()]) release(key, "dispose");
    },
    keys: () => [...controllers.keys()],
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
