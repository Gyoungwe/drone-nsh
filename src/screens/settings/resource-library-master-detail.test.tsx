import { expect, open, test } from "nsh/test";

const HARNESS_R12 = "../../../tests/harnesses/screens/settings/__resource_library_r12_harness__.tsx";
const HARNESS_R13 = "../../../tests/harnesses/screens/settings/__resource_library_r13_harness__.tsx";

test("#557 Layout A: single-row top header keeps title, 4 shelf tabs, search, filter & CTA aligned", async () => {
  const app = await open(HARNESS_R12, { width: 1280, height: 860, platform: "macos" });
  await app.waitFor("id:resources-header");
  const header = app.layout("id:resources-header")!;
  expect(header.height).toBeLessThanOrEqual(56);

  const ids = [
    "resources-tab-skill",
    "resources-tab-mcp",
    "resources-tab-extensions",
    "resources-tab-acp",
    "resources-skill-search",
    "resources-filter-only-active",
    "settings-skills-discover-btn",
  ];
  for (const id of ids) {
    const box = app.layout(`id:${id}`)!;
    expect(box.y >= header.y - 1 && box.y + box.height <= header.y + header.height + 1).toBe(true);
  }
});

test("#557 Layout A: 36px compact rows sync left selection to right inspector across shelves & TreeConnector renders", async () => {
  const app = await open(HARNESS_R12, { width: 1280, height: 860, platform: "macos", host: { params: { shelf: "skill" } } });
  await app.waitFor("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:resources-skill-tree-drone-bio/bio-skills");
  await app.waitFor("id:resources-skill-row-skill-nature-figure");
  expect(app.layout("id:resources-skill-row-skill-nature-figure")!.height).toBe(36);

  await app.press("id:settings-skill-select-skill-nature-ref-verifier");
  await app.waitUntil(() => app.shows("id:resources-skill-inspector >> nature-ref-verifier"));

  // Switch to MCP -> filter only active -> switch selection -> inspector updates
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-integration-row-int-mcp-pubmed");
  expect(app.layout("id:settings-integration-row-int-mcp-pubmed")!.height).toBe(36);

  // Toggle Slurm off, then turn on 仅看启用
  await app.press("id:settings-integration-switch-int-mcp-slurm");
  await app.waitFor("id:resources-filter-only-active");
  await app.press("id:resources-filter-only-active");
  await app.waitUntil(() => !app.shows("id:settings-integration-row-int-mcp-slurm"));

  // Turn filter off -> Slurm returns and selection syncs inspector
  await app.press("id:resources-filter-only-active");
  await app.waitFor("id:settings-mcp-select-int-mcp-slurm");
  await app.press("id:settings-mcp-select-int-mcp-slurm");
  await app.waitUntil(() => app.shows("id:resources-mcp-inspector >> BioHPC Slurm Bridge MCP"));
});

test("#557 Layout A: MCP project-scope security boundary & cwd switch clears cached tools", async () => {
  const app = await open(HARNESS_R13, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "mcp", backend: "new" } } });
  await app.waitFor("id:settings-mcp-select-int-mcp-proj");
  await app.press("id:settings-mcp-select-int-mcp-proj");
  await app.waitFor("id:resources-mcp-project-note-int-mcp-proj");
  expect(app.shows("id:settings-mcp-edit-int-mcp-proj")).toBe(false);
  expect(app.shows("id:settings-mcp-remove-int-mcp-proj")).toBe(false);
  expect(app.shows("id:settings-mcp-exposure-seg-int-mcp-proj")).toBe(false);

  // Load tools and ping under proj-a
  await app.press("id:settings-mcp-tools-int-mcp-proj");
  await app.waitFor("id:settings-mcp-tools-list-int-mcp-proj");
  await app.press("id:settings-mcp-refresh-int-mcp-proj");
  await app.waitFor("id:settings-mcp-ping-status-int-mcp-proj");

  // Switching project cwd clears stale tools list & ping strip (cwdEpoch)
  await app.press("id:r13-switch-project");
  await app.waitUntil(() => !app.shows("id:settings-mcp-tools-list-int-mcp-proj"));
  await app.waitUntil(() => !app.shows("id:settings-mcp-ping-status-int-mcp-proj"));
});

test("#557 Layout A: narrow viewport (< 780pt) degrades smoothly to stacked bottom inspector without overflow", async () => {
  const app = await open(HARNESS_R12, { width: 680, height: 860, platform: "macos", host: { params: { shelf: "mcp" } } });
  await app.waitFor("id:resources-mcp-inspector");
  await app.waitFor("id:settings-integration-row-int-mcp-pubmed");
  const listRow = app.layout("id:settings-integration-row-int-mcp-pubmed")!;
  const inspector = app.layout("id:resources-mcp-inspector")!;
  const root = app.layout("id:screen-resources")!;

  expect(inspector.y).toBeGreaterThanOrEqual(listRow.y + listRow.height - 2);
  expect(inspector.x + inspector.width).toBeLessThanOrEqual(root.x + root.width + 2);
});
