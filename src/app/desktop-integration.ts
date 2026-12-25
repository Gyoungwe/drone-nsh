import { effect, Notifications, platform, signal, Storage, UrlScheme } from "nsh";
import { Application, GlobalShortcut, isAvailable, Tray, Window, type MenuItem, type TrayOptions } from "nsh/desktop";
import type { DroneEvent } from "../client";
import { language } from "../i18n";

export const DESKTOP_CLOSE_TO_TRAY_KEY = "drone.desktop.closeToTray";
export const DESKTOP_QUICK_CAPTURE_ENABLED_KEY = "drone.desktop.quickCaptureEnabled";
export const DESKTOP_QUICK_CAPTURE_SHORTCUT_KEY = "drone.desktop.quickCaptureShortcut";
export const DEFAULT_QUICK_CAPTURE_SHORTCUT = "alt+space";

export type DroneDeepLink =
  | { readonly kind: "session"; readonly id: string }
  | { readonly kind: "job"; readonly id: string }
  | { readonly kind: "note"; readonly path: string }
  | { readonly kind: "paper"; readonly id: string }
  | { readonly kind: "capture" }
  | { readonly kind: "update" };

export interface DesktopIntegrationBindings {
  readonly runningJobsCount: () => number;
  readonly runningSessionsCount: () => number;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onOpenJob: (jobId: string) => void;
  readonly onOpenNote: (relPath: string) => void;
  readonly onOpenPaper: (paperId: string) => void;
  readonly onNewResearch: () => void;
  readonly onToggleQuickCapture: () => void;
  readonly onOpenUpdate?: () => void;
  readonly onFallbackNotice?: (title: string, body?: string) => void;
  readonly shouldFocusMainForLink?: (link: DroneDeepLink) => boolean;
  readonly onRequestQuit?: () => void;
}
export interface DesktopIntegrationAdapters {
  readonly isDesktop?: boolean;
  readonly notifications?: Pick<typeof Notifications, "permission" | "show" | "on">;
  readonly urlScheme?: Pick<typeof UrlScheme, "on" | "url">;
  readonly tray?: Pick<typeof Tray, "set">;
  readonly globalShortcut?: Pick<typeof GlobalShortcut, "register" | "unregister">;
  readonly application?: Pick<typeof Application, "setQuitMode" | "quit" | "on">;
  readonly focusMainWindow?: () => void;
  readonly storage?: Pick<typeof Storage, "getItem" | "setItem">;
}
export interface DesktopIntegrationHandle {
  readonly handleDeepLink: (rawUrl: string) => boolean;
  readonly onBackendEvent: (event: DroneEvent) => void;
  readonly notify: (opts: { id: string; title: string; body?: string }) => Promise<boolean>;
  readonly dispose: () => void;
}

const MAX_DEEP_LINK_LENGTH = 2048;
const MAX_NOTIFIED_KEYS = 500;
const CONTROL_CHAR_RE = /[\x00-\x1F\x7F-\x9F]/;
const PERCENT_HEX_RE = /%[0-9A-Fa-f]{2}/;
const SAFE_ID_RE = /^[A-Za-z0-9._:@-]{1,160}$/;
const SCHEME_PREFIX_RE = /^drone:\/\//i;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;

function safeDecodeSegment(raw: string): string | null {
  try {
    const decoded = decodeURIComponent(raw);
    // Fail closed on control characters (C0/DEL/C1) and double-encoded percent sequences (%252e, %252f, %255c, %2500).
    if (CONTROL_CHAR_RE.test(decoded) || PERCENT_HEX_RE.test(decoded)) return null;
    return decoded;
  } catch {
    return null;
  }
}

/** Fail-closed parser for `drone://` deep links (`session|job|note|paper|capture`). */
export function parseDroneDeepLink(rawUrl: string): DroneDeepLink | null {
  if (typeof rawUrl !== "string") return null;
  if (rawUrl.length > MAX_DEEP_LINK_LENGTH || CONTROL_CHAR_RE.test(rawUrl)) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || !SCHEME_PREFIX_RE.test(trimmed)) return null;

  const afterScheme = trimmed.slice("drone://".length);
  if (!afterScheme || afterScheme.includes("?") || afterScheme.includes("#") || afterScheme.includes("\\")) {
    return null;
  }
  const slashIdx = afterScheme.indexOf("/");
  const host = (slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx)).toLowerCase();
  const rest = slashIdx === -1 ? "" : afterScheme.slice(slashIdx + 1);

  if (host === "capture") return rest === "" ? { kind: "capture" } : null;
  if (host === "update") return rest === "" ? { kind: "update" } : null;

  if (host === "session" || host === "job" || host === "paper") {
    if (!rest || rest.includes("/")) return null;
    const decoded = safeDecodeSegment(rest);
    if (!decoded || decoded.includes("/") || decoded.includes("\\") || decoded === "." || decoded.includes("..")) {
      return null;
    }
    return SAFE_ID_RE.test(decoded) ? { kind: host, id: decoded } : null;
  }

  if (host === "note") {
    if (!rest || rest.startsWith("/") || rest.endsWith("/")) return null;
    const decodedSegments: string[] = [];
    for (const seg of rest.split("/")) {
      if (!seg) return null;
      const decoded = safeDecodeSegment(seg);
      if (!decoded || decoded.includes("/") || decoded.includes("\\")) return null;
      const trimmedSeg = decoded.trim();
      if (!trimmedSeg || trimmedSeg === "." || trimmedSeg === "..") return null;
      if (decodedSegments.length === 0 && WINDOWS_DRIVE_RE.test(trimmedSeg)) return null;
      decodedSegments.push(decoded);
    }
    const normalized = decodedSegments.join("/");
    return normalized && normalized.length <= 512 ? { kind: "note", path: normalized } : null;
  }
  return null;
}

