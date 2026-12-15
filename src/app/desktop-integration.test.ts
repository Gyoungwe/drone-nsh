import { signal } from "nsh";
import type { MenuItem, TrayOptions } from "nsh/desktop";
import { expect, test } from "nsh/test";
import {
  buildTrayMenuItems,
  closeToTrayEnabled,
  DEFAULT_QUICK_CAPTURE_SHORTCUT,
  DESKTOP_CLOSE_TO_TRAY_KEY,
  DESKTOP_QUICK_CAPTURE_ENABLED_KEY,
  DESKTOP_QUICK_CAPTURE_SHORTCUT_KEY,
  formatShortcutLabel,
  formatTrayTooltip,
  hydrateDesktopPrefs,
  parseDroneDeepLink,
  quickCaptureEnabled,
  quickCaptureShortcut,
  registerDesktopIntegration,
  resetDesktopPrefsForTests,
  setCloseToTrayEnabled,
  setQuickCaptureEnabled,
  setQuickCaptureShortcut,
} from "./desktop-integration";

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    map,
    async getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    async setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

test("parseDroneDeepLink allows whitelisted routes and rejects traversal, non-drone schemes, control chars, and unknown hosts", () => {
  // Valid routes
  expect(parseDroneDeepLink("drone://session/sess-42")).toEqual({ kind: "session", id: "sess-42" });
  expect(parseDroneDeepLink("drone://job/slurm_9912")).toEqual({ kind: "job", id: "slurm_9912" });
  expect(parseDroneDeepLink("drone://paper/doi:10.1038")).toEqual({ kind: "paper", id: "doi:10.1038" });
  expect(parseDroneDeepLink("drone://note/methods/deseq2.md")).toEqual({ kind: "note", path: "methods/deseq2.md" });
  expect(parseDroneDeepLink("drone://note/inbox/paper%20note.md")).toEqual({ kind: "note", path: "inbox/paper note.md" });
  expect(parseDroneDeepLink("drone://note/inbox/50%25%20done.md")).toEqual({ kind: "note", path: "inbox/50% done.md" });
  expect(parseDroneDeepLink("drone://capture")).toEqual({ kind: "capture" });
  expect(parseDroneDeepLink("DRONE://capture")).toEqual({ kind: "capture" });

  // Security negative cases (fail-closed)
  const rejected = [
    "",
    "   ",
    "https://drone.ai/session/1",
    "http://session/1",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "drone:/session/1",
    "drone://session/",
    "drone://job/",
    "drone://paper/",
    "drone://note/",
    "drone://note/../etc/passwd",
    "drone://note/methods/../../etc/passwd",
    "drone://note/%2e%2e/secret.md",
    "drone://note/a/%2e%2e%2fsecret.md",
    "drone://note/%252e%252e/secret.md",
    "drone://note/a/%252e%252e%252fsecret.md",
    "drone://note/a/%25252e%25252e/secret.md",
    "drone://note/a/%255csecret.md",
    "drone://note/a/%2500secret.md",
    "drone://note/./secret.md",
    "drone://note/a/%20/secret.md",
    "drone://note/a/..%20/secret.md",
    "drone://note/a/%20./secret.md",
    "drone://note//etc/passwd",
    "drone://note/a\\b.md",
    "drone://note/C:/Windows/win.ini",
    "drone://note/C%3A/Windows/win.ini",
    "drone://session/s1/extra",
    "drone://session/..",
    "drone://session/a\x00b",
    "drone://session/a\nb",
    "drone://session/a%00b",
    "drone://session/a\x85b",
    "drone://capture\n",
    "\tdrone://capture",
    "drone://session/s1?inject=1",
    "drone://capture#frag",
    "drone://capture/extra",
    "drone://unknown/123",
    "drone://exec/rm-rf",
    `drone://note/${"a".repeat(600)}.md`,
  ];
  for (const bad of rejected) {
    expect(parseDroneDeepLink(bad)).toBeNull();
  }
});

