import { describe, expect, open, test } from "nsh/test";

describe("KnowledgeTree virtualized search results <List> (Perf P2)", () => {
  test("virtualizes 526 search hits, supports click selection, and restores native Tree on clear", async () => {
    const app = await open(
      "../../../tests/harnesses/screens/knowledge/__knowledge_tree_virtual_harness__.tsx",
      {
        width: 420,
        height: 760,
        platform: "macos",
      },
    );

    await app.waitFor("id:knowledge-search-results");
    await app.waitFor("id:knowledge-search-results-list");
    expect(app.texts().join("\n")).toContain("526");

    // First search hits are mounted; far-off hit #526 is NOT mounted at scroll offset 0
    await app.waitFor("id:knowledge-search-hit-notes/note-001.md");
    expect(app.shows("id:knowledge-search-hit-notes/note-526.md")).toBe(false);

    // Clicking a hit selects the note path
    await app.press("id:knowledge-search-hit-notes/note-001.md");
    await app.waitUntil(() => app.texts().join("\n").includes("selected:notes/note-001.md"));

    // Scrolling the virtualized search list succeeds cleanly
    await app.scroll("id:knowledge-search-results-list", 500);
    await app.waitFor("id:knowledge-search-results-list");

    // Clearing search returns to the native <Tree>
    await app.press("id:knowledge-search-clear");
    await app.waitFor("id:knowledge-native-tree");
    expect(app.shows("id:knowledge-search-results-list")).toBe(false);
  });
});
