import { signal } from "nsh";
import type { TerminalRef } from "nsh/base";
import { stripAnsiCodes } from "../../app/wave2-linkage";
import { spawnLocalTerminal, spawnSshTerminal, type TerminalSession } from "../../client/terminal-pty";
import type { ComputeHost } from "../../client/types";
import { TERMINAL_RING_BUFFER_BYTES, trimTerminalRingBuffer } from "./terminal-controller-registry";

export interface EmbeddedTerminalTab {
  readonly id: string;
  readonly title: string;
  readonly kind: "local" | "ssh";
  readonly cwd?: string;
  readonly hostLabel?: string;
  readonly session: TerminalSession | null;
  readonly exited?: boolean;
  readonly error?: string | null;
  readonly fallbackNotice?: string | null;
  /** SSH host the tab connects to (a split pane reconnects to the same one). */
  readonly host?: ComputeHost;
  /** Optional owning main session id when opened from a session-scoped terminal pane. */
  readonly ownerSessionId?: string | null;
}

export interface OpenLocalTabMeta {
  readonly ownerSessionId?: string | null;
}

/** A live tab lifted out of one controller with its PTY and replay buffer, to be adopted by another. */
export interface TransferableTerminalTab {
  readonly tab: EmbeddedTerminalTab;
  readonly buffer: string;
}

export interface TerminalSpawnDeps {
  readonly spawnLocal?: (cwd: string, cols?: number, rows?: number) => TerminalSession;
  readonly spawnSsh?: (target: string, port?: number, cwdHint?: string, cols?: number, rows?: number) => TerminalSession;
}

export interface TerminalTabController {
  readonly tabs: () => EmbeddedTerminalTab[];
  readonly activeTabId: () => string | null;
  readonly activeTab: () => EmbeddedTerminalTab | null;
  openLocalTab(cwd?: string, meta?: OpenLocalTabMeta): EmbeddedTerminalTab;
  openSshTab(host: ComputeHost): EmbeddedTerminalTab;
  selectTab(id: string): void;
  closeTab(id: string): void;
  /** Close every tab but `id` (their PTYs end). */
  closeOtherTabs(id: string): void;
  /** Remove a tab without ending its PTY, so another pane's controller can `adoptTab` it. */
  extractTab(id: string): TransferableTerminalTab | null;
  /** Take over a tab (PTY output now flows here) and display it. */
  adoptTab(moved: TransferableTerminalTab): void;
  /** Attach a native view; a new ref gets the tab's ring buffer replayed (seamless cross-window remount). */
  attachTerminalRef(tabId: string, ref: TerminalRef | null): void;
  /** Detach views without touching PTYs: all tabs, one tab, or only when `ref` is still the attached one. */
  detachTerminalRef(tabId?: string, ref?: TerminalRef): void;
  readCleanRecentOutput(tabId?: string | null, maxBytes?: number): { title: string; output: string } | null;
  disposeAll(): void;
}

/**
 * Strictly parse `[user@]host[:port]` or `[user@][ipv6][:port]` into `{ target, port }`.
 * Rejects invalid ports up front and leaves malformed targets unstripped so Rust `validate_ssh_target` rejects them.
 */
