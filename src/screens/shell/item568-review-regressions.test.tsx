import { signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { expect, open, test } from "nsh/test";
import { createDroneApp } from "../../app/use-drone-app";
import { inspectorTargetSessionId, runCompactContextForInspector } from "../../app/session-focus-helpers";
import { registerDroneDockPanels } from "../../app/DockPanelRegistry";
import type { ContextUsageSnapshot, ProjectSpace, SessionSummary } from "../../client/types";
import { createMockFixtureDriver } from "../../../tests/mocks/mock-driver";
import { deserializeDockState, serializeDockState } from "./dock-layout-storage";
import { computeCenteredTabSlotWidths, findCornerTabGroups } from "./dock-tab-bar-chrome";
import {
  bindSessionTabPruning,
  createMainDockActions,
  openSessionTabInMain,
  pruneCrossProjectSessionTabs,
  resolveFocusedDockSession,
  routeSessionSelection,
  sessionIdForActivatedPanel,
} from "./main-dock-actions";
import { buildMergedDockTabMenuGroups } from "./session-tab-menu";
import { dismissStage, isStageDismissed, restoreStage } from "./stage-dismiss";
import { collectActiveLayoutPanelKeys, collectLayoutPanelKeys, stripSessionPanelKeys } from "./window-layout-ops";
import { createWorkbenchWindowRegistry, workbenchWindowRegistry } from "./workbench-window-registry";

const APP = "../../../__app_harness__.tsx";
const PROJ_A = "/research/lung-gut-atlas";
const PROJ_B = "/research/virome-pipeline";

const PROJECTS: readonly ProjectSpace[] = [
  { id: "p-a", name: "Proj A", cwd: PROJ_A, trusted: true, sessionCount: 1, goals: [] },
  { id: "p-b", name: "Proj B", cwd: PROJ_B, trusted: true, sessionCount: 1, goals: [] },
];

const SESS_A: SessionSummary = {
  id: "s-a", title: "Session A", cwd: PROJ_A, botId: "bee", updatedAt: 1000, messageCount: 4, running: false,
};
const SESS_A2: SessionSummary = {
  id: "s-a2", title: "Session A2", cwd: PROJ_A, botId: "beetle", updatedAt: 1500, messageCount: 2, running: false,
};
const SESS_B: SessionSummary = {
  id: "s-b", title: "Session B", cwd: PROJ_B, botId: "beetle", updatedAt: 2000, messageCount: 3, running: false,
};

test("Item #562 isolation: pruneCrossProjectSessionTabs closes foreign sessions, fails closed on empty cwd, and restores stage", () => {
  restoreStage();
  const reg = createWorkbenchWindowRegistry();
  openSessionTabInMain(reg, "s-a", "Session A");
  openSessionTabInMain(reg, "s-b", "Session B");
  expect(dismissStage(reg.mainLayout())).toBe(true);
  expect(isStageDismissed()).toBe(true);

  // Switch to Project B -> s-a pruned, s-b kept inactive, stage restored & focused
  const closed = pruneCrossProjectSessionTabs(reg, PROJ_B, [SESS_A, SESS_B], PROJECTS);
  expect(closed).toBe(1);
  expect(isStageDismissed()).toBe(false);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "session:s-b"]);
  expect(collectActiveLayoutPanelKeys(reg.mainLayout())).toEqual(["stage"]);

  // Switch to empty cwd -> fail-closed: all session tabs pruned
  const closedEmpty = pruneCrossProjectSessionTabs(reg, "", [SESS_A, SESS_B], PROJECTS);
  expect(closedEmpty).toBe(1);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage"]);
});

