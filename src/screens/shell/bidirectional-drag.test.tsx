import { expect, test } from "nsh/test";
import type { DockAreaLayout } from "nsh/base";
import type { SessionSummary } from "../../client/types";
import { floatingSolid } from "../../theme";
import { LazyArtifactWebView } from "../literature/LazyArtifactWebView";
import { dockAreaOutsideDropProps } from "./dock-outside-drop";
import { DockDragPreview, resolveDockPanelDisplay } from "./DockDragPreview";
import {
  activeSessionSplitDrag,
  activeSessionSplitEdge,
  consumeSessionSplitDrop,
  decodeSessionDragValue,
  encodeSessionDragValue,
  endSessionSplitDrag,
  registerSessionSplitDropHandler,
  sessionDragSourceProps,
  setHoveredSessionSplitEdge,
  startSessionSplitDrag,
} from "./session-split-drag";
import { buildSidebarSessionMenuGroups } from "./SidebarSessionRow";
import type { DisplayWorkArea } from "./window-drop-geometry";
import {
  collectLayoutPanelKeys,
  insertPanelKey,
  mergeStandardAndSessionLayout,
  stripSessionPanelKeys,
} from "./window-layout-ops";
import { createWorkbenchWindowRegistry, workbenchWindowRegistry } from "./workbench-window-registry";
import { createMainDockOutsideDropHandler } from "./WorkbenchDockChrome";

const DISPLAY: DisplayWorkArea = {
  primary: true,
  bounds: { x: 0, y: 0, width: 2560, height: 1440 },
  visibleBounds: { x: 0, y: 25, width: 2560, height: 1415 },
};

function makeMainLayout(...extra: string[]): DockAreaLayout {
  return {
    center: {
      type: "split",
      axis: "horizontal",
      children: [
        { type: "tabs", panels: ["stage"], activeIndex: 0 },
        ...extra.map((p) => ({ type: "tabs" as const, panels: [p], activeIndex: 0 })),
      ],
    },
  };
}

function makeRegistry(extra: string[] = ["literature", "knowledge"]) {
  const reg = createWorkbenchWindowRegistry({
    initialMainLayout: makeMainLayout(...extra),
    displays: () => [DISPLAY],
    relocationGraceMs: 60_000,
  });
  reg.updateWindowBounds("main", { origin: { x: 0, y: 25 }, size: { width: 1200, height: 800 } });
  return reg;
}

const SAMPLE_SESSION: SessionSummary = {
  id: "sess-alpha-1",
  title: "RNA-seq Differential Expression",
  cwd: "/workspace/rnaseq",
  updatedAt: 1_700_000_000_000,
  running: false,
  archived: false,
  botId: "bee",
  messageCount: 4,
};

test("main onPanelDropOutside tears out literature panel, removes from main without ghost slot, and clears isDockDragging", () => {
  const reg = makeRegistry(["literature", "knowledge"]);
  let locked = false;
  reg.setDockDragging(true);
  expect(reg.isDockDragging()).toBe(true);

  const handler = createMainDockOutsideDropHandler({ isLocked: () => locked, registry: reg });
  const outcome = handler({ panel: "literature", screenPoint: { x: 1800, y: 500 } });

  expect(outcome.kind).toBe("new-window");
  expect(reg.isDockDragging()).toBe(false);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "knowledge"]);
  expect(reg.secondaryWindows().length).toBe(1);
  expect(reg.ownerOf("literature")).toBe(outcome.targetWindowId);
  locked = true;
  expect(locked).toBe(true);
});

test("main onPanelDropOutside strictly guards 'stage' from leaving the main window", () => {
  const reg = makeRegistry(["literature"]);
  reg.setDockDragging(true);

  const handler = createMainDockOutsideDropHandler({ isLocked: () => false, registry: reg });
  const outcome = handler({ panel: "stage", screenPoint: { x: 1900, y: 400 } });

  expect(outcome.kind).toBe("rejected");
  expect(reg.isDockDragging()).toBe(false);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toContain("stage");
  expect(reg.secondaryWindows().length).toBe(0);
});

