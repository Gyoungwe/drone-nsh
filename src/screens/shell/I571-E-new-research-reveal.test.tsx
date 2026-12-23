import { expect, open, test } from "nsh/test";
import { registerDroneDockPanels } from "../../app/DockPanelRegistry";
import { isOptimisticSessionId } from "../../app/optimistic-session";
import { createDroneApp } from "../../app/use-drone-app";
import type { SessionSummary } from "../../client/types";
import { createMockFixtureDriver } from "../../../tests/mocks/mock-driver";
import { openSessionTabInMain, pruneCrossProjectSessionTabs, resolveFocusedDockSession, routeSessionSelection } from "./main-dock-actions";
import {
  clearNewSessionComposerFocus,
  consumeNewSessionComposerFocus,
  ensureStageInMainLayout,
  hasOptimisticDismiss,
  newSessionComposerFocusRequest,
  revealStageForNewSession,
  triggerOptimisticDismiss,
} from "./reveal-new-stage";
import { dismissStage, isStageDismissed, restoreStage } from "./stage-dismiss";
import {
  collectActiveLayoutPanelKeys,
  collectLayoutPanelKeys,
  removePanelKey,
} from "./window-layout-ops";
import { createWorkbenchWindowRegistry, workbenchWindowRegistry } from "./workbench-window-registry";

const APP = "../../../__app_harness__.tsx";
const PROJ_A = "/research/lung-gut-atlas";
const PROJ_B = "/research/virome-pipeline";

function resetMainDock() {
  restoreStage();
  clearNewSessionComposerFocus();
  workbenchWindowRegistry.setMainLayout({
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"], activeIndex: 0 }] },
  });
}

function mountAppWithDock(client = createMockFixtureDriver()) {
  resetMainDock();
  const app = createDroneApp({ kind: "custom", client });
  const unregister = registerDroneDockPanels({
    app,
    linkage: {} as never,
    stageWidth: () => 1000,
    literatureRevision: () => 0,
    pendingProposalsCount: () => 0,
    onRevealSession: () => {},
    onOpenNoteInKnowledge: () => {},
    onBumpLiteratureRevision: () => {},
  });
  return {
    app,
    client,
    cleanup: () => {
      resetMainDock();
      unregister();
      app.dispose();
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeSummary(id: string, cwd: string, botId: SessionSummary["botId"] = "bee"): SessionSummary {
  return { id, title: `Real ${id}`, cwd, botId, updatedAt: Date.now(), messageCount: 0, running: false };
}

test("revealStageForNewSession restores dismissed or removed stage, focuses it, and preserves sibling splits", () => {
  const reg = createWorkbenchWindowRegistry();
  openSessionTabInMain(reg, "s-a", "Session A");
  reg.movePanelToWindow("swarm", "main", "right");
  expect(dismissStage(reg.mainLayout())).toBe(true);
  expect(isStageDismissed()).toBe(true);
  expect(collectActiveLayoutPanelKeys(reg.mainLayout())).toContain("session:s-a");

  revealStageForNewSession({ registry: reg, sessionId: "optimistic-1" });
  expect(isStageDismissed()).toBe(false);
  expect(collectActiveLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "swarm"]);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "session:s-a", "swarm"]);
  expect(newSessionComposerFocusRequest()?.sessionId).toBe("optimistic-1");
  // Sibling session composer must NOT consume stage's focus request; only matching stage session does
  expect(consumeNewSessionComposerFocus("s-a")).toBe(false);
  expect(consumeNewSessionComposerFocus("optimistic-1")).toBe(true);
  expect(consumeNewSessionComposerFocus("optimistic-1")).toBe(false);

  // Even when stage is completely absent from the layout tree, re-insert into center without dropping swarm split
  const withoutStage = removePanelKey(reg.mainLayout(), "stage")!;
  expect(collectLayoutPanelKeys(withoutStage)).toEqual(["session:s-a", "swarm"]);
  const restored = ensureStageInMainLayout(withoutStage);
  expect(collectLayoutPanelKeys(restored)).toEqual(["session:s-a", "stage", "swarm"]);
  expect(collectActiveLayoutPanelKeys(restored)).toEqual(["stage", "swarm"]);
  clearNewSessionComposerFocus();
});

