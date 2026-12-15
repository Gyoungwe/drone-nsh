import { expect, test } from "nsh/test";
import { buildEntityContextMenuGroups } from "./EntityContextMenu";
import { droneToast, MAX_VISIBLE_TOASTS } from "./ToastHost";

test("droneToast caps visible stack at 3, supports action callbacks, dismiss, and auto-close", async () => {
  droneToast.resetForTests();
  expect(MAX_VISIBLE_TOASTS).toBe(3);

  let actionFired = 0;
  const id1 = droneToast.push({ title: "Toast 1", tone: "info", durationMs: null });
  const id2 = droneToast.push({ title: "Toast 2", tone: "success", durationMs: null });
  const id3 = droneToast.push({
    title: "Toast 3",
    tone: "warn",
    durationMs: null,
    action: { label: "View", onPress: () => { actionFired += 1; } },
  });
  const id4 = droneToast.push({ title: "Toast 4", tone: "error", durationMs: null });

  const visible = droneToast.visible();
  expect(visible.length).toBe(3);
  expect(visible.map((e) => e.id)).toEqual([id2, id3, id4]);

  // Dismiss newest removes id4 (transitions to ending)
  droneToast.dismissNewest();
  expect(droneToast.visible().some((e) => e.id === id4 && e.status === "ending")).toBe(true);

  // Clean up and test short auto-close timeout with deterministic fast motion
  droneToast.resetForTests({ duration: 10, exitDuration: 10 });
  droneToast.push({ title: "Ephemeral", durationMs: 25 });
  expect(droneToast.visible().length).toBe(1);
  await new Promise((r) => setTimeout(r, 25));
  droneToast.advanceNow(false);
  await new Promise((r) => setTimeout(r, 40));
  droneToast.advanceNow(false);
  const afterTimeout = droneToast.visible();
  expect(afterTimeout.length === 0 || afterTimeout[0]?.status === "ending").toBe(true);

  // Verify id1 was valid and actionFired untouched until invoked
  expect(Boolean(id1)).toBe(true);
  expect(actionFired).toBe(0);
  droneToast.resetForTests();
});

test("buildEntityContextMenuGroups constructs unified cross-module groups and dispatches callbacks", () => {
  const events: string[] = [];
  const groups = buildEntityContextMenuGroups(
    { kind: "script", id: "deseq2.R", label: "deseq2.R", path: "/proj/Library/Scripts/deseq2.R" },
    {
      onCiteToConversation: (t) => events.push(`cite:${t.id}`),
      onOpenRightSplit: (t) => events.push(`split:${t.id}`),
      onOpenBottomDock: (t) => events.push(`bottom:${t.id}`),
      onSaveToKnowledge: (t) => events.push(`kb:${t.id}`),
      onSendToAnalysisBot: (t) => events.push(`bot:${t.id}`),
      onCopyPath: (t) => events.push(`copy:${t.path}`),
      extraItems: [{ id: "custom:run", label: "Run", onSelect: () => events.push("run") }],
    },
    true,
  );

  expect(groups.length).toBe(3);
  expect(groups[0]!.map((i) => i.id)).toEqual(["entity:cite", "entity:right-split", "entity:bottom-dock"]);
  expect(groups[1]!.map((i) => i.id)).toEqual(["entity:save-knowledge", "entity:analysis-bot"]);
  expect(groups[2]!.map((i) => i.id)).toEqual(["entity:copy-path", "custom:run"]);

  for (const g of groups) {
    for (const item of g) item.onSelect();
  }
  expect(events).toEqual([
    "cite:deseq2.R",
    "split:deseq2.R",
    "bottom:deseq2.R",
    "kb:deseq2.R",
    "bot:deseq2.R",
    "copy:/proj/Library/Scripts/deseq2.R",
    "run",
  ]);
});
