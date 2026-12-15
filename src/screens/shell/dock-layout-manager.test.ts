import { Storage } from "nsh";
import { expect, test } from "nsh/test";
import {
  buildDockPresetLayout,
  collectNodePanels,
  deserializeDockState,
  DOCK_LAYOUT_STORAGE_KEY,
  dockPanelBackIntoLayout,
  isSinglePanelMinimalLayout,
  layoutContainsPanel,
  loadPersistedDockState,
  restoreDefaultDockState,
  savePersistedDockState,
  serializeDockState,
  setRightInspectorDockOpen,
  tearOutPanelFromLayout,
  toggleBottomTerminalLayout,
} from "./DockLayoutManager";

test("buildDockPresetLayout builds all 4 research presets with expected panels", () => {
  const minimal = buildDockPresetLayout("minimal");
  expect(isSinglePanelMinimalLayout(minimal)).toBe(true);
  expect(collectNodePanels(minimal.center)).toEqual(["stage"]);
  expect(minimal.right?.open).toBe(false);
  expect(minimal.bottom?.open).toBe(false);

  const paper = buildDockPresetLayout("paper-reading");
  expect(isSinglePanelMinimalLayout(paper)).toBe(false);
  expect(collectNodePanels(paper.center)).toEqual(["literature", "stage"]);

  const bio = buildDockPresetLayout("bio-coding");
  expect(isSinglePanelMinimalLayout(bio)).toBe(false);
  expect(collectNodePanels(bio.center)).toEqual(["inspector", "stage"]);
  expect(bio.bottom?.open).toBe(true);

  const knowledge = buildDockPresetLayout("knowledge-dual");
  expect(isSinglePanelMinimalLayout(knowledge)).toBe(false);
  expect(collectNodePanels(knowledge.center)).toEqual(["knowledge", "stage"]);
});

test("terminal dock, inspector dock, tear-out, and re-dock transitions preserve stage", () => {
  let layout = buildDockPresetLayout("paper-reading");
  expect(layout.bottom?.open).toBe(false);

  layout = toggleBottomTerminalLayout(layout);
  expect(layout.bottom?.open).toBe(true);

  layout = setRightInspectorDockOpen(layout, true, 360);
  expect(layout.right?.open).toBe(true);
  expect(layout.right?.size).toBe(360);

  // Stage can never be torn out
  const stageProtected = tearOutPanelFromLayout(layout, "stage");
  expect(layoutContainsPanel(stageProtected, "stage")).toBe(true);

  // Tear out literature panel -> center becomes single-panel minimal
  const torn = tearOutPanelFromLayout(layout, "literature");
  expect(layoutContainsPanel(torn, "literature")).toBe(false);
  expect(isSinglePanelMinimalLayout(torn)).toBe(true);

  // Re-dock literature panel safely back into center split
  const redocked = dockPanelBackIntoLayout(torn, "literature");
  expect(layoutContainsPanel(redocked, "literature")).toBe(true);
  expect(isSinglePanelMinimalLayout(redocked)).toBe(false);
});

test("DockLayoutManager persists preset, locked state, and layout JSON round-trip in Storage", async () => {
  const state = {
    version: 1 as const,
    preset: "bio-coding" as const,
    locked: true,
    layout: buildDockPresetLayout("bio-coding"),
  };

  const raw = serializeDockState(state);
  const parsed = deserializeDockState(raw);
  expect(parsed).toEqual(state);
  expect(deserializeDockState("invalid-json")).toBeNull();

  savePersistedDockState(state, { immediate: true });
  await new Promise((r) => setTimeout(r, 15));
  expect(await Storage.getItem(DOCK_LAYOUT_STORAGE_KEY)).toBe(raw);

  const loaded = await loadPersistedDockState();
  expect(loaded?.preset).toBe("bio-coding");
  expect(loaded?.locked).toBe(true);
  expect(loaded?.layout.bottom?.open).toBe(true);

  // Restore default resets to unlocked minimal
  const restored = restoreDefaultDockState(false);
  expect(restored.preset).toBe("minimal");
  expect(restored.locked).toBe(false);
  expect(isSinglePanelMinimalLayout(restored.layout)).toBe(true);
});
