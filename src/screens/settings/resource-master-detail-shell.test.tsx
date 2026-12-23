import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__resource_master_detail_shell_harness__.tsx";

test("ResourceMasterDetailShell syncs selection, shows notice/EmptyState, and adapts to narrow layout", async () => {
  const app = await open(HARNESS, { width: 960, height: 600, platform: "macos" });
  await app.waitFor("id:md-shell");

  // Auto-selects first item
  await app.waitUntil(() => app.shows("id:md-inspector >> Alpha"));

  // Manual selection persists and falls back when removed
  await app.press("id:harness-select-b");
  await app.waitUntil(() => app.shows("id:md-inspector >> Beta"));
  await app.press("id:harness-drop-b");
  await app.waitUntil(() => app.shows("id:md-inspector >> Gamma"));

  // Notice banner renders inside the shell and clears cleanly back to null
  await app.press("id:harness-notice");
  await app.waitUntil(() => app.shows("id:md-notice >> Saved"));
  await app.press("id:harness-clear-notice");
  await app.waitUntil(() => !app.shows("id:md-notice"));

  // Empty list renders unified EmptyState and clears selection
  await app.press("id:harness-clear");
  await app.waitFor("id:md-empty");
  expect(app.shows("id:md-empty >> No demo items")).toBe(true);
  expect(app.shows("id:md-inspector >> NONE")).toBe(true);

  // Narrow mode stacks inspector below list
  await app.press("id:harness-narrow");
  await app.waitUntil(() => {
    const header = app.layout("id:md-header");
    const inspector = app.layout("id:md-inspector");
    return Boolean(header && inspector && inspector.y >= header.y + header.height);
  });

  // Header JSX slot mounts exactly once and never unmounts/remounts across item, notice, or narrow updates
  expect(app.shows("mounts=1 unmounts=0")).toBe(true);
});
