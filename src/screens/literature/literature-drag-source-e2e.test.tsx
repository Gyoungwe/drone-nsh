import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/literature/__literature_drag_source_e2e_harness__.tsx";

function dragDelta(
  from: { x: number; y: number; width: number; height: number } | null | undefined,
  to: { x: number; y: number; width: number; height: number } | null | undefined,
): { x: number; y: number } {
  if (!from || !to) throw new Error("Missing layout bounds for drag source or target");
  return {
    x: Math.round(to.x + to.width / 2 - (from.x + from.width / 2)),
    y: Math.round(to.y + to.height / 2 - (from.y + from.height / 2)),
  };
}

test("E2E drag from LiteratureBookshelf card to ConversationComposer mounts @paper chip, deduplicates, and keeps clicks & file drop intact", async () => {
  const app = await open(HARNESS, {
    width: 1020,
    height: 700,
    platform: "macos",
    host: { params: { mode: "bookshelf" } },
  });

  await app.waitFor("id:lit-shelf-card-lit-haplo-2024");
  await app.waitFor("id:conversation-composer");

  // Click on card title still selects cleanly
  await app.press("id:lit-row-lit-mcmc-2023");
  await app.waitUntil(() => app.texts().some((t) => t.includes("select:lit-mcmc-2023")), { timeout: 1500 });

  // Drag bookshelf card to composer -> mounts cleaned @paper chip
  await app.drag(
    "id:lit-shelf-card-lit-haplo-2024",
    dragDelta(app.layout("id:lit-shelf-card-lit-haplo-2024"), app.layout("id:conversation-composer")),
  );
  await app.waitFor("id:mention-chip-paper:lit-haplo-2024");
  expect(app.texts()).toContain("mentions:1");
  expect(app.texts().join("\n")).toContain("Haplodiploidy accelerates mitogenome evolution in insects");
  expect(app.texts().join("\n")).not.toContain("<i>");

  // Re-dragging same paper deduplicates
  await app.drag(
    "id:lit-shelf-card-lit-haplo-2024",
    dragDelta(app.layout("id:lit-shelf-card-lit-haplo-2024"), app.layout("id:conversation-composer")),
  );
  await app.wait(80);
  expect(app.texts()).toContain("mentions:1");

  // External file drop still works
  await app.dropFiles("id:conversation-composer", ["file:///Users/researcher/data/tree.nwk"]);
  await app.waitUntil(() => app.texts().includes("attachments:1"), { timeout: 1500 });
});

test("E2E drag from LiteratureTable row to ConversationComposer mounts @paper chip and keeps row click selection intact", async () => {
  const app = await open(HARNESS, {
    width: 1020,
    height: 700,
    platform: "macos",
    host: { params: { mode: "table" } },
  });

  await app.waitFor("id:lit-row-lit-haplo-2024");
  await app.waitFor("id:conversation-composer");

  // Click row still selects
  await app.press("id:lit-row-lit-mcmc-2023");
  await app.waitUntil(() => app.texts().some((t) => t.includes("select:lit-mcmc-2023")), { timeout: 1500 });

  // Drag table row to composer -> mounts @paper chip
  await app.drag(
    "id:lit-row-lit-mcmc-2023",
    dragDelta(app.layout("id:lit-row-lit-mcmc-2023"), app.layout("id:conversation-composer")),
  );
  await app.waitFor("id:mention-chip-paper:lit-mcmc-2023");
  expect(app.texts()).toContain("mentions:1");
});

test("E2E drag from LiteratureReaderView header to ConversationComposer mounts @paper chip", async () => {
  const app = await open(HARNESS, {
    width: 1020,
    height: 700,
    platform: "macos",
    host: { params: { mode: "reader" } },
  });

  await app.waitFor("id:lit-reader-drag-handle");
  await app.waitFor("id:conversation-composer");

  await app.drag(
    "id:lit-reader-drag-handle",
    dragDelta(app.layout("id:lit-reader-drag-handle"), app.layout("id:conversation-composer")),
  );
  await app.waitFor("id:mention-chip-paper:lit-haplo-2024");
  expect(app.texts()).toContain("mentions:1");
});
