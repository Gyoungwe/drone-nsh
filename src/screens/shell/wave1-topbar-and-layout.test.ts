import { expect, test } from "nsh/test";
import type { SessionSummary } from "../../client/types";
import { selectTopBarSessionTabs } from "./ActiveSessionTabs";
import {
  clampLeftSidebarWidth,
  clampRightInspectorWidth,
  loadPersistedPanelWidths,
  saveLeftSidebarWidth,
  saveRightInspectorWidth,
} from "./layout-persistence";

function mkSession(overrides: Partial<SessionSummary> & { id: string }): SessionSummary {
  return {
    title: overrides.id,
    cwd: "/research/demo",
    botId: "bee",
    updatedAt: 1000,
    messageCount: 2,
    running: false,
    ...overrides,
  };
}

test("selectTopBarSessionTabs prioritizes running > pending > active > recent and caps at maxTabs", () => {
  const sessions: SessionSummary[] = [
    mkSession({ id: "old-idle", updatedAt: 100 }),
    mkSession({ id: "recent-idle", updatedAt: 500 }),
    mkSession({ id: "active-idle", updatedAt: 200 }),
    mkSession({ id: "optimistic-1", updatedAt: 150 }),
    mkSession({ id: "running-1", updatedAt: 50, running: true }),
    mkSession({ id: "archived-1", updatedAt: 999, archived: true }),
    mkSession({ id: "recent-idle-2", updatedAt: 400 }),
  ];

  const picked = selectTopBarSessionTabs(sessions, "active-idle", new Set(["old-idle"]), 4);
  expect(picked.map((s) => s.id)).toEqual([
    "running-1",
    "optimistic-1",
    "active-idle",
    "recent-idle",
  ]);
});

test("selectTopBarSessionTabs excludes dismissed tabs unless currently active", () => {
  const sessions: SessionSummary[] = [
    mkSession({ id: "s1", updatedAt: 300 }),
    mkSession({ id: "s2", updatedAt: 200 }),
  ];
  const dismissed = new Set(["s1", "s2"]);
  const picked = selectTopBarSessionTabs(sessions, "s2", dismissed, 5);
  expect(picked.map((s) => s.id)).toEqual(["s2"]);
});

test("layout persistence clamps and round-trips left sidebar and right inspector widths", async () => {
  expect(clampLeftSidebarWidth(120)).toBe(200);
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
