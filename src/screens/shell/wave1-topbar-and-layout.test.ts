import { expect, test } from "nsh/test";
import {
  clampLeftSidebarWidth,
  clampRightInspectorWidth,
  loadPersistedPanelWidths,
  saveLeftSidebarWidth,
  saveRightInspectorWidth,
} from "./layout-persistence";

test("layout persistence clamps and round-trips left sidebar and right inspector widths", async () => {
  expect(clampLeftSidebarWidth(120)).toBe(240);
  expect(clampLeftSidebarWidth(200)).toBe(240);
  expect(clampLeftSidebarWidth(500)).toBe(340);
  expect(clampLeftSidebarWidth(275.6)).toBe(276);

  expect(clampRightInspectorWidth(180)).toBe(280);
  expect(clampRightInspectorWidth(900)).toBe(620);
  expect(clampRightInspectorWidth(388.2)).toBe(388);

  saveLeftSidebarWidth(290);
  saveRightInspectorWidth(410);
  await new Promise((r) => setTimeout(r, 15));

  const loaded = await loadPersistedPanelWidths();
  expect(loaded.left).toBe(290);
  expect(loaded.right).toBe(410);
});