test("Item #562 isolation: DroneApp openProjectSpace/selectProjectCwd prunes cross-project Dock tabs and focusSession syncs activeSessionId", async () => {
  const mock = createMockFixtureDriver();
  const app = createDroneApp({ kind: "custom", client: mock });
  const unregister = registerDroneDockPanels({
    app,
    linkage: {} as never,
    stageWidth: () => 900,
    literatureRevision: () => 0,
    pendingProposalsCount: () => 0,
    onRevealSession: () => {},
    onOpenNoteInKnowledge: () => {},
    onBumpLiteratureRevision: () => {},
  });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    const sessB = app.sessions().find((s) => s.cwd === PROJ_B)!;
    expect(sessA).toBeDefined();
    expect(sessB).toBeDefined();

    // Start on projects route, open Project A session tab (keeps route === "projects")
    app.setRoute("projects");
    openSessionTabInMain(workbenchWindowRegistry, sessA.id, sessA.title);
    app.openSession(sessA.id, { keepRoute: true });
    app.focusSession(sessA.id);
    app.todos.set([{ id: "t1", label: "proj A todo", done: false }]);
    expect(app.route()).toBe("projects");
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual([`session:${sessA.id}`]);

    // Switching focus to Project B session tab while route !== "conversation" must clear Project A todos & sync activeSessionId
    openSessionTabInMain(workbenchWindowRegistry, sessB.id, sessB.title);
    app.focusSession(sessB.id);
    expect(app.activeSessionId()).toBe(sessB.id);
    expect(app.focusedSessionId()).toBe(sessB.id);
    expect(app.todos()).toEqual([]);
    expect(app.activeCwd()).toBe(PROJ_B);

    // Open Project A while already on projects route -> Project B session tab MUST be pruned & stage MUST become active!
    app.openProjectSpace(PROJ_A);
    expect(app.route()).toBe("projects");
    expect(app.activeCwd()).toBe(PROJ_A);
    expect(app.activeSessionId()).toBeNull();
    expect(app.focusedSessionId()).toBeNull();
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).not.toContain(`session:${sessB.id}`);
    expect(collectActiveLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage"]);
  } finally {
    for (const key of collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())) {
      if (key.startsWith("session:")) workbenchWindowRegistry.closePanel(key);
    }
    unregister();
    app.dispose();
  }
});

test("resolveFocusedDockSession & createMainDockActions track active tab visibility and closing last session tab", () => {
  const layoutStageActive: DockAreaLayout = {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage", "session:s-a"], activeIndex: 0 }] },
  };
  // Hidden session:s-a behind stage must NOT flip effectiveRoute to conversation
  const onHome = resolveFocusedDockSession({
    layout: layoutStageActive, route: "home", sessions: [SESS_A], activeSessionId: "s-a", focusedSessionId: "s-a",
  });
  expect(onHome.effectiveRoute).toBe("home");
  expect(onHome.session).toBeNull();

  // Active session:s-a flips effectiveRoute to conversation
  const layoutSessActive: DockAreaLayout = {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage", "session:s-a"], activeIndex: 1 }] },
  };
  const onSess = resolveFocusedDockSession({
    layout: layoutSessActive, route: "home", sessions: [SESS_A], activeSessionId: "s-a", focusedSessionId: "s-a",
  });
  expect(onSess.effectiveRoute).toBe("conversation");
  expect(onSess.session?.id).toBe("s-a");

  // sessionIdForActivatedPanel ignores stage when route !== "conversation"
  expect(sessionIdForActivatedPanel("stage", "s-a", "home")).toBeNull();
  expect(sessionIdForActivatedPanel("stage", "s-a", "conversation")).toBe("s-a");
  expect(sessionIdForActivatedPanel("session:s-b", "s-a", "home")).toBe("s-b");

  // Same-project close fallback: closing session:s-a2 focuses remaining active session:s-a; closing last session clears focus
  const reg = createWorkbenchWindowRegistry();
  openSessionTabInMain(reg, "s-a", "A");
  openSessionTabInMain(reg, "s-a2", "A2");
  const events: string[] = [];
  const actions = createMainDockActions({
    registry: reg,
    isLocked: () => false,
    sessions: () => [SESS_A, SESS_A2],
    activeSessionId: () => "s-a2",
    route: () => "home",
    closeDockPanel: () => {},
    onFocusSession: (id) => events.push(`focus:${id}`),
    onClearFocusedSession: () => events.push("clear"),
  });
  actions.close("session:s-a2");
  actions.close("session:s-a");
  actions.panelActivated("stage");
  expect(events).toEqual(["focus:s-a", "clear", "clear"]);
});