test("desktop preferences persist to Storage and hydrate cleanly", async () => {
  resetDesktopPrefsForTests();
  const mem = createMemoryStorage();

  expect(closeToTrayEnabled()).toBe(false);
  expect(quickCaptureEnabled()).toBe(false);
  expect(quickCaptureShortcut()).toBe(DEFAULT_QUICK_CAPTURE_SHORTCUT);
  expect(formatShortcutLabel("alt+space", "macos")).toBe("Opt+Space");
  expect(formatShortcutLabel("alt+space", "windows")).toBe("Alt+Space");

  setCloseToTrayEnabled(true, mem);
  setQuickCaptureEnabled(true, mem);
  setQuickCaptureShortcut("Alt+Shift+Space", mem);
  await Promise.resolve();

  expect(mem.map.get(DESKTOP_CLOSE_TO_TRAY_KEY)).toBe("1");
  expect(mem.map.get(DESKTOP_QUICK_CAPTURE_ENABLED_KEY)).toBe("1");
  expect(mem.map.get(DESKTOP_QUICK_CAPTURE_SHORTCUT_KEY)).toBe("alt+shift+space");

  resetDesktopPrefsForTests();
  await hydrateDesktopPrefs(mem);
  expect(closeToTrayEnabled()).toBe(true);
  expect(quickCaptureEnabled()).toBe(true);
  expect(quickCaptureShortcut()).toBe("alt+shift+space");
  resetDesktopPrefsForTests();
});

