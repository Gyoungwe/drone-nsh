import { signal } from "nsh";
import { expect, open, test } from "nsh/test";
import type { DroneClient, McpStatusSnapshot, McpToolInfo, ScopedIntegrationEntry } from "../../client";
import { createMcpShelfActions } from "./mcp-shelf-actions";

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

test("#557 Layout A / I582-F5: trusted project-scope MCP allows scoped edit/remove/exposure & cwd switch clears cached tools", async () => {
  const app = await open(HARNESS_R13, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "mcp", backend: "new" } } });
  await app.waitFor("id:settings-mcp-select-int-mcp-proj");
  await app.press("id:settings-mcp-select-int-mcp-proj");
  await app.waitFor("id:settings-mcp-edit-int-mcp-proj");
  expect(app.shows("id:settings-mcp-remove-int-mcp-proj")).toBe(true);
  expect(app.shows("id:settings-mcp-exposure-seg-int-mcp-proj")).toBe(true);

  // Load tools (including description) and ping under proj-a
  await app.press("id:settings-mcp-tools-int-mcp-proj");
  await app.waitFor("id:settings-mcp-tools-list-int-mcp-proj");
  expect(app.shows("id:settings-mcp-tool-desc-int-mcp-proj-proj_ping")).toBe(true);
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
  await app.waitFor("id:resources-mcp-inspector-title");
  await app.waitFor("id:settings-mcp-refresh-int-mcp-pubmed");
  const listRow = app.layout("id:settings-integration-row-int-mcp-pubmed")!;
  const inspector = app.layout("id:resources-mcp-inspector")!;
  const title = app.layout("id:resources-mcp-inspector-title")!;
  const root = app.layout("id:screen-resources")!;

  expect(inspector.y).toBeGreaterThanOrEqual(listRow.y + listRow.height - 2);
  expect(inspector.height).toBeGreaterThanOrEqual(200);
  expect(inspector.y + inspector.height).toBeLessThanOrEqual(root.y + root.height + 2);
  expect(inspector.x + inspector.width).toBeLessThanOrEqual(root.x + root.width + 2);
  expect(title.height).toBeGreaterThan(0);

  // Core action inside the stacked bottom inspector stays reachable & functional.
  await app.press("id:settings-mcp-refresh-int-mcp-pubmed");
  await app.waitFor("id:settings-mcp-ping-status-int-mcp-pubmed");
});

test("#557 review: Skill installed-only filter, cross-shelf search reset & empty inspector fallback", async () => {
  const app = await open(HARNESS_R12, { width: 1280, height: 860, platform: "macos", host: { params: { shelf: "skill" } } });
  await app.waitFor("id:resources-filter-only-active");
  await app.waitUntil(() => app.shows("id:resources-skill-inspector >> nature-figure"));

  // Skill filter honestly filters out built-in skills and updates right inspector to user-installed skill.
  await app.press("id:resources-filter-only-active");
  await app.waitUntil(() => app.shows("id:resources-skill-inspector >> scvi-batch-qc"));
  expect(app.shows("id:settings-repo-toggle-drone-bio/bio-skills")).toBe(false);

  // Typing a search query on Skill and switching to MCP clears both search & filter so MCP isn't blanked out.
  await app.type("id:resources-skill-search", "scvi");
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-integration-row-int-mcp-pubmed");
  await app.waitFor("id:settings-integration-row-int-mcp-slurm");

  // Filtering to zero matches cleanly falls back to empty inspector without crashing, then recovers on clear.
  await app.type("id:resources-mcp-search", "zzz-no-such-mcp");
  await app.waitUntil(() => !app.shows("id:resources-mcp-inspector-title"));
  await app.clear("id:resources-mcp-search");
  await app.waitFor("id:resources-mcp-inspector-title");
});

test("#557 review: async cwdEpoch race discards stale proj-a ping/restore and unblocks proj-b immediately", async () => {
  const defer = <T,>() => {
    let resolve!: (v: T) => void;
    const promise = new Promise<T>((r) => { resolve = r; });
    return { promise, resolve };
  };
  const pingA = defer<McpToolInfo[]>();
  const pingB = defer<McpToolInfo[]>();
  const restoreA = defer<McpStatusSnapshot>();
  const cwd = signal<string | undefined>("/Users/alice/proj-a");
  const projServer: ScopedIntegrationEntry = {
    id: "int-mcp-proj",
    kind: "mcp",
    name: "proj-tools",
    detail: "stdio · node proj-mcp.js",
    enabled: true,
    scope: "project",
  };
  const integrations = signal<ScopedIntegrationEntry[]>([projServer]);
  const statusUpdates: McpStatusSnapshot[] = [];

  const client = {
    settings: {
      listMcpTools: async (_id: string, reqCwd?: string) =>
        reqCwd === "/Users/alice/proj-a" ? pingA.promise : pingB.promise,
      enableBuiltinMcp: async () => restoreA.promise,
      listIntegrations: async () => [projServer],
      updateMcpServer: async () => { throw new Error("project server must never call updateMcpServer"); },
    },
  } as unknown as DroneClient;

  const actions = createMcpShelfActions({
    client: () => client,
    integrations: () => integrations(),
    connectors: () => [],
    onIntegrationsChange: (next) => integrations.set(next),
    onConnectorsChange: () => {},
    cwd: () => cwd(),
    onMcpStatusChange: (next) => statusUpdates.push(next),
  });

  // Start ping & builtin-restore in proj-a, then switch to proj-b while both are still in flight.
  const pA = actions.testServer(projServer);
  const rA = actions.restoreBuiltinMcp();
  expect(actions.testingServerId()).toBe("int-mcp-proj");
  expect(actions.restoringMcp()).toBe(true);

  cwd.set("/Users/alice/proj-b");
  expect(actions.testingServerId()).toBe(null);
  expect(actions.restoringMcp()).toBe(false);

  // proj-b can immediately start its own ping without being blocked by proj-a's in-flight request.
  const pB = actions.testServer(projServer);
  expect(actions.testingServerId()).toBe("int-mcp-proj");

  // Stale proj-a ping & restore settle AFTER switching to proj-b: must be completely discarded.
  pingA.resolve([{ name: "stale_proj_a_tool", exposure: "codemode" }]);
  restoreA.resolve({
    cwd: "/Users/alice/proj-a",
    projectTrusted: true,
    builtinMcpEnabled: true,
    thirdPartyMcp: false,
    globalConfig: "",
    errors: [],
  });
  await Promise.all([pA, rA]);

  expect(actions.toolsByServer()["int-mcp-proj"]).toBeUndefined();
  expect(actions.lastLatencyMsById()["int-mcp-proj"]).toBeUndefined();
  expect(actions.testResultsById()["int-mcp-proj"]).toBeUndefined();
  expect(actions.testingServerId()).toBe("int-mcp-proj");
  expect(statusUpdates.length).toBe(0);

  // Fresh proj-b ping settles cleanly.
  pingB.resolve([{ name: "fresh_proj_b_tool", exposure: "codemode" }]);
  await pB;

  expect(actions.toolsByServer()["int-mcp-proj"]?.map((t) => t.name)).toEqual(["fresh_proj_b_tool"]);
  expect(typeof actions.lastLatencyMsById()["int-mcp-proj"]).toBe("number");
  expect(actions.testingServerId()).toBe(null);
});