test("bindSessionTabPruning prunes last deleted session (empty list) and sessions in secondary windows", () => {
  const reg = createWorkbenchWindowRegistry();
  openSessionTabInMain(reg, "s-a", "A");
  reg.openPanelInSecondaryWindow("session:s-b", { sessionId: "s-b", title: "B" });
  expect(reg.ownerOf("session:s-a")).toBe("main");
  expect(reg.ownerOf("session:s-b")).not.toBeNull();

  const sessionsSig = signal<readonly SessionSummary[]>([SESS_A, SESS_B]);
  const routeSig = signal("home");
  const pruned: string[] = [];
  bindSessionTabPruning(reg, sessionsSig, routeSig, () => false, (id) => pruned.push(id));

  // Archive s-b in secondary window -> pruned & secondary window closed
  sessionsSig.set([SESS_A, { ...SESS_B, archived: true }]);
  expect(reg.ownerOf("session:s-b")).toBeNull();
  expect(reg.secondaryWindows().length).toBe(0);

  // Delete last remaining session s-a (sessions becomes []) -> must still prune!
  sessionsSig.set([]);
  expect(reg.ownerOf("session:s-a")).toBeNull();
  expect(pruned).toEqual(["s-b", "s-a"]);
});

test("dockState.v1 persistence strips session:<id> keys and deserializes legacy state losslessly", () => {
  const fullWithSessions: DockAreaLayout = {
    center: {
      type: "split",
      axis: "horizontal",
      children: [{ type: "tabs", panels: ["stage", "session:s-a", "session:s-b"], activeIndex: 2 }],
    },
    bottom: { layout: { type: "tabs", panels: ["terminal"], activeIndex: 0 }, size: 220, open: true, collapsible: true },
  };
  const standardOnly = stripSessionPanelKeys(fullWithSessions)!;
  const serialized = serializeDockState({ version: 1, locked: false, layout: standardOnly });
  expect(serialized).not.toContain("session:");

  // Direct serializeDockState even on raw layout containing session:<id> strips it safely
  const rawSerialized = serializeDockState({ version: 1, locked: true, layout: fullWithSessions });
  expect(rawSerialized).not.toContain("session:");

  // Legacy v1 JSON round-trips cleanly
  const legacyRaw = JSON.stringify({
    version: 1,
    locked: false,
    layout: {
      center: {
        type: "split",
        axis: "horizontal",
        children: [{ type: "tabs", panels: ["stage", "literature"], activeIndex: 1 }],
      },
    },
  });
  const parsed = deserializeDockState(legacyRaw);
  expect(parsed).not.toBeNull();
  expect(parsed!.locked).toBe(false);
  expect(collectLayoutPanelKeys(parsed!.layout)).toEqual(["stage", "literature"]);
});

test("merged Dock tab menu respects locked state and isolates danger delete group", () => {
  const lockedGroups = buildMergedDockTabMenuGroups(
    "session:s-a",
    {
      openPanels: new Set(["stage"]),
      locked: true,
      isZh: true,
      onSplitPanel: () => {},
      onTogglePanel: () => {},
      onTearOutPanel: () => {},
      onClosePanel: () => {},
      onToggleLocked: () => {},
      onResetLayout: () => {},
      stageClosable: true,
    },
    { session: SESS_A, groupPanels: ["stage", "session:s-a", "session:s-b"] },
  );
  const items = lockedGroups.flat();
  expect(items.find((i) => i.id === "split-right")?.disabled).toBe(true);
  expect(items.find((i) => i.id === "split-down")?.disabled).toBe(true);
  expect(items.find((i) => i.id === "open-window-s-a")?.disabled).toBe(true);
  expect(items.some((i) => i.id === "close-panel")).toBe(false);
  expect(items.some((i) => i.id === "close-others-session:s-a")).toBe(false);

  // Calling locked open-window onSelect is a strict no-op (must not spawn a secondary window)
  const beforeWins = workbenchWindowRegistry.secondaryWindows().length;
  items.find((i) => i.id === "open-window-s-a")?.onSelect?.();
  expect(workbenchWindowRegistry.secondaryWindows().length).toBe(beforeWins);

  // Last group is strictly the isolated danger delete action
  const lastGroup = lockedGroups[lockedGroups.length - 1]!;
  expect(lastGroup.length).toBe(1);
  expect(lastGroup[0]!.danger).toBe(true);
  expect(lastGroup[0]!.id).toBe("delete-s-a");
});