export function parseSshHostAddress(raw: string): { readonly target: string; readonly port: number } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Invalid SSH target");
  const atIdx = trimmed.indexOf("@");
  const userPrefix = atIdx >= 0 ? trimmed.slice(0, atIdx + 1) : "";
  const hostPort = atIdx >= 0 ? trimmed.slice(atIdx + 1) : trimmed;

  // Bracketed IPv6: [::1] or [::1]:2222
  if (hostPort.startsWith("[")) {
    const closeIdx = hostPort.indexOf("]");
    if (closeIdx > 0 && closeIdx < hostPort.length - 1 && hostPort[closeIdx + 1] === ":") {
      const portStr = hostPort.slice(closeIdx + 2);
      if (!/^\d+$/.test(portStr)) throw new Error("Invalid SSH port");
      const port = Number.parseInt(portStr, 10);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid SSH port");
      return { target: `${userPrefix}${hostPort.slice(0, closeIdx + 1)}`, port };
    }
    return { target: trimmed, port: 0 };
  }

  // Hostname or IPv4 with single `:port` (raw IPv6 has multiple colons and stays untouched)
  const firstColon = hostPort.indexOf(":");
  const lastColon = hostPort.lastIndexOf(":");
  if (firstColon > 0 && firstColon === lastColon) {
    const portStr = hostPort.slice(firstColon + 1);
    if (!/^\d+$/.test(portStr)) throw new Error("Invalid SSH port");
    const port = Number.parseInt(portStr, 10);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid SSH port");
    return { target: `${userPrefix}${hostPort.slice(0, firstColon)}`, port };
  }

  return { target: trimmed, port: 0 };
}

const MISSING_DIR_RE = /working directory does not exist|no such file or directory|not a directory|cannot find the path/i;

function isMissingDirectoryError(message: string): boolean {
  return MISSING_DIR_RE.test(message);
}

interface TabSink {
  readonly onChunk: (chunk: string) => void;
  readonly onExit: (reason?: string | null) => void;
}

/** Where each live PTY's output goes (by globally unique tab id): moving a tab re-points its sink. */
const tabSinks = new Map<string, TabSink>();
let globalSeq = 0;