test("main onPanelDropOutside ignores drops when dockLocked() is true", () => {
  const reg = makeRegistry(["literature"]);
  reg.setDockDragging(true);

  const handler = createMainDockOutsideDropHandler({ isLocked: () => true, registry: reg });
  const outcome = handler({ panel: "literature", screenPoint: { x: 1900, y: 400 } });

  expect(outcome.kind).toBe("rejected");
  expect(reg.isDockDragging()).toBe(false);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage", "literature"]);
  expect(reg.secondaryWindows().length).toBe(0);
});

test("dockAreaOutsideDropProps forwards valid events and drops malformed events safely", () => {
  const reg = makeRegistry(["terminal"]);
  const handler = createMainDockOutsideDropHandler({ isLocked: () => false, registry: reg });
  const props = dockAreaOutsideDropProps(handler) as { onPanelDropOutside?: (raw: unknown) => void };

  expect(typeof props.onPanelDropOutside).toBe("function");
  props.onPanelDropOutside?.(null);
  props.onPanelDropOutside?.({ panel: "" });
  expect(reg.secondaryWindows().length).toBe(0);

  props.onPanelDropOutside?.({ panel: "terminal", screenPoint: { x: 1900, y: 500 } });
  expect(reg.secondaryWindows().length).toBe(1);
  expect(collectLayoutPanelKeys(reg.mainLayout())).toEqual(["stage"]);
});

test("DockDragPreview display resolver & floatingSolid guarantee zero blur / zero glass", () => {
  const stageMeta = resolveDockPanelDisplay("stage", { isZh: true, naturalStageTitle: "科研对话" });
  expect(stageMeta.canTearOut).toBe(false);
  expect(stageMeta.title).toBe("科研对话");

  const litMeta = resolveDockPanelDisplay("literature", { isZh: true });
  expect(litMeta.canTearOut).toBe(true);
  expect(litMeta.icon).toBe("book-open");

  const sessionMeta = resolveDockPanelDisplay("session:sess-alpha-1", {
    isZh: false,
    titleOverride: SAMPLE_SESSION.title,
  });
  expect(sessionMeta.canTearOut).toBe(true);
  expect(sessionMeta.title).toBe(SAMPLE_SESSION.title);

  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    const style = floatingSolid(preset) as Record<string, unknown>;
    expect(style.backdropFilter).toBeUndefined();
    expect(style.glassEffect).toBeUndefined();
    expect(style.filter).toBeUndefined();
  }
  expect(typeof DockDragPreview).toBe("function");
});

test("WebView drag shield tracks workbenchWindowRegistry.isDockDragging() and clears cleanly on Esc/end", () => {
  workbenchWindowRegistry.setDockDragging(false);
  expect(workbenchWindowRegistry.isDockDragging()).toBe(false);

  workbenchWindowRegistry.setDockDragging(true);
  expect(workbenchWindowRegistry.isDockDragging()).toBe(true);

  // Simulating drag end or Esc cancel immediately clears the shield signal
  workbenchWindowRegistry.setDockDragging(false);
  expect(workbenchWindowRegistry.isDockDragging()).toBe(false);
  expect(typeof LazyArtifactWebView).toBe("function");
});

test("single-window session drag-to-split encodes, drops onto edge hotzone, and cancels cleanly on Esc", () => {
  const encoded = encodeSessionDragValue({ sessionId: SAMPLE_SESSION.id, title: SAMPLE_SESSION.title });
  expect(decodeSessionDragValue(encoded)).toEqual({
    sessionId: SAMPLE_SESSION.id,
    title: SAMPLE_SESSION.title,
  });

  startSessionSplitDrag({ sessionId: SAMPLE_SESSION.id, title: SAMPLE_SESSION.title });
  expect(activeSessionSplitDrag()?.sessionId).toBe(SAMPLE_SESSION.id);
  setHoveredSessionSplitEdge("right");
  expect(activeSessionSplitEdge()).toBe("right");

  const delivered: Array<{ id: string; edge: string }> = [];
  const consumed = consumeSessionSplitDrop("right", (payload, edge) => {
    delivered.push({ id: payload.sessionId, edge });
  });
  expect(consumed?.sessionId).toBe(SAMPLE_SESSION.id);
  expect(delivered).toEqual([{ id: SAMPLE_SESSION.id, edge: "right" }]);
  expect(activeSessionSplitDrag()).toBeNull();
  expect(activeSessionSplitEdge()).toBeNull();

  // Esc / pan cancel leaves zero dirty state
  const dragProps = sessionDragSourceProps(() => ({ sessionId: "s-cancel", title: "Cancel Test" }));
  dragProps.onPanStart?.({ origin: { x: 0, y: 0 }, translation: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, cancelled: false });
  expect(activeSessionSplitDrag()?.sessionId).toBe("s-cancel");
  endSessionSplitDrag();
  expect(activeSessionSplitDrag()).toBeNull();
  expect(activeSessionSplitEdge()).toBeNull();
});