test("foreground createNewSession from same route, old session:<id> in front, Settings/Literature, and closed stage reveals on Frame 0", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    expect(sessA).toBeDefined();

    const gate1 = deferred<SessionSummary>();
    const gate2 = deferred<SessionSummary>();
    const gate3 = deferred<SessionSummary>();
    const gates = [gate1, gate2, gate3];
    let callIdx = 0;
    client.sessions.create = () => gates[callIdx++]!.promise;

    // 1. Old session:<id> tab in front of stage + sibling swarm split, while stage is on Settings
    app.setRoute("settings");
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    workbenchWindowRegistry.movePanelToWindow("swarm", "main", "right");
    app.focusSession(sessA.id);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual([`session:${sessA.id}`, "swarm"]);

    // Frame 0 (synchronous, before RPC resolves): clears old focusedSessionId, reveals stage, keeps swarm split
    const p1 = app.createNewSession({ cwd: PROJ_A });
    const pid1 = app.activeSessionId()!;
    expect(isOptimisticSessionId(pid1)).toBe(true);
    expect(app.route()).toBe("conversation");
    expect(app.focusedSessionId()).not.toBe(sessA.id);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", "swarm"]);
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toContain(`session:${sessA.id}`);
    expect(newSessionComposerFocusRequest()?.sessionId).toBe(pid1);
    const resolvedDock1 = resolveFocusedDockSession({
      layout: workbenchWindowRegistry.mainLayout(),
      route: app.route(),
      sessions: app.sessions(),
      activeSessionId: app.activeSessionId(),
      focusedSessionId: app.focusedSessionId(),
    });
    expect(resolvedDock1.effectiveRoute).toBe("conversation");
    expect(resolvedDock1.session?.id).toBe(pid1);

    // RPC resolves -> seamless ID swap, remaps unconsumed composer focus, no duplicate navigation
    gate1.resolve(makeSummary("real-1", PROJ_A));
    await p1;
    expect(app.activeSessionId()).toBe("real-1");
    expect(app.route()).toBe("conversation");
    expect(consumeNewSessionComposerFocus("real-1")).toBe(true);

    // 2. Same route ("conversation") with old session:<id> clicked back to front + stage dismissed
    app.focusSession(sessA.id);
    workbenchWindowRegistry.setMainLayout({
      center: {
        type: "split",
        axis: "horizontal",
        children: [
          { type: "tabs", panels: ["stage", `session:${sessA.id}`], activeIndex: 1 },
          { type: "tabs", panels: ["swarm"], activeIndex: 0 },
        ],
      },
    });
    expect(dismissStage(workbenchWindowRegistry.mainLayout())).toBe(true);
    expect(isStageDismissed()).toBe(true);

    const p2 = app.createNewSession({ cwd: PROJ_A });
    const pid2 = app.activeSessionId()!;
    expect(isOptimisticSessionId(pid2)).toBe(true);
    expect(isStageDismissed()).toBe(false);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", "swarm"]);
    expect(consumeNewSessionComposerFocus(pid2)).toBe(true);
    gate2.resolve(makeSummary("real-2", PROJ_A));
    await p2;
    expect(app.activeSessionId()).toBe("real-2");

    // 3. From Literature route with stage removed from layout -> re-inserts stage in center & preserves literature split
    app.setRoute("literature");
    const stripped = removePanelKey(workbenchWindowRegistry.mainLayout(), "stage")!;
    workbenchWindowRegistry.setMainLayout(stripped);
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).not.toContain("stage");

    const p3 = app.createNewSession({ cwd: PROJ_A });
    const pid3 = app.activeSessionId()!;
    expect(app.route()).toBe("conversation");
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toContain("stage");
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", "swarm"]);
    expect(consumeNewSessionComposerFocus(pid3)).toBe(true);
    gate3.resolve(makeSummary("real-3", PROJ_A));
    await p3;
    expect(app.activeSessionId()).toBe("real-3");
  } finally {
    cleanup();
  }
});

test("cross-project createNewSession prunes foreign session tabs (Item #562), clears foreign inspector, keeps sibling splits, and reveals stage", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    app.openSession(sessA.id);
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    workbenchWindowRegistry.movePanelToWindow("swarm", "main", "right");
    app.previewArtifact.set({ id: "file:a.R", title: "a.R", path: `${PROJ_A}/a.R`, loading: false, error: null });
    app.openJobLogInspector(
      { id: "job-4821", hostId: "host-hpc-01", projectDir: PROJ_A, name: "jobA", state: "running", progress: 0.5, elapsed: "1m" },
      "log A",
    );

    const gate = deferred<SessionSummary>();
    client.sessions.create = () => gate.promise;

    const pending = app.createNewSessionInProject(PROJ_B);
    const pid = app.activeSessionId()!;
    expect(isOptimisticSessionId(pid)).toBe(true);
    expect(app.activeCwd()).toBe(PROJ_B);
    expect(app.previewArtifact()).toBeNull();
    expect(app.customInspector()).toBeNull();
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).not.toContain(`session:${sessA.id}`);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", "swarm"]);

    gate.resolve(makeSummary("real-proj-b", PROJ_B));
    await pending;
    expect(app.activeSessionId()).toBe("real-proj-b");
    expect(app.activeCwd()).toBe(PROJ_B);
  } finally {
    cleanup();
  }
});