const closeToTraySignal = signal<boolean>(false);
const quickCaptureEnabledSignal = signal<boolean>(false);
const quickCaptureShortcutSignal = signal<string>(DEFAULT_QUICK_CAPTURE_SHORTCUT);
let trayPrefTouched = false;
let quickCapturePrefTouched = false;
let shortcutPrefTouched = false;

export const closeToTrayEnabled = () => closeToTraySignal();
export const quickCaptureEnabled = () => quickCaptureEnabledSignal();
export const quickCaptureShortcut = () => quickCaptureShortcutSignal();

function persistPref(key: string, value: string, storage: Pick<typeof Storage, "setItem"> = Storage): void {
  try { void storage.setItem(key, value).catch(() => {}); } catch { /* ignore */ }
}
export function setCloseToTrayEnabled(enabled: boolean, storage?: Pick<typeof Storage, "setItem">): void {
  trayPrefTouched = true;
  closeToTraySignal.set(Boolean(enabled));
  persistPref(DESKTOP_CLOSE_TO_TRAY_KEY, enabled ? "1" : "0", storage);
}
export function setQuickCaptureEnabled(enabled: boolean, storage?: Pick<typeof Storage, "setItem">): void {
  quickCapturePrefTouched = true;
  quickCaptureEnabledSignal.set(Boolean(enabled));
  persistPref(DESKTOP_QUICK_CAPTURE_ENABLED_KEY, enabled ? "1" : "0", storage);
}
export function setQuickCaptureShortcut(shortcut: string, storage?: Pick<typeof Storage, "setItem">): void {
  shortcutPrefTouched = true;
  const normalized = shortcut.trim().toLowerCase() || DEFAULT_QUICK_CAPTURE_SHORTCUT;
  quickCaptureShortcutSignal.set(normalized);
  persistPref(DESKTOP_QUICK_CAPTURE_SHORTCUT_KEY, normalized, storage);
}

export async function hydrateDesktopPrefs(storage: Pick<typeof Storage, "getItem"> = Storage): Promise<void> {
  try {
    const [trayRaw, qcRaw, shortcutRaw] = await Promise.all([
      storage.getItem(DESKTOP_CLOSE_TO_TRAY_KEY).catch(() => null),
      storage.getItem(DESKTOP_QUICK_CAPTURE_ENABLED_KEY).catch(() => null),
      storage.getItem(DESKTOP_QUICK_CAPTURE_SHORTCUT_KEY).catch(() => null),
    ]);
    if (!trayPrefTouched && trayRaw !== null) closeToTraySignal.set(trayRaw === "1" || trayRaw === "true");
    if (!quickCapturePrefTouched && qcRaw !== null) quickCaptureEnabledSignal.set(qcRaw === "1" || qcRaw === "true");
    if (!shortcutPrefTouched && shortcutRaw && shortcutRaw.trim()) {
      quickCaptureShortcutSignal.set(shortcutRaw.trim().toLowerCase());
    }
  } catch { /* ignore */ }
}

export function resetDesktopPrefsForTests(): void {
  trayPrefTouched = false;
  quickCapturePrefTouched = false;
  shortcutPrefTouched = false;
  closeToTraySignal.set(false);
  quickCaptureEnabledSignal.set(false);
  quickCaptureShortcutSignal.set(DEFAULT_QUICK_CAPTURE_SHORTCUT);
}
export function formatShortcutLabel(shortcut = quickCaptureShortcut(), os = platform?.os): string {
  const isMac = os === "macos";
  return shortcut.split("+").filter(Boolean).map((part) => {
    const l = part.toLowerCase();
    if (l === "alt" || l === "option" || l === "opt") return isMac ? "Opt" : "Alt";
    if (l === "mod" || l === "cmd") return isMac ? "Cmd" : "Ctrl";
    return l === "space" ? "Space" : l.slice(0, 1).toUpperCase() + l.slice(1);
  }).join("+");
}