test("registerDesktopIntegration wires Notifications, UrlScheme, Tray tooltip/menu, GlobalShortcut, and clean dispose", async () => {
  resetDesktopPrefsForTests();
  const runningJobs = signal(1);
  const runningSessions = signal(2);
  const events: string[] = [];
  const shownNotifs: Array<{ id: string; title: string; body?: string | null }> = [];
  const trayCalls: Array<TrayOptions | null> = [];
  const quitModes: string[] = [];
  const shortcuts = new Map<string, () => void>();
  const hooks: {
    url: ((ev: { url: string }) => void) | null;
    press: ((ev: { id: string }) => void) | null;
  } = { url: null, press: null };

  const mem = createMemoryStorage();
  const handle = registerDesktopIntegration(
    {
      runningJobsCount: () => runningJobs(),
      runningSessionsCount: () => runningSessions(),
      onOpenSession: (id) => events.push(`session:${id}`),
      onOpenJob: (id) => events.push(`job:${id}`),
      onOpenNote: (p) => events.push(`note:${p}`),
      onOpenPaper: (id) => events.push(`paper:${id}`),
      onNewResearch: () => events.push("new-research"),
      onToggleQuickCapture: () => events.push("toggle-capture"),
      onFallbackNotice: (title) => events.push(`fallback:${title}`),
    },
    {
      isDesktop: true,
      storage: mem,
      focusMainWindow: () => events.push("focus-main"),
      notifications: {
        permission: async () => "granted",
        show: async (opts) => {
          shownNotifs.push({ id: opts.id, title: opts.title, body: opts.body });
          return true;
        },
        on: (_ev, fn) => {
          hooks.press = fn;
          return () => { hooks.press = null; };
        },
      },
      urlScheme: {
        url: () => null,
        on: ((_ev: string, fn: (ev: { url: string }) => void) => {
          hooks.url = fn;
          return () => { hooks.url = null; };
        }) as typeof import("nsh").UrlScheme.on,
      },
      tray: {
        set: (opts) => { trayCalls.push(opts); },
      },
      globalShortcut: {
        register: async (sc, fn) => {
          shortcuts.set(sc, fn);
          return true;
        },
        unregister: (sc) => { shortcuts.delete(sc); },
      },
      application: {
        setQuitMode: (m) => { quitModes.push(m); },
        quit: () => { events.push("app-quit"); },
        on: (() => () => {}) as typeof import("nsh/desktop").Application.on,
      },
    },
  );

  // 1. Backend job_updated -> native notification (deduped) + click routing
  handle.onBackendEvent({
    type: "job_updated",
    job: {
      id: "slurm-77",
      hostId: "hpc",
      name: "deseq2_run",
      command: "sbatch run.sh",
      state: "succeeded",
      progress: 1,
      elapsed: "2m",
    },
  });
  // Duplicate terminal event should not re-notify
  handle.onBackendEvent({
    type: "job_updated",
    job: {
      id: "slurm-77",
      hostId: "hpc",
      name: "deseq2_run",
      command: "sbatch run.sh",
      state: "succeeded",
      progress: 1,
      elapsed: "2m",
    },
  });
  await Promise.resolve();
  await Promise.resolve();
  expect(shownNotifs.length).toBe(1);
  expect(shownNotifs[0]?.id).toBe("drone://job/slurm-77");

  // Pressing notification focuses main window and opens job
  hooks.press?.({ id: "drone://job/slurm-77" });
  expect(events).toContain("focus-main");
  expect(events).toContain("job:slurm-77");

  // UrlScheme open routes valid links and ignores malicious ones
  hooks.url?.({ url: "drone://note/methods/rna.md" });
  hooks.url?.({ url: "drone://note/../etc/passwd" });
  expect(events).toContain("note:methods/rna.md");
  expect(events.some((e) => e.includes("passwd"))).toBe(false);

  // 2. Tray toggle enables explicit quit mode, live tooltip, and menu items
  setCloseToTrayEnabled(true, mem);
  expect(quitModes.at(-1)).toBe("explicit");
  expect(trayCalls.at(-1)?.tooltip).toContain("1");
  expect(trayCalls.at(-1)?.tooltip).toContain("2");

  // Live update of running jobs updates tooltip
  runningJobs.set(3);
  expect(trayCalls.at(-1)?.tooltip).toContain("3");
  expect(formatTrayTooltip(0, 0, true)).toBe("Drone · 就绪");
  expect(formatTrayTooltip(2, 1, false)).toBe("Drone · 2 jobs running · 1 active session");

  // Tray menu items execute actions
  const menu = buildTrayMenuItems({
    onNewResearch: () => events.push("menu-new"),
    onShowMainWindow: () => events.push("menu-show"),
    onOpenQuickCapture: () => events.push("menu-capture"),
    onQuit: () => events.push("menu-quit"),
  }, true);
  expect(menu.length).toBe(5);
  const firstItem = menu[0] as Extract<MenuItem, { label?: string }>;
  firstItem.onSelect?.();
  expect(events).toContain("menu-new");

  // 3. GlobalShortcut toggles registration & fires quick capture
  setQuickCaptureEnabled(true, mem);
  expect(shortcuts.has("alt+space")).toBe(true);
  shortcuts.get("alt+space")?.();
  expect(events).toContain("toggle-capture");

  // 4. Dispose cleanly unregisters shortcut, destroys tray handle, and restores platform quit mode
  handle.dispose();
  expect(shortcuts.size).toBe(0);
  expect(trayCalls.at(-1)).toBeNull();
  expect(quitModes.at(-1)).toBe("platform");
  resetDesktopPrefsForTests();
});