test("rapid double-click New Research with out-of-order backend responses never lets stale response overwrite latest focus", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    const d1 = deferred<SessionSummary>();
    const d2 = deferred<SessionSummary>();
    const d3 = deferred<SessionSummary>();
    const d4 = deferred<SessionSummary>();
    const queue = [d1, d2, d3, d4];
    let idx = 0;
    client.sessions.create = () => queue[idx++]!.promise;

    // Order A: #2 resolves FIRST, then stale #1 resolves LATE -> #2 must stay focused
    const p1 = app.createNewSession({ cwd: PROJ_A, botId: "bee" });
    const pid1 = app.activeSessionId()!;
    const p2 = app.createNewSession({ cwd: PROJ_B, botId: "dragonfly" });
    const pid2 = app.activeSessionId()!;
    expect(pid2).not.toBe(pid1);
    expect(newSessionComposerFocusRequest()?.sessionId).toBe(pid2);

    d2.resolve(makeSummary("real-latest-2", PROJ_B, "dragonfly"));
    await p2;
    expect(app.activeSessionId()).toBe("real-latest-2");
    expect(app.focusedSessionId()).toBe("real-latest-2");
    expect(app.activeCwd()).toBe(PROJ_B);
    expect(app.activeBot()).toBe("dragonfly");

    // Stale #1 resolves late -> updates list only, NEVER steals focus/cwd/bot
    d1.resolve(makeSummary("real-stale-1", PROJ_A, "bee"));
    await p1;
    expect(app.activeSessionId()).toBe("real-latest-2");
    expect(app.focusedSessionId()).toBe("real-latest-2");
    expect(app.activeCwd()).toBe(PROJ_B);
    expect(app.activeBot()).toBe("dragonfly");
    expect(app.sessions().some((s) => s.id === "real-stale-1")).toBe(true);
    expect(app.sessions().some((s) => s.id === "real-latest-2")).toBe(true);

    // Order B: #3 resolves FIRST while user is already on #4 -> #3 must NOT steal #4
    const p3 = app.createNewSession({ cwd: PROJ_A, botId: "bee" });
    const p4 = app.createNewSession({ cwd: PROJ_B, botId: "ant" });
    const pid4 = app.activeSessionId()!;
    d3.resolve(makeSummary("real-early-3", PROJ_A, "bee"));
    await p3;
    expect(app.activeSessionId()).toBe(pid4);
    expect(app.activeCwd()).toBe(PROJ_B);
    expect(app.activeBot()).toBe("ant");

    d4.resolve(makeSummary("real-latest-4", PROJ_B, "ant"));
    await p4;
    expect(app.activeSessionId()).toBe("real-latest-4");
    expect(app.focusedSessionId()).toBe("real-latest-4");
  } finally {
    cleanup();
  }
});

test("switching away mid-flight (to Settings, Dock session tab, or another session) prevents late create resolve from stealing focus", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    const dSettings = deferred<SessionSummary>();
    const dDockTab = deferred<SessionSummary>();
    const dSidebar = deferred<SessionSummary>();
    const gates = [dSettings, dDockTab, dSidebar];
    let i = 0;
    client.sessions.create = () => gates[i++]!.promise;

    // 1. User switches to Settings while create is in flight
    const pSettings = app.createNewSession({ cwd: PROJ_A });
    app.setRoute("settings");
    app.focusSession(null);
    dSettings.resolve(makeSummary("real-bg-settings", PROJ_A));
    await pSettings;
    expect(app.route()).toBe("settings");
    expect(app.focusedSessionId()).toBeNull();
    expect(app.activeSessionId()).toBe("real-bg-settings");
    expect(app.sessions().some((s) => s.id === "real-bg-settings")).toBe(true);
    expect(newSessionComposerFocusRequest()).toBeNull();

    // 2. User clicks an open Dock session:<id> tab while create is in flight (route stays "conversation")
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    const pDock = app.createNewSession({ cwd: PROJ_A });
    const pidDock = app.activeSessionId()!;
    // Simulate user switching back to the Dock session tab mid-flight
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    app.focusSession(sessA.id);
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual([`session:${sessA.id}`]);

    dDockTab.resolve(makeSummary("real-bg-dock", PROJ_A));
    await pDock;
    // Focus & active Dock tab MUST remain on sessA; stage silently swapped dead pidDock -> real-bg-dock
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual([`session:${sessA.id}`]);
    expect(app.activeSessionId()).toBe("real-bg-dock");
    expect(app.activeSessionId()).not.toBe(pidDock);

    // 3. User opens another session from sidebar mid-flight
    const pSide = app.createNewSession({ cwd: PROJ_A });
    app.openSession(sessA.id);
    dSidebar.resolve(makeSummary("real-bg-side", PROJ_A));
    await pSide;
    expect(app.activeSessionId()).toBe(sessA.id);
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(app.sessions().some((s) => s.id === "real-bg-side")).toBe(true);
  } finally {
    cleanup();
  }
});