export function formatTrayTooltip(runningJobs: number, runningSessions: number, zh = language() === "zh"): string {
  const parts: string[] = [];
  if (runningJobs > 0) parts.push(zh ? `${runningJobs} 个作业运行中` : `${runningJobs} job${runningJobs > 1 ? "s" : ""} running`);
  if (runningSessions > 0) parts.push(zh ? `${runningSessions} 个会话活跃` : `${runningSessions} active session${runningSessions > 1 ? "s" : ""}`);
  return parts.length === 0 ? (zh ? "Drone · 就绪" : "Drone · Idle") : `Drone · ${parts.join(" · ")}`;
}

export function buildTrayMenuItems(
  actions: {
    readonly onNewResearch: () => void;
    readonly onShowMainWindow: () => void;
    readonly onOpenQuickCapture: () => void;
    readonly onQuit: () => void;
  },
  zh = language() === "zh",
): readonly MenuItem[] {
  return [
    { label: zh ? "新建研究" : "New Research", onSelect: actions.onNewResearch },
    { label: zh ? "显示主窗口" : "Show Main Window", onSelect: actions.onShowMainWindow },
    { label: zh ? "打开全局快捕" : "Open Quick Capture", onSelect: actions.onOpenQuickCapture },
    { type: "separator" },
    { label: zh ? "退出 Drone" : "Quit Drone", onSelect: actions.onQuit },
  ];
}

function defaultFocusMainWindow(): void {
  try {
    const main = Window.get("main");
    if (main) { main.show(); main.focus(); }
  } catch { /* ignore */ }
}