test("computeCenteredTabSlotWidths never clips action buttons, never produces NaN/Infinity/negative, and respects edge docks", () => {
  // Normal wide pane: exact symmetric centering
  expect(computeCenteredTabSlotWidths({ paneWidth: 616, tabsWidth: 100, minLeft: 96, minRight: 30 })).toEqual({
    leftWidth: 250,
    rightWidth: 250,
  });

  // Narrow pane with overflowing multi-tabs: [◧] (96) and [◨] (30) are preserved intact while tabs scroll
  const overflow = computeCenteredTabSlotWidths({ paneWidth: 360, tabsWidth: 480, minLeft: 96, minRight: 30 });
  expect(overflow.leftWidth).toBe(96);
  expect(overflow.rightWidth).toBe(30);

  // Ultra-narrow pane (< minLeft + minRight): non-negative finite widths summing <= inner
  const ultra = computeCenteredTabSlotWidths({ paneWidth: 96, tabsWidth: 200, minLeft: 96, minRight: 30 });
  expect(ultra.leftWidth).toBeGreaterThanOrEqual(0);
  expect(ultra.rightWidth).toBeGreaterThanOrEqual(0);
  expect(ultra.leftWidth + ultra.rightWidth).toBeLessThanOrEqual(80);

  // Non-finite / negative inputs never produce NaN, Infinity, or negatives
  for (const bad of [
    { paneWidth: Number.NaN, tabsWidth: Number.POSITIVE_INFINITY, minLeft: -10, minRight: Number.NaN },
    { paneWidth: -200, tabsWidth: -50, minLeft: 96, minRight: 30 },
    { paneWidth: Number.POSITIVE_INFINITY, tabsWidth: 100, minLeft: 0, minRight: 30 },
  ]) {
    const res = computeCenteredTabSlotWidths(bad);
    expect(Number.isFinite(res.leftWidth) && res.leftWidth >= 0).toBe(true);
    expect(Number.isFinite(res.rightWidth) && res.rightWidth >= 0).toBe(true);
  }

  // Open left/right edge docks own the outer top-left / top-right corners
  const withEdges: DockAreaLayout = {
    center: { type: "split", axis: "horizontal", children: [{ type: "tabs", panels: ["stage"] }] },
    left: { layout: { type: "tabs", panels: ["literature"] }, size: 280, open: true },
    right: { layout: { type: "tabs", panels: ["knowledge"] }, size: 280, open: true },
  };
  const corners = findCornerTabGroups(withEdges);
  expect([...corners.topLeftPanels]).toEqual(["literature"]);
  expect([...corners.topRightPanels]).toEqual(["knowledge"]);
  expect([...corners.topRowPanels].sort()).toEqual(["knowledge", "literature", "stage"]);
});

test("E2E: opening a session from Settings shows inspector toggle/rail; switching back to stage tab hides them", async () => {
  const app = await open(APP, { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");

  // Navigate to Settings: no inspector toggle
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:screen-settings");
  expect(app.shows("id:topbar-toggle-inspector")).toBe(false);

  // Open a session tab while stage stays on Settings: inspector toggle & conversation-rail MUST appear
  await app.press("id:sidebar-session-open-sess-lung-gut-01");
  await app.waitFor("id:dock-tab-session:sess-lung-gut-01");
  for (let i = 0; i < 3 && app.shows("id:review-later"); i++) await app.press("id:review-later");
  await app.waitFor("id:topbar-toggle-inspector");
  await app.waitFor("id:conversation-rail");

  // Switch back to stage tab (Settings): inspector toggle & conversation-rail MUST hide cleanly
  await app.press("id:dock-tab-stage");
  await app.waitFor("id:screen-settings");
  await app.waitUntil(() => !app.shows("id:topbar-toggle-inspector"));
  expect(app.shows("id:conversation-rail")).toBe(false);
});

test("I568 security #1: cross-project sidebar session selection prunes Project A before opening B and closing B never snaps back to A", async () => {
  const mock = createMockFixtureDriver();
  const app = createDroneApp({ kind: "custom", client: mock });
  const unregister = registerDroneDockPanels({
    app,
    linkage: {} as never,
    stageWidth: () => 900,
    literatureRevision: () => 0,
    pendingProposalsCount: () => 0,
    onRevealSession: () => {},
    onOpenNoteInKnowledge: () => {},
    onBumpLiteratureRevision: () => {},
  });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA = app.sessions().find((s) => s.cwd === PROJ_A)!;
    const sessB = app.sessions().find((s) => s.cwd === PROJ_B)!;
    app.setRoute("projects");

    const selectFromSidebar = (sessionId: string) =>
      routeSessionSelection({
        registry: workbenchWindowRegistry,
        sessionId,
        sessions: app.sessions(),
        compact: false,
        onSelectSession: (id) => app.focusSession(id),
        onSelectSessionTab: (id) => {
          app.openSession(id, { keepRoute: app.route() !== "conversation" });
          app.focusSession(id);
        },
      });

    selectFromSidebar(sessA.id);
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", `session:${sessA.id}`]);
    expect(app.activeCwd()).toBe(PROJ_A);

    // Selecting Project B session from sidebar MUST prune Project A tab BEFORE inserting B
    selectFromSidebar(sessB.id);
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage", `session:${sessB.id}`]);
    expect(app.activeCwd()).toBe(PROJ_B);

    // Closing Project B tab MUST NOT jump back to Project A
    const events: string[] = [];
    const actions = createMainDockActions({
      registry: workbenchWindowRegistry,
      isLocked: () => false,
      sessions: () => app.sessions(),
      activeSessionId: () => app.activeSessionId(),
      route: () => app.route(),
      closeDockPanel: () => {},
      onFocusSession: (id) => { events.push(`focus:${id}`); app.focusSession(id); },
      onClearFocusedSession: () => { events.push("clear"); app.focusSession(null); },
    });
    actions.close(`session:${sessB.id}`);
    expect(events).toEqual(["clear"]);
    expect(app.activeCwd()).toBe(PROJ_B);
    expect(app.focusedSessionId()).toBeNull();
    expect(collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())).toEqual(["stage"]);
  } finally {
    for (const key of collectLayoutPanelKeys(workbenchWindowRegistry.mainLayout())) {
      if (key.startsWith("session:")) workbenchWindowRegistry.closePanel(key);
    }
    unregister();
    app.dispose();
  }
});