test("registerDesktopIntegration degrades gracefully under permission-denied/throwing OS APIs and cleans up in-flight shortcut registration on dispose", async () => {
  resetDesktopPrefsForTests();
  const fallbacks: string[] = [];
  const unregistered: string[] = [];
  const deferred: { resolve: ((ok: boolean) => void) | null } = { resolve: null };

  const handle = registerDesktopIntegration(
    {
      runningJobsCount: () => 0,
      runningSessionsCount: () => 0,
      onOpenSession: () => {},
      onOpenJob: () => {},
      onOpenNote: () => {},
      onOpenPaper: () => {},
      onNewResearch: () => {},
      onToggleQuickCapture: () => {},
      onFallbackNotice: (title) => fallbacks.push(title),
    },
    {
      isDesktop: true,
      storage: createMemoryStorage(),
      notifications: {
        permission: async () => "denied",
        show: async () => { throw new Error("ERR_ACCESS_DENIED"); },
        on: () => { throw new Error("headless"); },
      },
      urlScheme: {
        url: () => null,
        on: (() => { throw new Error("headless"); }) as typeof import("nsh").UrlScheme.on,
      },
      tray: {
        set: () => { throw new Error("no tray"); },
      },
      globalShortcut: {
        register: () => new Promise<boolean>((resolve) => { deferred.resolve = resolve; }),
        unregister: (sc) => { unregistered.push(sc); },
      },
      application: {
        setQuitMode: () => { throw new Error("unsupported"); },
        quit: () => {},
        on: (() => { throw new Error("unsupported"); }) as typeof import("nsh/desktop").Application.on,
      },
    },
  );

  // Denied notification falls back to in-app notice without throwing
  const shown = await handle.notify({ id: "drone://job/j1", title: "Job done" });
  expect(shown).toBe(false);
  expect(fallbacks).toEqual(["Job done"]);

  // Enable tray & global shortcut even when OS calls fail or resolve late
  setCloseToTrayEnabled(true, createMemoryStorage());
  setQuickCaptureEnabled(true, createMemoryStorage());
  handle.dispose();

  // Late async shortcut registration resolves true after dispose -> must unregister immediately
  deferred.resolve?.(true);
  await Promise.resolve();
  await Promise.resolve();
  expect(unregistered).toContain("alt+space");
  resetDesktopPrefsForTests();
});

test("registerDesktopIntegration resets quitMode to platform when tray.set throws after explicit mode", () => {
  resetDesktopPrefsForTests();
  const quitModes: string[] = [];
  const handle = registerDesktopIntegration(
    {
      runningJobsCount: () => 0,
      runningSessionsCount: () => 0,
      onOpenSession: () => {},
      onOpenJob: () => {},
      onOpenNote: () => {},
      onOpenPaper: () => {},
      onNewResearch: () => {},
      onToggleQuickCapture: () => {},
    },
    {
      isDesktop: true,
      storage: createMemoryStorage(),
      notifications: { permission: async () => "denied", show: async () => false, on: () => () => {} },
      urlScheme: { url: () => null, on: (() => () => {}) as typeof import("nsh").UrlScheme.on },
      tray: {
        set: () => { throw new Error("tray unavailable"); },
      },
      globalShortcut: { register: async () => false, unregister: () => {} },
      application: {
        setQuitMode: (m) => { quitModes.push(m); },
        quit: () => {},
        on: (() => () => {}) as typeof import("nsh/desktop").Application.on,
      },
    },
  );

  setCloseToTrayEnabled(true, createMemoryStorage());
  expect(quitModes.includes("explicit")).toBe(true);
  expect(quitModes.at(-1)).toBe("platform");

  handle.dispose();
  resetDesktopPrefsForTests();
});

test("registerDesktopIntegration resets quitMode to platform when tray.set is unavailable", () => {
  resetDesktopPrefsForTests();
  const quitModes: string[] = [];
  const handle = registerDesktopIntegration(
    {
      runningJobsCount: () => 0,
      runningSessionsCount: () => 0,
      onOpenSession: () => {},
      onOpenJob: () => {},
      onOpenNote: () => {},
      onOpenPaper: () => {},
      onNewResearch: () => {},
      onToggleQuickCapture: () => {},
    },
    {
      isDesktop: true,
      storage: createMemoryStorage(),
      notifications: { permission: async () => "denied", show: async () => false, on: () => () => {} },
      urlScheme: { url: () => null, on: (() => () => {}) as typeof import("nsh").UrlScheme.on },
      tray: {} as Pick<typeof import("nsh/desktop").Tray, "set">,
      globalShortcut: { register: async () => false, unregister: () => {} },
      application: {
        setQuitMode: (m) => { quitModes.push(m); },
        quit: () => {},
        on: (() => () => {}) as typeof import("nsh/desktop").Application.on,
      },
    },
  );

  setCloseToTrayEnabled(true, createMemoryStorage());
  expect(quitModes.at(-1)).toBe("platform");

  handle.dispose();
  resetDesktopPrefsForTests();
});
