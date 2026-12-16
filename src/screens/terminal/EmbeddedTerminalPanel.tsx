import { effect, signal, Text, untracked, View } from "nsh";
import { Button, Popover, Terminal, type TerminalRef } from "nsh/base";
import { stripAnsiCodes } from "../../app/wave2-linkage";
import { spawnLocalTerminal, spawnSshTerminal, type TerminalSession } from "../../client/terminal-pty";
import type { ComputeHost } from "../../client/types";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { droneFontSize, palette, RADIUS, scaledFontSize, surfaceProps } from "../../theme";
import { workbenchWindowRegistry, type WorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  TERMINAL_RING_BUFFER_BYTES,
  terminalControllerRegistry,
  trimTerminalRingBuffer,
  type TerminalControllerRegistry,
} from "./terminal-controller-registry";

export { TERMINAL_RING_BUFFER_BYTES, trimTerminalRingBuffer };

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
}

export interface TerminalSpawnDeps {
  readonly spawnLocal?: (cwd: string, cols?: number, rows?: number) => TerminalSession;
  readonly spawnSsh?: (target: string, port?: number, cwdHint?: string, cols?: number, rows?: number) => TerminalSession;
}

export interface TerminalTabController {
  readonly tabs: () => EmbeddedTerminalTab[];
  readonly activeTabId: () => string | null;
  readonly activeTab: () => EmbeddedTerminalTab | null;
  openLocalTab(cwd?: string): EmbeddedTerminalTab;
  openSshTab(host: ComputeHost): EmbeddedTerminalTab;
  selectTab(id: string): void;
  closeTab(id: string): void;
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

/** Deterministic multi-tab PTY lifecycle controller (zero orphan processes on close/unmount). */
export function createTerminalTabController(deps: TerminalSpawnDeps = {}): TerminalTabController {
  const spawnLocal = deps.spawnLocal ?? ((cwd, cols, rows) => spawnLocalTerminal(cwd, cols, rows));
  const spawnSsh = deps.spawnSsh ?? ((target, port, cwdHint, cols, rows) => spawnSshTerminal(target, port, cwdHint, cols, rows));
  const tabs = signal<EmbeddedTerminalTab[]>([]);
  const activeTabId = signal<string | null>(null);
  const refs = new Map<string, TerminalRef>();
  /** Per-tab ring buffer of recent output, replayed into every newly attached native view. */
  const pendingBuffers = new Map<string, string>();
  let seq = 0;

  const wireSession = (tabId: string, session: TerminalSession) => {
    session.listen(
      (chunk) => {
        pendingBuffers.set(tabId, trimTerminalRingBuffer((pendingBuffers.get(tabId) ?? "") + chunk, TERMINAL_RING_BUFFER_BYTES));
        refs.get(tabId)?.write(chunk);
      },
      (reason) => tabs.update((prev) => prev.map((t) => (t.id === tabId ? { ...t, exited: true, error: reason ?? null } : t))),
    );
  };

  const openLocalTab = (cwd = ""): EmbeddedTerminalTab => {
    const id = `term-local-${++seq}`;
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
    const tab: EmbeddedTerminalTab = { id, title: tail, kind: "local", cwd: effectiveCwd, session, error, fallbackNotice };
    tabs.update((prev) => [...prev, tab]);
    activeTabId.set(id);
    return tab;
  };

  const openSshTab = (host: ComputeHost): EmbeddedTerminalTab => {
    const id = `term-ssh-${++seq}`;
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
    const tab: EmbeddedTerminalTab = { id, title: `ssh ${label}`, kind: "ssh", hostLabel: label, session, error };
    tabs.update((prev) => [...prev, tab]);
    activeTabId.set(id);
    return tab;
  };

  const closeTab = (id: string) => {
    const current = tabs();
    const target = current.find((t) => t.id === id);
    try { target?.session?.close(); } catch { /* ignore */ }
    refs.delete(id);
    pendingBuffers.delete(id);
    const next = current.filter((t) => t.id !== id);
    tabs.set(next);
    if (activeTabId() === id) activeTabId.set(next.at(-1)?.id ?? null);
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
    }
    refs.clear();
    pendingBuffers.clear();
    tabs.set([]);
    activeTabId.set(null);
  };

  return { tabs, activeTabId, activeTab, openLocalTab, openSshTab, selectTab: (id) => activeTabId.set(id), closeTab, attachTerminalRef, detachTerminalRef, readCleanRecentOutput, disposeAll };
}