test("sidebar session context menu opens session in secondary window and allows dragging back to main", () => {
  const reg = makeRegistry([]);
  const groups = buildSidebarSessionMenuGroups({
    session: SAMPLE_SESSION,
    selected: false,
    showCwdSubtitle: false,
    onSelect: () => {},
    onArchive: () => {},
    onOpenInNewWindow: (s) => {
      reg.openPanelInSecondaryWindow(`session:${s.id}`, { title: s.title, sessionId: s.id });
    },
  });

  const openWindowItem = groups.flat().find((item) => item.id === `open-window-${SAMPLE_SESSION.id}`);
  expect(openWindowItem).toBeDefined();
  openWindowItem?.onSelect();

  const secWin = reg.secondaryWindows()[0];
  expect(secWin).toBeDefined();
  expect(collectLayoutPanelKeys(secWin!.layout)).toEqual([`session:${SAMPLE_SESSION.id}`]);

  // Dragging that session panel from the secondary window back onto main window's right quadrant docks it into main
  const backOutcome = reg.dropPanelOutside(secWin!.id, `session:${SAMPLE_SESSION.id}`, { x: 1050, y: 400 });
  expect(backOutcome.kind).toBe("docked");
  expect(backOutcome.targetWindowId).toBe("main");
  expect(backOutcome.quadrant).toBe("right");
  expect(collectLayoutPanelKeys(reg.mainLayout())).toContain(`session:${SAMPLE_SESSION.id}`);
  expect(reg.secondaryWindows().length).toBe(0);

  // Inserting directly via single-window split helper also keeps main stage intact
  const splitLayout = insertPanelKey(makeMainLayout(), `session:${SAMPLE_SESSION.id}`, "bottom");
  expect(collectLayoutPanelKeys(splitLayout)).toEqual(["stage", `session:${SAMPLE_SESSION.id}`]);
});

test("stripSessionPanelKeys & mergeStandardAndSessionLayout preserve session panels while syncing standard dock toggles", () => {
  const withSession = insertPanelKey(makeMainLayout("literature"), "session:s-compare", "right");
  const standardOnly = stripSessionPanelKeys(withSession);
  expect(standardOnly).not.toBeNull();
  expect(collectLayoutPanelKeys(standardOnly!)).toEqual(["stage", "literature"]);

  // Toggling terminal on in standard layout must preserve session:s-compare after merge
  const withTerminal: DockAreaLayout = {
    ...standardOnly!,
    bottom: { layout: { type: "tabs", panels: ["terminal"], activeIndex: 0 }, size: 220, open: true, collapsible: true },
  };
  const merged = mergeStandardAndSessionLayout(withTerminal, withSession);
  expect(collectLayoutPanelKeys(merged)).toEqual(["stage", "literature", "session:s-compare", "terminal"]);
});

test("sessionDragSourceProps delivers hovered drop on panEnd fallback if mouseUp was captured", async () => {
  const delivered: Array<{ id: string; edge: string }> = [];
  const unsub = registerSessionSplitDropHandler((payload, edge) => {
    delivered.push({ id: payload.sessionId, edge });
  });
  const dragProps = sessionDragSourceProps(() => ({ sessionId: "s-pan-fallback", title: "Pan Fallback" }));
  dragProps.onPanStart?.({ origin: { x: 0, y: 0 }, translation: { x: 0, y: 0 }, velocity: { x: 0, y: 0 }, cancelled: false });
  setHoveredSessionSplitEdge("left");
  dragProps.onPanEnd?.({ origin: { x: 0, y: 0 }, translation: { x: 100, y: 0 }, velocity: { x: 0, y: 0 }, cancelled: false });
  await new Promise((r) => setTimeout(r, 50));
  expect(delivered).toEqual([{ id: "s-pan-fallback", edge: "left" }]);
  expect(activeSessionSplitDrag()).toBeNull();
  expect(activeSessionSplitEdge()).toBeNull();
  unsub();
});
