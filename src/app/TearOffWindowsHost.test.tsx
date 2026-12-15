import { expect, test } from "nsh/test";
import {
  buildTearOffWindowId,
  closeAllTearOffWindows,
  closeTearOffWindow,
  openTearOffWindow,
  registerLiteratureTearOffListener,
  requestLiteratureTearOff,
  tearOffWindows,
} from "./TearOffWindowsHost";

test("TearOffWindowsHost store deduplicates windows, supports literature/knowledge/panel tear-offs, and cleans up on close", () => {
  closeAllTearOffWindows();
  expect(tearOffWindows().length).toBe(0);

  // Open literature tear-off window
  const lit = openTearOffWindow({
    kind: "literature",
    title: "Budden 2023",
    paperId: "paper-1",
    position: { x: 120, y: 80 },
  });
  expect(lit.id).toBe(buildTearOffWindowId("literature", "paper-1"));
  expect(tearOffWindows().length).toBe(1);

  // Re-opening same paper updates in place rather than duplicating
  openTearOffWindow({
    kind: "literature",
    title: "Budden 2023 (Updated)",
    paperId: "paper-1",
  });
  expect(tearOffWindows().length).toBe(1);
  expect(tearOffWindows()[0]?.title).toBe("Budden 2023 (Updated)");

  // Open knowledge note tear-off window alongside literature window
  const note = openTearOffWindow({
    kind: "knowledge",
    title: "methods/deseq2.md",
    notePath: "methods/deseq2.md",
  });
  expect(tearOffWindows().length).toBe(2);

  // Closing literature window removes it cleanly (0 idle WebViews at rest)
  closeTearOffWindow(lit.id);
  expect(tearOffWindows().map((w) => w.id)).toEqual([note.id]);

  // Close all clears remaining windows
  closeAllTearOffWindows();
  expect(tearOffWindows().length).toBe(0);
});

test("requestLiteratureTearOff invokes registered listener or falls back to opening a literature tear-off window", () => {
  closeAllTearOffWindows();
  const received: Array<string | undefined> = [];
  const unsub = registerLiteratureTearOffListener((paperId) => {
    received.push(paperId);
  });

  requestLiteratureTearOff("paper-42");
  expect(received).toEqual(["paper-42"]);
  expect(tearOffWindows().length).toBe(0);

  unsub();
  requestLiteratureTearOff("paper-99");
  expect(tearOffWindows().length).toBe(1);
  expect(tearOffWindows()[0]?.paperId).toBe("paper-99");

  closeAllTearOffWindows();
});