export interface EmbeddedTerminalPanelProps extends TerminalSpawnDeps {
  readonly activeCwd?: string;
  readonly computeHosts?: readonly ComputeHost[];
  readonly onSendOutputToChat?: (tabTitle: string, cleanOutput: string) => void;
  readonly onHideDock?: () => void;
  readonly testID?: string;
  /** Dock panel key owning this terminal's PTYs (default `"terminal"`). */
  readonly panelKey?: string;
  /** Cross-window ownership probe (default: app `workbenchWindowRegistry`). */
  readonly lifecycle?: TerminalPanelLifecycle;
  /** PTY controller store (default: app `terminalControllerRegistry`). */
  readonly controllerRegistry?: TerminalControllerRegistry;
}

export type TerminalPanelLifecycle = Pick<WorkbenchWindowRegistry, "isPanelRelocating" | "ownerOf" | "finishRelocation">;

/**
 * Unmount policy (Orca #68808): a view unmounting while its panel is relocating or still owned by some
 * window only detaches; PTYs die only when the panel was explicitly closed (no owner anywhere).
 */
export function resolveTerminalUnmountMode(lifecycle: TerminalPanelLifecycle, panelKey: string): "detach" | "dispose" {
  return lifecycle.isPanelRelocating(panelKey) || lifecycle.ownerOf(panelKey) !== null ? "detach" : "dispose";
}