export function registerDesktopIntegration(
  bindings: DesktopIntegrationBindings,
  adapters: DesktopIntegrationAdapters = {},
): DesktopIntegrationHandle {
  const desktopAvailable = adapters.isDesktop ?? Boolean(isAvailable);
  const notifApi = adapters.notifications ?? Notifications;
  const schemeApi = adapters.urlScheme ?? UrlScheme;
  const trayApi = adapters.tray ?? Tray;
  const shortcutApi = adapters.globalShortcut ?? GlobalShortcut;
  const appApi = adapters.application ?? Application;
  const focusMain = adapters.focusMainWindow ?? defaultFocusMainWindow;

  let disposed = false;
  let activeShortcut: string | null = null;
  let trayActive = false;
  const notifiedKeys = new Set<string>();
  const cleanups: Array<() => void> = [];

  const handleDeepLink = (rawUrl: string): boolean => {
    const parsed = parseDroneDeepLink(rawUrl);
    if (!parsed) return false;
    if (parsed.kind === "capture") { bindings.onToggleQuickCapture(); return true; }
    if (bindings.shouldFocusMainForLink?.(parsed) ?? true) focusMain();
    if (parsed.kind === "session") bindings.onOpenSession(parsed.id);
    else if (parsed.kind === "job") bindings.onOpenJob(parsed.id);
    else if (parsed.kind === "note") bindings.onOpenNote(parsed.path);
    else if (parsed.kind === "paper") bindings.onOpenPaper(parsed.id);
    else if (parsed.kind === "update") bindings.onOpenUpdate?.();
    return true;
  };

  const rememberNotified = (key: string): boolean => {
    if (notifiedKeys.has(key)) return false;
    if (notifiedKeys.size >= MAX_NOTIFIED_KEYS) {
      const oldest = notifiedKeys.values().next().value;
      if (oldest !== undefined) notifiedKeys.delete(oldest);
    }
    notifiedKeys.add(key);
    return true;
  };

  const notify = async (opts: { id: string; title: string; body?: string }): Promise<boolean> => {
    if (disposed) return false;
    try {
      if (notifApi && typeof notifApi.show === "function") {
        const perm = typeof notifApi.permission === "function"
          ? await notifApi.permission().catch(() => "unavailable" as const)
          : "granted";
        if (disposed) return false;
        if (perm === "granted" || perm === "default") {
          const shown = await notifApi.show({ id: opts.id, title: opts.title, body: opts.body ?? null });
          if (shown) return true;
        }
      }
    } catch { /* degrade gracefully */ }
    if (disposed) return false;
    bindings.onFallbackNotice?.(opts.title, opts.body);
    return false;
  };

  const onBackendEvent = (event: DroneEvent): void => {
    if (disposed) return;
    const zh = language() === "zh";
    if (event.type === "job_updated") {
      const { id, name, state } = event.job;
      if (state !== "succeeded" && state !== "failed") return;
      if (!rememberNotified(`job:${id}:${state}`)) return;
      void notify({
        id: `drone://job/${encodeURIComponent(id)}`,
        title: state === "succeeded"
          ? (zh ? `算力作业已完成：${name}` : `Compute job completed: ${name}`)
          : (zh ? `算力作业失败：${name}` : `Compute job failed: ${name}`),
        body: zh ? "点击查看作业日志与结果" : "Click to inspect job log and output",
      });
      return;
    }
    if (event.type === "subagent_handoff") {
      const status = String((event.handoff as { status?: string })?.status ?? "");
      if (status !== "completed" && status !== "done" && status !== "failed" && status !== "error") return;
      if (!rememberNotified(`subagent:${event.sessionId}:${event.messageId ?? ""}:${status}`)) return;
      const isErr = status === "failed" || status === "error";
      void notify({
        id: `drone://session/${encodeURIComponent(event.sessionId)}`,
        title: isErr
          ? (zh ? "研究子助手执行出错" : "Research subagent encountered an error")
          : (zh ? "研究子助手已完成任务" : "Research subagent finished"),
        body: zh ? "点击直达对应研究会话" : "Click to jump to the research session",
      });
    }
  };

  void hydrateDesktopPrefs(adapters.storage);
  try { if (schemeApi?.on) cleanups.push(schemeApi.on("open", (ev) => { handleDeepLink(ev.url); })); } catch { /* ignore */ }
  try { if (notifApi?.on) cleanups.push(notifApi.on("press", (press) => { handleDeepLink(press.id); })); } catch { /* ignore */ }

  if (desktopAvailable) {
    try {
      if (appApi?.on) {
        cleanups.push(appApi.on("reopen", () => { focusMain(); }));
        cleanups.push(appApi.on("quit", () => { dispose(); }));
      }
    } catch { /* ignore */ }

    effect(() => {
      const keepInTray = closeToTrayEnabled();
      const jobsCount = bindings.runningJobsCount();
      const sessionsCount = bindings.runningSessionsCount();
      const zh = language() === "zh";
      if (disposed) return;
      try { appApi?.setQuitMode?.(keepInTray ? "explicit" : "platform"); } catch { /* ignore */ }
      try {
        if (keepInTray) {
          if (typeof trayApi?.set !== "function") {
            trayActive = false;
            try { appApi?.setQuitMode?.("platform"); } catch { /* ignore */ }
            return;
          }
          const trayOpts: TrayOptions = {
            tooltip: formatTrayTooltip(jobsCount, sessionsCount, zh),
            menu: buildTrayMenuItems({
              onNewResearch: () => { focusMain(); bindings.onNewResearch(); },
              onShowMainWindow: focusMain,
              onOpenQuickCapture: bindings.onToggleQuickCapture,
              onQuit: () => { if (bindings.onRequestQuit) bindings.onRequestQuit(); else try { appApi?.quit?.(); } catch { /* ignore */ } },
            }, zh),
            onClick: focusMain,
          };
          trayApi.set(trayOpts);
          trayActive = true;
        } else if (trayActive) {
          trayApi?.set?.(null);
          trayActive = false;
        }
      } catch {
        if (keepInTray) {
          trayActive = false;
          try { appApi?.setQuitMode?.("platform"); } catch { /* ignore */ }
        }
      }
    });

    effect(() => {
      const enabled = quickCaptureEnabled();
      const shortcut = quickCaptureShortcut();
      if (disposed) return;
      if (activeShortcut && (!enabled || activeShortcut !== shortcut)) {
        try { shortcutApi?.unregister?.(activeShortcut); } catch { /* ignore */ }
        activeShortcut = null;
      }
      if (enabled && shortcut && activeShortcut !== shortcut) {
        const target = shortcut;
        activeShortcut = target;
        try {
          const reg = shortcutApi?.register?.(target, () => {
            if (!disposed && activeShortcut === target) bindings.onToggleQuickCapture();
          });
          if (reg && typeof reg.then === "function") {
            void reg.then((ok) => {
              if (disposed || activeShortcut !== target) { if (ok) { try { shortcutApi?.unregister?.(target); } catch { /* ignore */ } } }
              else if (!ok) activeShortcut = null;
            }, () => { if (activeShortcut === target) activeShortcut = null; });
          }
        } catch { if (activeShortcut === target) activeShortcut = null; }
      }
    });
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups.splice(0)) { try { fn(); } catch { /* ignore */ } }
    if (activeShortcut) { try { shortcutApi?.unregister?.(activeShortcut); } catch { /* ignore */ } activeShortcut = null; }
    if (trayActive) {
      try { trayApi?.set?.(null); } catch { /* ignore */ }
      try { appApi?.setQuitMode?.("platform"); } catch { /* ignore */ }
      trayActive = false;
    }
  };

  return { handleDeepLink, onBackendEvent, notify, dispose };
}
