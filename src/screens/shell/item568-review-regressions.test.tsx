import { signal } from "nsh";
import type { DockAreaLayout } from "nsh/base";
import { expect, open, test } from "nsh/test";
import { createDroneApp } from "../../app/use-drone-app";
import { registerDroneDockPanels } from "../../app/DockPanelRegistry";
import type { ProjectSpace, SessionSummary } from "../../client/types";
import { createMockFixtureDriver } from "../../../tests/mocks/mock-driver";
import { deserializeDockState, serializeDockState } from "./dock-layout-storage";
import { computeCenteredTabSlotWidths, findCornerTabGroups } from "./dock-tab-bar-chrome";
import {
  bindSessionTabPruning,
  createMainDockActions,
  openSessionTabInMain,
  pruneCrossProjectSessionTabs,
  resolveFocusedDockSession,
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

  // Closing session:s-b focuses remaining active session:s-a; closing last session clears focus
  const reg = createWorkbenchWindowRegistry();
  openSessionTabInMain(reg, "s-a", "A");
  openSessionTabInMain(reg, "s-b", "B");
  const events: string[] = [];
  const actions = createMainDockActions({
    registry: reg,
    isLocked: () => false,
    sessions: () => [SESS_A, SESS_B],
    activeSessionId: () => "s-b",
    route: () => "home",
    closeDockPanel: () => {},
    onFocusSession: (id) => events.push(`focus:${id}`),
    onClearFocusedSession: () => events.push("clear"),
  });
  actions.close("session:s-b");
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