/** Native embedded `<Terminal>` panel (0 WebView) backed by Rust `TerminalPty`. */
export function EmbeddedTerminalPanel(props: EmbeddedTerminalPanelProps) {
  const panelKey = props.panelKey ?? "terminal";
  const lifecycle = props.lifecycle ?? workbenchWindowRegistry;
  const controllers = props.controllerRegistry ?? terminalControllerRegistry;
  const { controller: ctrl, created } = controllers.acquire(panelKey, () =>
    createTerminalTabController({ spawnLocal: props.spawnLocal, spawnSsh: props.spawnSsh }),
  );
  const sshMenuOpen = signal(false);
  const isZh = () => language() === "zh";
  const viewRefs = new Map<string, TerminalRef>();
  const attachViewRef = (tabId: string, ref: TerminalRef | null) => {
    if (ref) {
      viewRefs.set(tabId, ref);
      ctrl.attachTerminalRef(tabId, ref);
      return;
    }
    const prev = viewRefs.get(tabId);
    viewRefs.delete(tabId);
    if (prev) ctrl.detachTerminalRef(tabId, prev);
  };

  const initialCwd = props.activeCwd ?? "";
  let initialOpened = false;
  effect(() => {
    if (!initialOpened) {
      initialOpened = true;
      untracked(() => {
        lifecycle.finishRelocation(panelKey);
        if (created) ctrl.openLocalTab(initialCwd);
      });
    }
    return () => {
      if (untracked(() => resolveTerminalUnmountMode(lifecycle, panelKey)) === "dispose") {
        controllers.release(panelKey, "dispose");
      } else {
        for (const [tabId, ref] of viewRefs) ctrl.detachTerminalRef(tabId, ref);
      }
      viewRefs.clear();
    };
  });

  const handleSendToChat = () => {
    const snap = ctrl.readCleanRecentOutput(ctrl.activeTabId(), 4096);
    if (!snap) return;
    if (props.onSendOutputToChat) props.onSendOutputToChat(snap.title, snap.output);
    else droneToast.push({ title: isZh() ? "已读取终端输出" : "Terminal output captured", description: snap.title, tone: "info" });
  };

  const tt = () => palette().terminalTheme;
  const termFontSize = () => Math.max(12, droneFontSize() - 1);
  const termLineHeight = () => Math.round(termFontSize() * 1.38);

  return (
    <View testID={props.testID ?? "dock-panel-terminal"} style={{ flex: 1, minHeight: 0, backgroundColor: tt().background, flexDirection: "column" }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 5, borderBottomWidth: 1, borderBottomColor: tt().border, backgroundColor: palette().surfaceSubtle, gap: 6 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1, minWidth: 0 }}>
          <Each of={ctrl.tabs()} key={(t) => t.id}>
            {(tab) => {
              const selected = () => ctrl.activeTabId() === tab().id;
              return (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: RADIUS.tag, backgroundColor: selected() ? tt().background : "transparent", borderWidth: selected() ? 1 : 0, borderColor: tt().border }}>
                  <Button testID={`terminal-tab-${tab().id}`} onPress={() => ctrl.selectTab(tab().id)}>
                    <Text style={{ fontSize: 11.5, fontWeight: selected() ? "600" : "400", color: selected() ? tt().foreground : palette().inkMuted }}>{tab().title}</Text>
                  </Button>
                  <Button testID={`terminal-tab-close-${tab().id}`} accessibilityLabel={isZh() ? "关闭终端标签" : "Close terminal tab"} onPress={() => ctrl.closeTab(tab().id)} style={{ padding: 2 }}>
                    <UiIcon name="x" size={10} color={palette().inkSubtle} strokeWidth={1.8} />
                  </Button>
                </View>
              );
            }}
          </Each>

          <Button testID="terminal-new-local-btn" accessibilityLabel={isZh() ? "新建本地终端" : "New Local Terminal"} onPress={() => ctrl.openLocalTab(props.activeCwd ?? "")} style={{ padding: 4, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
            <UiIcon name="plus" size={12} color={palette().inkMuted} strokeWidth={1.8} />
          </Button>

          <If when={(props.computeHosts?.length ?? 0) > 0}>
            <Popover
              open={sshMenuOpen()}
              onOpenChange={(e) => sshMenuOpen.set(e.open)}
              placement="top"
              offset={4}
              popupStyle={{ ...surfaceProps("floating"), borderRadius: RADIUS.overlay, borderWidth: 1, padding: 6, minWidth: 180, gap: 3 }}
              trigger={<V2Button testID="terminal-ssh-menu-btn" variant="ghost" size="xs">SSH ▾</V2Button>}
            >
              <View testID="terminal-ssh-menu" style={{ gap: 2 }}>
                <Each of={props.computeHosts ?? []} key={(h) => h.id}>
                  {(host) => (
                    <Button testID={`terminal-ssh-host-${host().id}`} onPress={() => { sshMenuOpen.set(false); ctrl.openSshTab(host()); }} style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: RADIUS.tag }} hoverStyle={{ backgroundColor: palette().surfaceHover }}>
                      <Text style={{ fontSize: 11.5, color: palette().ink }}>{`${host().label || host().address} (${host().address})`}</Text>
                    </Button>
                  )}
                </Each>
              </View>
            </Popover>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <V2Button testID="terminal-send-to-chat-btn" variant="secondary" size="xs" onPress={handleSendToChat}>
            {isZh() ? "发给当前对话排错" : "Send to Chat"}
          </V2Button>
          <If when={Boolean(props.onHideDock)}>
            <V2Button testID="terminal-hide-dock-btn" variant="ghost" size="xs" onPress={() => props.onHideDock?.()}>
              {isZh() ? "收起 ⌘`" : "Hide ⌘`"}
            </V2Button>
          </If>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 0 }}>
        <If when={ctrl.tabs().length === 0}>
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 12 }}>
            <Text style={{ fontSize: scaledFontSize(12), color: palette().inkMuted }}>{isZh() ? "当前没有打开的终端会话" : "No active terminal sessions"}</Text>
            <V2Button size="xs" variant="secondary" onPress={() => ctrl.openLocalTab(props.activeCwd ?? "")}>{isZh() ? "打开本地终端" : "Open Local Shell"}</V2Button>
          </View>
        </If>

        <Each of={ctrl.tabs()} key={(t) => t.id}>
          {(tab) => (
            <View style={{ flex: 1, minHeight: 0, flexDirection: "column", display: ctrl.activeTabId() === tab().id ? "flex" : "none" }}>
              <If when={Boolean(tab().error && !tab().session)}>
                <View style={{ padding: 12, gap: 4 }}>
                  <Text style={{ fontSize: scaledFontSize(12), fontWeight: "600", color: tt().foreground }}>{`${tab().title} (${props.activeCwd || "~"})`}</Text>
                  <Text style={{ fontSize: 11.5, color: palette().inkMuted }}>{tab().error ?? ""}</Text>
                </View>
              </If>
              <If when={Boolean(tab().fallbackNotice)}>
                <View testID={`terminal-fallback-notice-${tab().id}`} style={{ paddingHorizontal: 10, paddingVertical: 4, backgroundColor: palette().surfaceSubtle, borderBottomWidth: 1, borderBottomColor: tt().border, flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                    {isZh()
                      ? `项目目录 ${tab().fallbackNotice} 在本机不存在，已自动回退至本地主目录（~）启动 Shell`
                      : `Directory ${tab().fallbackNotice} does not exist locally; started shell in home (~).`}
                  </Text>
                </View>
              </If>
              <If when={Boolean(tab().session)}>
                <Terminal
                  testID={`native-terminal-${tab().id}`}
                  ref={(r) => attachViewRef(tab().id, r)}
                  scrollback={2000}
                  fontSize={termFontSize()}
                  lineHeight={termLineHeight()}
                  cursorStyle={{ backgroundColor: tt().cursor }}
                  onData={(e) => tab().session?.write(e.data)}
                  onResize={(e) => tab().session?.resize(e.cols, e.rows)}
                  style={{ flex: 1, backgroundColor: tt().background, paddingHorizontal: 10, paddingVertical: 6 }}
                />
              </If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