test("I568 security #2: on conversation route, focusing A aligns inspector target, clears stale state, and rejects B async write-backs", async () => {
  const mock = createMockFixtureDriver();
  let resolveCtxB!: (u: ContextUsageSnapshot) => void;
  let resolveCtxA!: (u: ContextUsageSnapshot) => void;
  const origContextUsage = mock.sessions.contextUsage.bind(mock.sessions);
  mock.sessions.contextUsage = (sessionId: string) => {
    if (sessionId === "s-a-same") return new Promise((r) => { resolveCtxA = r; });
    if (sessionId === "s-b-same") return new Promise((r) => { resolveCtxB = r; });
    return origContextUsage(sessionId);
  };
  const app = createDroneApp({ kind: "custom", client: mock });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA: SessionSummary = { id: "s-a-same", title: "Same A", cwd: PROJ_A, botId: "bee", updatedAt: 3000, messageCount: 2, running: false };
    const sessB: SessionSummary = { id: "s-b-same", title: "Same B", cwd: PROJ_A, botId: "beetle", updatedAt: 4000, messageCount: 5, running: false };
    app.sessions.update((list) => [sessA, sessB, ...list]);

    // Open B in conversation stage, populate B's inspector state
    app.openSession(sessB.id);
    expect(app.route()).toBe("conversation");
    app.stageSummary.set("B running stage");
    app.todos.set([{ id: "tb", label: "B todo", done: false }]);
    app.syncContextUsage(sessB.id, { usedTokens: 9000, maxTokens: 100000, ratio: 0.09 });

    // Focus A while keeping stage on B: activeSessionId stays B, focusedSessionId becomes A
    app.focusSession(sessA.id);
    expect(app.activeSessionId()).toBe(sessB.id);
    expect(app.focusedSessionId()).toBe(sessA.id);
    expect(inspectorTargetSessionId(app.focusedSessionId(), app.activeSessionId())).toBe(sessA.id);
    expect(app.stageSummary()).toBeUndefined();
    expect(app.todos()).toEqual([]);
    expect(app.contextUsage().usedTokens).toBe(0);

    // Late write-backs from B MUST be rejected; A's write-backs MUST be accepted
    app.syncContextUsage(sessB.id, { usedTokens: 55555, maxTokens: 100000, ratio: 0.55 });
    app.syncSessionTodos(sessB.id, [{ content: "stale B todo", status: "pending" }]);
    expect(app.contextUsage().usedTokens).toBe(0);
    expect(app.todos()).toEqual([]);

    resolveCtxB?.({ usedTokens: 77777, maxTokens: 100000, ratio: 0.77 });
    resolveCtxA?.({ usedTokens: 1234, maxTokens: 100000, ratio: 0.012 });
    await new Promise((r) => setTimeout(r, 20));
    expect(app.contextUsage().usedTokens).toBe(1234);

    app.syncSessionTodos(sessA.id, [{ content: "A todo", status: "completed" }]);
    expect(app.todos()).toEqual([{ id: "todo-0", label: "A todo", done: true, status: "completed" }]);

    // Triggering /compact through the shared inspector helper MUST target A (not stage's B)
    mock.sessions.contextUsage = origContextUsage;
    const sent: Array<{ sid: string; text: string }> = [];
    const origSend = mock.sessions.send.bind(mock.sessions);
    mock.sessions.send = (sid, text, attachments, opts) => {
      sent.push({ sid, text });
      return Promise.resolve({ messageId: "m-compact" } as Awaited<ReturnType<typeof origSend>>);
    };
    let compacting = false;
    const ok = await runCompactContextForInspector({
      focusedSessionId: app.focusedSessionId(),
      activeSessionId: app.activeSessionId(),
      sessions: app.sessions(),
      isCompacting: () => compacting,
      setCompacting: (v) => { compacting = v; },
      client: app.client(),
      modelRef: app.selectedModelId(),
      syncContextUsage: app.syncContextUsage,
    });
    expect(ok).toBe(true);
    expect(sent).toEqual([{ sid: sessA.id, text: "/compact" }]);
  } finally {
    app.dispose();
  }
});