test("background creation never steals desktop focus and leavingBlocked guard prevents reveal", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    app.setRoute("settings");
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    app.focusSession(sessA.id);
    expect(dismissStage(workbenchWindowRegistry.mainLayout())).toBe(true);
    clearNewSessionComposerFocus();

    const bgGate = deferred<SessionSummary>();
    client.sessions.create = () => bgGate.promise;

    // Background create: must NOT restore stage, change route, change focusedSessionId, or queue composer focus
    const pBg = app.createNewSession({ cwd: PROJ_B, title: "Background Job", background: true });
    expect(app.route()).toBe("settings");
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(isStageDismissed()).toBe(true);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual([`session:${sessA.id}`]);
    expect(newSessionComposerFocusRequest()).toBeNull();

    bgGate.resolve(makeSummary("real-bg-only", PROJ_B));
    await pBg;
    expect(app.route()).toBe("settings");
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(isStageDismissed()).toBe(true);
    expect(app.sessions().some((s) => s.id === "real-bg-only")).toBe(true);

    // leavingBlocked guard on knowledge screen blocks foreground createNewSession completely
    restoreStage();
    app.setRoute("knowledge");
    const unregGuard = app.registerNoteGuard(() => false);
    const beforeCount = app.sessions().length;
    const blockedRes = await app.createNewSession({ cwd: PROJ_A });
    expect(blockedRes).toBeUndefined();
    expect(app.route()).toBe("knowledge");
    expect(app.sessions().length).toBe(beforeCount);
    expect(newSessionComposerFocusRequest()).toBeNull();
    unregGuard();
  } finally {
    cleanup();
  }
});

test("creation failure exposes inline retry and dismiss recovery without leaking handlers", async () => {
  const { app, client, cleanup } = mountAppWithDock();
  try {
    await new Promise((r) => setTimeout(r, 30));
    let failNext = true;
    client.sessions.create = async (input) => {
      if (failNext) throw new Error("backend RPC timeout");
      return makeSummary("real-after-retry", input.cwd);
    };

    // 1. Fail -> Retry -> Succeed
    await app.createNewSession({ cwd: PROJ_A });
    const pidRetry = app.activeSessionId()!;
    expect(isOptimisticSessionId(pidRetry)).toBe(true);
    expect(app.optimisticEntry(pidRetry)?.status).toBe("error");
    expect(app.optimisticEntry(pidRetry)?.errorMessage).toBe("backend RPC timeout");
    expect(hasOptimisticDismiss(pidRetry)).toBe(true);
    expect(app.sessions().find((s) => s.id === pidRetry)?.running).toBe(false);

    failNext = false;
    app.retryOptimisticSession(pidRetry);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.activeSessionId()).toBe("real-after-retry");
    expect(app.optimisticEntry(pidRetry)).toBeNull();
    expect(hasOptimisticDismiss(pidRetry)).toBe(false);

    // 2. Fail -> Inline Dismiss -> cleans up & falls back to home
    failNext = true;
    await app.createNewSession({ cwd: PROJ_A });
    const pidDismiss = app.activeSessionId()!;
    expect(app.optimisticEntry(pidDismiss)?.status).toBe("error");
    expect(hasOptimisticDismiss(pidDismiss)).toBe(true);

    expect(triggerOptimisticDismiss(pidDismiss)).toBe(true);
    expect(hasOptimisticDismiss(pidDismiss)).toBe(false);
    expect(app.optimisticEntry(pidDismiss)).toBeNull();
    expect(app.sessions().some((s) => s.id === pidDismiss)).toBe(false);
    expect(app.activeSessionId()).toBeNull();
    expect(app.route()).toBe("home");
  } finally {
    cleanup();
  }
});

