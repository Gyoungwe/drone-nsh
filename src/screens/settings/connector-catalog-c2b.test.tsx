import { createMockFixtureDriver } from "../../../tests/mocks";
import { expect, open, test } from "nsh/test";
import {
  createDroneClient,
  RustPipeDriver,
  type ConnectorCatalogExposure,
  type PipeTransport,
} from "../../client";
import {
  isConnectorReadOnly,
  needsEditableUrl,
  normalizeEnvHints,
  resolveConnectorServerName,
} from "./ConnectorCatalogModal";

test("C2b-connector-catalog: mock-driver & RustPipeDriver align with browse/install RPC contract", async () => {
  expect(
    normalizeEnvHints(["ZOTERO_API_KEY", { key: "ZOTERO_LIBRARY_ID", secret: false }]).map(
      (h) => [h.key, h.secret],
    ),
  ).toEqual([
    ["ZOTERO_API_KEY", true],
    ["ZOTERO_LIBRARY_ID", false],
  ]);

  const mock = createMockFixtureDriver();

  // 1. Browse all 3 sources
  const curated = await mock.settings.browseConnectorCatalog!({ source: "curated-research" });
  expect(curated.sources.map((s) => s.id)).toEqual([
    "curated-research",
    "biocontext-registry",
    "official-mcp-registry",
  ]);
  expect(curated.activeSource).toBe("curated-research");
  expect(curated.items.some((i) => i.serverName === "biomcp" && i.authKind === "none" && i.readOnly)).toBe(true);
  expect(curated.items.some((i) => i.serverName === "biocontext-kb")).toBe(true);
  expect(curated.items.some((i) => i.serverName === "embl-ebi")).toBe(true);
  expect(curated.items.some((i) => i.serverName === "zotero-mcp" && !i.readOnly)).toBe(true);
  expect(curated.items.some((i) => i.serverName === "benchling" && i.authKind === "oauth")).toBe(true);
  expect(curated.items.some((i) => i.serverName === "biorender" && i.authKind === "oauth")).toBe(true);
  expect(curated.items.some((i) => i.serverName === "github" && i.authKind === "oauth")).toBe(true);
  expect(curated.items.some((i) => i.serverName === "notion" && i.authKind === "oauth")).toBe(true);
  expect(
    curated.items.some((i) => i.serverName === "tooluniverse" && i.defaultExposure === "codemode"),
  ).toBe(true);

  const benchlingItem = curated.items.find((i) => i.serverName === "benchling")!;
  expect(needsEditableUrl(benchlingItem)).toBe(true);
  expect(isConnectorReadOnly(benchlingItem)).toBe(false);

  const biomcpItem = curated.items.find((i) => i.serverName === "biomcp")!;
  expect(needsEditableUrl(biomcpItem)).toBe(false);
  expect(isConnectorReadOnly(biomcpItem)).toBe(true);

  const biocontext = await mock.settings.browseConnectorCatalog!({ source: "biocontext-registry" });
  expect(biocontext.activeSource).toBe("biocontext-registry");
  expect(biocontext.items.length).toBeGreaterThan(0);

  const official = await mock.settings.browseConnectorCatalog!({ source: "official-mcp-registry" });
  expect(official.activeSource).toBe("official-mcp-registry");
  expect(official.items.length).toBeGreaterThan(0);

  // Keyword filter
  const filtered = await mock.settings.browseConnectorCatalog!({
    source: "curated-research",
    query: "tooluniverse",
  });
  expect(filtered.items.map((i) => i.serverName)).toEqual(["tooluniverse"]);

  // 2. Reject "direct" exposure strictly
  let directErr = "";
  try {
    await mock.settings.installCatalogConnector!({
      id: "curated:biomcp",
      name: "biomcp",
      transport: "streamable-http",
      url: "https://biomcp.org/mcp",
      exposure: "direct" as unknown as ConnectorCatalogExposure,
    });
  } catch (err) {
    directErr = err instanceof Error ? err.message : String(err);
  }
  expect(directErr).toContain("禁止 direct");

  // 3. Install BioMCP (deferred) & ToolUniverse (codemode) -> live updates listIntegrations & installed flag
  const installedBio = await mock.settings.installCatalogConnector!({
    id: "curated:biomcp",
    name: "biomcp",
    transport: "streamable-http",
    exposure: "deferred",
    url: "https://biomcp.org/mcp",
  });
  expect(installedBio.ok).toBe(true);
  expect(installedBio.serverName).toBe("biomcp");
  expect(installedBio.exposure).toBe("deferred");
  expect(installedBio.entry?.name).toBe("biomcp");

  const installedTU = await mock.settings.installCatalogConnector!({
    id: "curated:tooluniverse",
    name: "tooluniverse",
    transport: "stdio",
    command: "uvx",
    args: ["tooluniverse-mcp"],
    exposure: "codemode",
  });
  expect(installedTU.ok).toBe(true);
  expect(installedTU.exposure).toBe("codemode");

  const integrationsAfter = await mock.settings.listIntegrations();
  expect(integrationsAfter.some((i) => i.kind === "mcp" && i.name === "biomcp")).toBe(true);
  expect(integrationsAfter.some((i) => i.kind === "mcp" && i.name === "tooluniverse")).toBe(true);

  const curatedAfter = await mock.settings.browseConnectorCatalog!({ source: "curated-research" });
  expect(curatedAfter.items.find((i) => i.serverName === "biomcp")?.installed).toBe(true);
  expect(curatedAfter.items.find((i) => i.serverName === "tooluniverse")?.installed).toBe(true);

  // 4. OAuth connector install registers connector entry for authorizeConnector
  const installedBenchling = await mock.settings.installCatalogConnector!({
    id: "curated:benchling",
    name: "benchling",
    transport: "streamable-http",
    exposure: "deferred",
    url: "https://my-lab.benchling.com/mcp",
  });
  expect(installedBenchling.ok).toBe(true);
  expect(installedBenchling.connectorId).toBe("benchling");
  await mock.settings.authorizeConnector!("benchling");
  const connectorsAfter = await mock.settings.listConnectors!();
  expect(connectorsAfter.find((c) => c.id === "benchling")?.connected).toBe(true);

  // 5. RustPipeDriver wire frames match locked C2a host RPC contract (including transport/command/args)
  expect(
    resolveConnectorServerName({
      id: "biocontext-kb",
      name: "BioContextAI KB",
      description: "KB",
      sourceId: "curated-research",
      transport: "streamable-http",
      authKind: "none",
      accessMode: "read-only",
      defaultExposure: "deferred",
      license: "Apache-2.0",
      installed: false,
    }),
  ).toBe("biocontext-kb");

  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 99 })),
        );
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })),
        );
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.browseConnectorCatalog!({
    source: "biocontext-registry",
    query: "string",
    refresh: true,
  });
  await driver.settings.installCatalogConnector!({
    id: "zotero-mcp",
    name: "zotero-mcp",
    transport: "stdio",
    command: "uvx",
    args: ["zotero-mcp"],
    exposure: "deferred",
    env: { ZOTERO_API_KEY: "secret-key", ZOTERO_LIBRARY_ID: "424242" },
  });
  driver.disconnect();

  expect(sentFrames).toEqual([
    {
      method: "settings.browseConnectorCatalog",
      args: [{ source: "biocontext-registry", query: "string", refresh: true }],
    },
    {
      method: "settings.installCatalogConnector",
      args: [
        {
          id: "zotero-mcp",
          name: "zotero-mcp",
          transport: "stdio",
          command: "uvx",
          args: ["zotero-mcp"],
          exposure: "deferred",
          env: { ZOTERO_API_KEY: "secret-key", ZOTERO_LIBRARY_ID: "424242" },
        },
      ],
    },
  ]);
});