test("I568 security #3: switching same-project session or returning to stage closes att: preview (and invalidates in-flight read) while keeping file: preview", async () => {
  const mock = createMockFixtureDriver();
  let resolveAttA!: (text: string) => void;
  const origReadFile = mock.workspace.readFile.bind(mock.workspace);
  mock.workspace.readFile = (path: string) => {
    if (path.endsWith("slow-a.txt")) return new Promise((r) => { resolveAttA = r; });
    return origReadFile(path);
  };
  const app = createDroneApp({ kind: "custom", client: mock });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA: SessionSummary = { id: "att-s-a", title: "Att A", cwd: PROJ_A, botId: "bee", updatedAt: 3000, messageCount: 2, running: false };
    const sessB: SessionSummary = { id: "att-s-b", title: "Att B", cwd: PROJ_A, botId: "beetle", updatedAt: 4000, messageCount: 3, running: false };
    app.sessions.update((list) => [sessA, sessB, ...list]);
    app.setRoute("projects");
    app.openSession(sessA.id, { keepRoute: true });
    app.focusSession(sessA.id);

    // 1. Project-level file: preview MUST stay open across same-project session switch and focusSession(null)
    app.openFilePreview({ name: "README.md", path: "README.md", kind: "file" });
    expect(app.previewArtifact()?.id).toBe("file:README.md");
    app.focusSession(sessB.id);
    expect(app.previewArtifact()?.id).toBe("file:README.md");
    app.focusSession(null);
    expect(app.previewArtifact()?.id).toBe("file:README.md");

    // 2. Session A att: preview with in-flight read closes on focus switch to B and does NOT repopulate
    app.focusSession(sessA.id);
    app.openAttachmentPreview({ id: "a1", name: "slow-a.txt", path: `${PROJ_A}/slow-a.txt`, kind: "file" }, sessA.id);
    expect(app.previewArtifact()?.id).toBe("att:a1");
    expect(app.previewArtifact()?.sessionId).toBe(sessA.id);

    app.focusSession(sessB.id);
    expect(app.previewArtifact()).toBeNull();
    resolveAttA?.("stale attachment bytes");
    await new Promise((r) => setTimeout(r, 20));
    expect(app.previewArtifact()).toBeNull();

    // 3. Session B att: preview closes when returning to stage (focusSession(null))
    app.openAttachmentPreview({ id: "b1", name: "README.md", path: `${PROJ_A}/README.md`, kind: "file" }, sessB.id);
    expect(app.previewArtifact()?.id).toBe("att:b1");
    app.focusSession(null);
    expect(app.previewArtifact()).toBeNull();

    // 4. Same-project sidebar openSession switching from B to A also closes B's att: preview
    app.focusSession(sessB.id);
    app.openAttachmentPreview({ id: "b2", name: "README.md", path: `${PROJ_A}/README.md`, kind: "file" }, sessB.id);
    expect(app.previewArtifact()?.id).toBe("att:b2");
    app.openSession(sessA.id, { keepRoute: true });
    expect(app.previewArtifact()).toBeNull();
  } finally {
    app.dispose();
  }
});