test("E2E: clicking sidebar New Research and pressing Cmd+N immediately reveal stage, preserve sibling splits, and auto-focus composer input", async () => {
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Open a sibling split (squadron) on the right and stack an existing session:<id> tab in front of stage
  await app.rightClick("id:dock-tab-stage");
  await app.waitFor("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.press("id:dock-tab-menu-stage-item-open-panel-squadron");
  await app.waitFor("id:dock-tab-squadron");

  // Navigate stage to Settings, then open an old session tab on top of stage
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:screen-settings");
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:dock-tab-session:sess-lung-gut-01");
  for (let i = 0; i < 3 && app.shows("id:review-later"); i++) await app.press("id:review-later");
  expect(app.shows("id:dock-conversation-sess-lung-gut-01")).toBe(true);

  // Click sidebar "新建研究" -> MUST immediately reveal stage conversation (NOT stay on old session tab), keep sibling squadron split, and auto-focus input
  await app.press("id:sidebar-new-session");
  await app.waitFor("id:screen-conversation");
  expect(app.shows("id:dock-tab-squadron")).toBe(true);
  expect(app.shows("id:dock-live-squadron")).toBe(true);
  expect(app.shows("id:dock-conversation-sess-lung-gut-01")).toBe(false);
  await app.waitFor("id:conversation-input");

  // Type directly via keyboard WITHOUT clicking the input -> proves composer auto-focused!
  await app.keyboard.press("x");
  await app.waitUntil(() => (app.value("id:conversation-input") ?? "").includes("x"));
  expect(app.value("id:conversation-input")).toContain("x");

  // Switch back to the old session:<id> tab in front, then press Cmd+N -> MUST reveal stage again & auto-focus composer
  await app.press("id:dock-tab-session:sess-lung-gut-01");
  await app.waitFor("id:dock-conversation-sess-lung-gut-01");
  await app.keyboard.press("mod+n");
  await app.waitFor("id:screen-conversation");
  expect(app.shows("id:dock-conversation-sess-lung-gut-01")).toBe(false);
  expect(app.shows("id:dock-live-squadron")).toBe(true);

  await app.keyboard.press("z");
  await app.waitUntil(() => (app.value("id:conversation-input") ?? "").includes("z"));
  expect(app.value("id:conversation-input")).toContain("z");
});

test("regression: cross-project pruning closes foreign optimistic tabs, leavingBlocked blocks Dock tab opening, and dismissing optimistic while focused elsewhere resets stage route to home", async () => {
  const registry = createWorkbenchWindowRegistry();
  registry.setMainLayout({
    center: {
      type: "split",
      axis: "horizontal",
      children: [{ type: "tabs", panels: ["stage", "session:optimistic-foreign"], activeIndex: 1 }],
    },
  });
  const sessions: SessionSummary[] = [
    { id: "optimistic-foreign", title: "A", cwd: PROJ_A, botId: "bee", updatedAt: 1, messageCount: 0, running: true },
    { id: "sess-b", title: "B", cwd: PROJ_B, botId: "bee", updatedAt: 2, messageCount: 1, running: false },
  ];
  const closed = pruneCrossProjectSessionTabs(registry, PROJ_B, sessions);
  expect(closed).toBe(1);
  expect(collectLayoutPanelKeys(registry.mainLayout())).not.toContain("session:optimistic-foreign");

  // Dismissing optimistic session while another Dock session is focused must not strand stage on blank conversation route
  const mock = createMockFixtureDriver();
  mock.sessions.create = async () => { throw new Error("network down"); };
  const { app, cleanup } = mountAppWithDock(mock);
  try {
    // routeSessionSelection must NOT open a Dock tab when onSelectSessionTab returns false (leavingBlocked)
    let fallbackCalled = false;
    routeSessionSelection({
      registry,
      sessionId: "sess-b",
      sessions,
      compact: false,
      onSelectSession: () => { fallbackCalled = true; },
      onSelectSessionTab: () => false,
    });
    expect(fallbackCalled).toBe(false);
    expect(collectLayoutPanelKeys(registry.mainLayout())).not.toContain("session:sess-b");

    await app.createNewSession({ cwd: PROJ_A, title: "fail-on-stage" });
    const failedPid = app.activeSessionId()!;
    expect(isOptimisticSessionId(failedPid)).toBe(true);
    app.focusSession("sess-other");
    app.dismissOptimisticSession(failedPid);
    expect(app.activeSessionId()).toBeNull();
    expect(app.route()).toBe("home");
    expect(app.focusedSessionId()).toBe("sess-other");
  } finally {
    cleanup();
  }
});