/** Deterministic multi-tab PTY lifecycle controller (zero orphan processes on close/unmount). */
export function createTerminalTabController(deps: TerminalSpawnDeps = {}): TerminalTabController {
  const spawnLocal = deps.spawnLocal ?? ((cwd, cols, rows) => spawnLocalTerminal(cwd, cols, rows));
  const spawnSsh = deps.spawnSsh ?? ((target, port, cwdHint, cols, rows) => spawnSshTerminal(target, port, cwdHint, cols, rows));
  const tabs = signal<EmbeddedTerminalTab[]>([]);
  const activeTabId = signal<string | null>(null);
  const refs = new Map<string, TerminalRef>();
  /** Per-tab ring buffer of recent output, replayed into every newly attached native view. */
  const pendingBuffers = new Map<string, string>();
  const sinkFor = (tabId: string): TabSink => ({
    onChunk: (chunk) => {
      pendingBuffers.set(tabId, trimTerminalRingBuffer((pendingBuffers.get(tabId) ?? "") + chunk, TERMINAL_RING_BUFFER_BYTES));
      refs.get(tabId)?.write(chunk);
    },
    onExit: (reason) => tabs.update((prev) => prev.map((t) => (t.id === tabId ? { ...t, exited: true, error: reason ?? null } : t))),
  });

  const wireSession = (tabId: string, session: TerminalSession) => {
    tabSinks.set(tabId, sinkFor(tabId));
    session.listen(
      (chunk) => tabSinks.get(tabId)?.onChunk(chunk),
      (reason) => tabSinks.get(tabId)?.onExit(reason),
    );
  };

  const openLocalTab = (cwd = "", meta?: OpenLocalTabMeta): EmbeddedTerminalTab => {
    const id = `term-local-${++globalSeq}`;
    let effectiveCwd = cwd;
    let session: TerminalSession | null = null;
    let error: string | null = null;
    let fallbackNotice: string | null = null;
    try {
      session = spawnLocal(cwd, 80, 24);
      wireSession(id, session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (cwd && isMissingDirectoryError(msg)) {
        try {
          session = spawnLocal("", 80, 24);
          wireSession(id, session);
          effectiveCwd = "";
          fallbackNotice = cwd;
        } catch (retryErr) {
          error = retryErr instanceof Error ? retryErr.message : String(retryErr);
        }
      } else {
        error = msg;
      }
    }
    const tail = effectiveCwd ? effectiveCwd.split(/[\\/]/).filter(Boolean).pop() || effectiveCwd : "shell";
    const tab: EmbeddedTerminalTab = {
      id,
      title: tail,
      kind: "local",
      cwd: effectiveCwd,
      session,
      error,
      fallbackNotice,
      ...(meta?.ownerSessionId !== undefined ? { ownerSessionId: meta.ownerSessionId } : {}),
    };
    tabs.update((prev) => [...prev, tab]);
    activeTabId.set(id);
    return tab;
  };

  const openSshTab = (host: ComputeHost): EmbeddedTerminalTab => {
    const id = `term-ssh-${++globalSeq}`;
    const label = host.label || host.address;
    let session: TerminalSession | null = null;
    let error: string | null = null;
    try {
      const parsed = parseSshHostAddress(host.address);
      session = spawnSsh(parsed.target, parsed.port, "", 80, 24);
      wireSession(id, session);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const tab: EmbeddedTerminalTab = { id, title: `ssh ${label}`, kind: "ssh", hostLabel: label, host, session, error };
    tabs.update((prev) => [...prev, tab]);
    activeTabId.set(id);
    return tab;
  };

  const forget = (id: string) => {
    refs.delete(id);
    pendingBuffers.delete(id);
    const next = tabs().filter((t) => t.id !== id);
    tabs.set(next);
    if (activeTabId() === id) activeTabId.set(next.at(-1)?.id ?? null);
  };

  const closeTab = (id: string) => {
    const target = tabs().find((t) => t.id === id);
    try { target?.session?.close(); } catch { /* ignore */ }
    tabSinks.delete(id);
    forget(id);
  };

  const extractTab = (id: string): TransferableTerminalTab | null => {
    const tab = tabs().find((t) => t.id === id);
    if (!tab) return null;
    const moved = { tab, buffer: pendingBuffers.get(id) ?? "" };
    forget(id);
    return moved;
  };

  const adoptTab = (moved: TransferableTerminalTab) => {
    const id = moved.tab.id;
    if (moved.buffer) pendingBuffers.set(id, moved.buffer);
    if (moved.tab.session) tabSinks.set(id, sinkFor(id));
    tabs.update((prev) => [...prev.filter((t) => t.id !== id), moved.tab]);
    activeTabId.set(id);
  };

  const attachTerminalRef = (tabId: string, ref: TerminalRef | null) => {
    if (!ref) { refs.delete(tabId); return; }
    if (refs.get(tabId) === ref) return;
    refs.set(tabId, ref);
    const buffered = pendingBuffers.get(tabId);
    if (buffered) ref.write(buffered);
  };

  const detachTerminalRef = (tabId?: string, ref?: TerminalRef) => {
    if (tabId === undefined) { refs.clear(); return; }
    if (ref === undefined || refs.get(tabId) === ref) refs.delete(tabId);
  };

  const activeTab = () => tabs().find((t) => t.id === activeTabId()) ?? tabs()[0] ?? null;

  const readCleanRecentOutput = (tabId?: string | null, maxBytes = 4096) => {
    const target = tabId ? tabs().find((t) => t.id === tabId) : activeTab();
    if (!target) return null;
    const raw = target.session ? target.session.recentOutput(maxBytes) : (pendingBuffers.get(target.id) ?? "");
    return { title: target.title, output: stripAnsiCodes(raw) };
  };

  const disposeAll = () => {
    for (const tab of tabs()) {
      try { tab.session?.close(); } catch { /* ignore */ }
      tabSinks.delete(tab.id);
    }
    refs.clear();
    pendingBuffers.clear();
    tabs.set([]);
    activeTabId.set(null);
  };

  return { tabs, activeTabId, activeTab, openLocalTab, openSshTab, selectTab: (id) => activeTabId.set(id), closeTab, closeOtherTabs: (id) => { for (const t of tabs()) if (t.id !== id) closeTab(t.id); }, extractTab, adoptTab, attachTerminalRef, detachTerminalRef, readCleanRecentOutput, disposeAll };
}