test("I568 r2 security #1: conversation route focusSession(null) -> focusSession(B) clears A state and refreshes B", async () => {
  const mock = createMockFixtureDriver();
  const contextCalls: string[] = [];
  mock.sessions.contextUsage = (sessionId: string) => {
    contextCalls.push(sessionId);
    if (sessionId === "r2-b") return Promise.resolve({ usedTokens: 4321, maxTokens: 100000, ratio: 0.043 });
    return Promise.resolve({ usedTokens: 1234, maxTokens: 100000, ratio: 0.012 });
  };
  const app = createDroneApp({ kind: "custom", client: mock });
  try {
    await new Promise((r) => setTimeout(r, 30));
    const sessA: SessionSummary = { id: "r2-a", title: "R2 A", cwd: PROJ_A, botId: "bee", updatedAt: 3000, messageCount: 2, running: false };
    const sessB: SessionSummary = { id: "r2-b", title: "R2 B", cwd: PROJ_A, botId: "beetle", updatedAt: 4000, messageCount: 5, running: false };
    app.sessions.update((list) => [sessA, sessB, ...list]);
    app.openSession(sessB.id);
    app.focusSession(sessA.id);
    await new Promise((r) => setTimeout(r, 20));
    app.stageSummary.set("A stage");
    app.todos.set([{ id: "todo-a", label: "A todo", done: false }]);
    expect(app.contextUsage().usedTokens).toBe(1234);

    // Clear focus (e.g. activating terminal tab) -> must immediately clear A data and refresh stage session B
    contextCalls.length = 0;
    app.focusSession(null);
    expect(app.focusedSessionId()).toBeNull();
    expect(app.activeSessionId()).toBe(sessB.id);
    expect(app.stageSummary()).toBeUndefined();
    expect(app.todos()).toEqual([]);
    expect(contextCalls).toEqual([sessB.id]);
    await new Promise((r) => setTimeout(r, 20));
    expect(app.contextUsage().usedTokens).toBe(4321);

    // Focusing B explicitly afterwards stays clean on B
    app.focusSession(sessB.id);
    expect(app.focusedSessionId()).toBe(sessB.id);
    expect(app.contextUsage().usedTokens).toBe(4321);
  } finally {
    app.dispose();
  }
});

test("I568 r2 security #2: archiving or deleting focused session A while stage shows B clears A att: preview and refreshes B", async () => {
  for (const mode of ["archive", "delete"] as const) {
    const mock = createMockFixtureDriver();
    const contextCalls: string[] = [];
    mock.sessions.contextUsage = (sessionId: string) => {
      contextCalls.push(sessionId);
      if (sessionId === `r2-${mode}-b`) return Promise.resolve({ usedTokens: 6789, maxTokens: 100000, ratio: 0.068 });
      return Promise.resolve({ usedTokens: 1111, maxTokens: 100000, ratio: 0.011 });
    };
    const app = createDroneApp({ kind: "custom", client: mock });
    try {
      await new Promise((r) => setTimeout(r, 30));
      const sessA: SessionSummary = { id: `r2-${mode}-a`, title: "A", cwd: PROJ_A, botId: "bee", updatedAt: 3000, messageCount: 2, running: false };
      const sessB: SessionSummary = { id: `r2-${mode}-b`, title: "B", cwd: PROJ_A, botId: "beetle", updatedAt: 4000, messageCount: 5, running: false };
      app.sessions.update((list) => [sessA, sessB, ...list]);
      app.openSession(sessB.id);
      app.focusSession(sessA.id);
      await new Promise((r) => setTimeout(r, 20));
      app.stageSummary.set("A stage");
      app.todos.set([{ id: "todo-a", label: "A todo", done: false }]);
      app.openAttachmentPreview({ id: `${mode}-att`, name: "README.md", path: `${PROJ_A}/README.md`, kind: "file" }, sessA.id);
      expect(app.previewArtifact()?.id).toBe(`att:${mode}-att`);

      contextCalls.length = 0;
      if (mode === "archive") await app.archiveSession(sessA.id);
      else await app.deleteSession(sessA.id);

      expect(app.focusedSessionId()).toBeNull();
      expect(app.activeSessionId()).toBe(sessB.id);
      expect(app.previewArtifact()).toBeNull();
      expect(app.stageSummary()).toBeUndefined();
      expect(app.todos()).toEqual([]);
      expect(contextCalls).toEqual([sessB.id]);
      await new Promise((r) => setTimeout(r, 20));
      expect(app.contextUsage().usedTokens).toBe(6789);
    } finally {
      app.dispose();
    }
  }
});
