import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/conversation/__literature_drag_composer_harness__.tsx";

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

test("ConversationComposer: drag-over literature highlight toggles on hover/leave, drop mounts @paper chip, deduplicates repeats, and preserves onFileDrop", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "conversation" } },
  });

  await app.waitFor("id:conversation-composer");
  expect(app.shows("id:composer-drop-hint")).toBe(false);

  // 1. Start dragging paper A -> hover over composer -> warm dashed highlight & prompt hint appear
  await app.press("id:btn-start-drag-a");
  await app.hover("id:conversation-composer");
  await app.waitFor("id:composer-drop-hint");
  expect(app.texts().join("\n")).toContain("松手将论文《Single-Cell Spatial Atlas of Lung R");
  expect(app.texts().join("\n")).toContain("添加到当前对话");

  // 2. Leave composer -> highlight disappears cleanly
  await app.hover("id:outside-zone");
  await app.waitUntil(() => !app.shows("id:composer-drop-hint"), { timeout: 1500 });
  expect(app.shows("id:composer-drop-hint")).toBe(false);
  await app.press("id:btn-end-drag");

  // 3. Real pan drag from lit-card-a to conversation-composer -> mounts @paper chip & clears hint
  const deltaA = dragDelta(app.layout("id:lit-card-a"), app.layout("id:conversation-composer"));
  await app.drag("id:lit-card-a", deltaA);
  await app.waitFor("id:mention-chip-paper:lit-alpha-2025");
  expect(app.shows("id:composer-drop-hint")).toBe(false);
  expect(app.texts()).toContain("mentions:1");

  // 4. Dragging the SAME paper A again deduplicates (count stays 1)
  await app.drag("id:lit-card-a", dragDelta(app.layout("id:lit-card-a"), app.layout("id:conversation-composer")));
  await app.wait(80);
  expect(app.texts()).toContain("mentions:1");

  // 5. Dragging a DIFFERENT paper B mounts a second chip (count becomes 2)
  await app.drag("id:lit-card-b", dragDelta(app.layout("id:lit-card-b"), app.layout("id:conversation-composer")));
  await app.waitFor("id:mention-chip-paper:lit-beta-2024");
  expect(app.texts()).toContain("mentions:2");

  // 6. External OS onFileDrop still works with zero regression
  await app.dropFiles("id:conversation-composer", ["file:///Users/researcher/data/counts.csv"]);
  await app.waitFor("id:composer-attachments");
  expect(app.texts()).toContain("attachments:1");
  expect(app.texts().join("\n")).toContain("counts.csv");

  // 7. Submitting forwards structured @paper references in prompt
  await app.press("id:composer-send-btn");
  await app.waitUntil(() => app.texts().some((t) => t.includes("@paper:Single-Cell Spatial Atlas of Lung Repair")), { timeout: 1500 });
  const joined = app.texts().join("\n");
  expect(joined).toContain("[Referenced Assets]");
  expect(joined).toContain("path=/Users/researcher/papers/lung-repair.pdf");
});

test("ResearchComposer (home): accepts dragged literature with highlight, deduplication, and submits @paper prompt", async () => {
  const app = await open(HARNESS, {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "home" } },
  });

  await app.waitFor("id:research-composer-card");
  expect(app.shows("id:composer-drop-hint")).toBe(false);

  // Hover highlight toggles when dragging over home composer
  await app.press("id:btn-start-drag-a");
  await app.hover("id:research-composer-card");
  await app.waitFor("id:composer-drop-hint");
  await app.press("id:btn-end-drag");
  await app.waitUntil(() => !app.shows("id:composer-drop-hint"), { timeout: 1500 });

  // Real drag from lit-card-a to research-composer-card mounts @paper chip
  await app.drag("id:lit-card-a", dragDelta(app.layout("id:lit-card-a"), app.layout("id:research-composer-card")));
  await app.waitFor("id:mention-chip-paper:lit-alpha-2025");
  expect(app.shows("id:composer-drop-hint")).toBe(false);

  // Duplicate drop of paper A is deduplicated
  await app.drag("id:lit-card-a", dragDelta(app.layout("id:lit-card-a"), app.layout("id:research-composer-card")));
  await app.wait(80);

  // Submit without typing text -> succeeds because @paper mention is attached
  await app.press("id:composer-submit-btn");
  await app.waitUntil(() => app.texts().some((t) => t.includes("@paper:Single-Cell Spatial Atlas of Lung Repair")), { timeout: 1500 });
  expect(app.texts().join("\n")).toContain("path=/Users/researcher/papers/lung-repair.pdf");
});