test("C2b-connector-catalog UI: 3-source browse, 5 security badges, deferred/codemode only, Zotero envHints, BioMCP/ToolUniverse install & OAuth quick-auth", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    host: { params: { initialTab: "integrations" } },
  });

  await app.waitFor("id:settings-tab-integrations");
  await app.waitFor("id:settings-connectors-discover-btn");

  // Open Discover Research Connectors modal
  await app.press("id:settings-connectors-discover-btn");
  await app.waitFor("id:connector-catalog-modal");
  await app.waitFor("id:connector-catalog-card-biomcp");
  await app.waitFor("id:connector-catalog-card-tooluniverse");

  // Verify 3 source capsules
  expect(app.shows("id:connector-catalog-source-curated-research")).toBe(true);
  expect(app.shows("id:connector-catalog-source-biocontext-registry")).toBe(true);
  expect(app.shows("id:connector-catalog-source-official-mcp-registry")).toBe(true);

  // Verify all 5 transparent security badges on BioMCP, Zotero MCP & ToolUniverse
  expect(app.shows("id:connector-badge-transport-biomcp")).toBe(true);
  expect(app.shows("id:connector-badge-auth-biomcp")).toBe(true);
  expect(app.shows("id:connector-badge-access-biomcp")).toBe(true);
  expect(app.shows("id:connector-badge-exposure-biomcp")).toBe(true);
  expect(app.shows("id:connector-badge-license-biomcp")).toBe(true);

  const catalogText = app.texts().join("\n");
  expect(catalogText).toContain("云端 HTTPS");
  expect(catalogText).toContain("本机 Stdio");
  expect(catalogText).toContain("免密钥即用");
  expect(catalogText).toContain("OAuth 2.1 自动授权");
  expect(catalogText).toContain("需 API Key");
  expect(catalogText).toContain("只读");
  expect(catalogText).toContain("可写");
  expect(catalogText).toContain("按需延迟加载 (deferred)");
  expect(catalogText).toContain("代码沙盒 (codemode)");
  expect(catalogText).toContain("不增加常驻系统 Token");

  // Switch between BioContextAI Registry and Official MCP Registry
  await app.press("id:connector-catalog-source-biocontext-registry");
  await app.waitFor("id:connector-catalog-card-stringdb-mcp");

  await app.press("id:connector-catalog-source-official-mcp-registry");
  await app.waitFor("id:connector-catalog-card-arxiv-mcp");

  // Return to Curated Research & search filter
  await app.press("id:connector-catalog-source-curated-research");
  await app.waitFor("id:connector-catalog-card-zotero-mcp");
  await app.type("id:connector-catalog-search-input", "zotero");
  await app.waitFor("id:connector-catalog-card-zotero-mcp");
  expect(app.shows("id:connector-catalog-card-biomcp")).toBe(false);

  // Zotero MCP confirm step: envHints masked input + 0600 notice + ONLY deferred/codemode (no direct)
  await app.press("id:connector-catalog-install-btn-zotero-mcp");
  await app.waitFor("id:connector-confirm-step");
  await app.waitFor("id:connector-confirm-exposure-seg");
  expect(app.shows("id:connector-exposure-opt-deferred")).toBe(true);
  expect(app.shows("id:connector-exposure-opt-codemode")).toBe(true);
  expect(app.shows("id:connector-exposure-opt-direct")).toBe(false);
  expect(app.shows("id:connector-confirm-env-ZOTERO_API_KEY")).toBe(true);
  expect(app.shows("id:connector-confirm-env-ZOTERO_LIBRARY_ID")).toBe(true);
  const confirmZoteroText = app.texts().join("\n");
  expect(confirmZoteroText).toContain("0600");
  expect(confirmZoteroText).toContain("不增加常驻系统 Token");

  await app.type("id:connector-confirm-env-ZOTERO_API_KEY", "zot-demo-key");
  // Verify secret envDraft is cleared when returning to browse and reopening confirm
  await app.press("id:connector-confirm-back-btn");
  await app.waitFor("id:connector-catalog-browse-step");
  await app.press("id:connector-catalog-install-btn-zotero-mcp");
  await app.waitFor("id:connector-confirm-env-ZOTERO_API_KEY");
  expect(app.texts().join("\n")).not.toContain("zot-demo-key");

  await app.type("id:connector-confirm-env-ZOTERO_API_KEY", "zot-demo-key");
  await app.type("id:connector-confirm-env-ZOTERO_LIBRARY_ID", "987654");
  await app.press("id:connector-confirm-submit-btn");
  await app.waitFor("id:settings-integrations-notice");
  await app.waitFor("id:settings-integration-row-mcp-zotero-mcp");

  // Re-open catalog -> clear search -> verify Benchling placeholder URL validation blocks submit
  await app.press("id:settings-connectors-discover-btn");
  await app.waitFor("id:connector-catalog-modal");
  await app.press("id:connector-catalog-search-clear");
  await app.waitFor("id:connector-catalog-card-benchling");
  await app.press("id:connector-catalog-install-btn-benchling");
  await app.waitFor("id:connector-confirm-url-input");
  await app.press("id:connector-confirm-submit-btn");
  await app.waitFor("id:connector-confirm-error");
  await app.press("id:connector-confirm-back-btn");
  await app.waitFor("id:connector-catalog-card-biomcp");

  // Install BioMCP
  await app.press("id:connector-catalog-install-btn-biomcp");
  await app.waitFor("id:connector-confirm-step");
  await app.press("id:connector-confirm-submit-btn");
  await app.waitFor("id:settings-integration-row-mcp-biomcp");

  // Re-open catalog -> install Harvard ToolUniverse (defaults to codemode)
  await app.press("id:settings-connectors-discover-btn");
  await app.waitFor("id:connector-catalog-modal");
  await app.waitFor("id:connector-catalog-card-tooluniverse");
  await app.press("id:connector-catalog-install-btn-tooluniverse");
  await app.waitFor("id:connector-confirm-step");
  await app.press("id:connector-confirm-submit-btn");
  await app.waitFor("id:settings-integration-row-mcp-tooluniverse");

  // Re-open catalog -> install BioRender (OAuth) -> triggers one-click OAuth loopback authorize prompt
  await app.press("id:settings-connectors-discover-btn");
  await app.waitFor("id:connector-catalog-modal");
  await app.waitFor("id:connector-catalog-card-biorender");
  await app.press("id:connector-catalog-install-btn-biorender");
  await app.waitFor("id:connector-confirm-oauth-hint");
  await app.press("id:connector-confirm-submit-btn");
  await app.waitFor("id:settings-connector-oauth-prompt");
  await app.waitFor("id:settings-connector-oauth-quick-btn");

  // Click one-click OAuth quick-authorize button
  await app.press("id:settings-connector-oauth-quick-btn");
  await app.waitFor("id:settings-integrations-notice");
  expect(app.shows("id:settings-connector-oauth-prompt")).toBe(false);
  expect(app.texts().join("\n")).toContain("OAuth 2.1");
});
