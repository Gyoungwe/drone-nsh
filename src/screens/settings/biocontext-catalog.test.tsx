import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type BioContextCatalogItem, type DroneClient, type PipeTransport, type SkillsUpdateInput, type SkillsUpdateResult } from "../../client";
import { createMockFixtureDriver } from "../../../tests/mocks";
import { bioContextPreviewEndpoint, isBioContextInstallable, resolveBioContextExposure, sanitizeBioContextEnv } from "./BioContextDetailPane";
import { createRpcHubUpdatesController } from "./plugins/rpc-hub-updates";
import { usePluginHubState } from "./plugins/use-plugin-hub-state";
import { createSkillShelfActions } from "./skill-shelf-actions";
import { bioT } from "./strings-biocontext";

const REALRPC_HARNESS = "../../../tests/harnesses/screens/plugin-hub-realrpc.harness.tsx";

test("BioContextAI & unified update RPCs: RustPipeDriver wire frames and natural Chinese copy without jargon", async () => {
  // Ensure user-facing guidance has ZERO forbidden engineering jargon
  const prose = [
    bioT("runtimeMissingPython"),
    bioT("runtimeMissingJs"),
    bioT("secretKeyNotice"),
    bioT("exposureDeferredNote"),
    bioT("exposureCodemodeNote"),
    bioT("skillUpdateRateLimited"),
  ].join(" ");
  for (const banned of ["uvx", "npx", "stdio", "ETag", "nsh", "Node", "Pi "]) {
    expect(prose.includes(banned)).toBe(false);
  }

  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) { onLineFn = onLine; },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() => onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 42 })));
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() => onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true, items: [], tools: [] } })));
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.browseBioContextCatalog!({ direction: "genomics", cloudOnly: true });
  await driver.settings.getBioContextServerTools!({ id: "biocontext-ai/knowledgebase-mcp" });
  await driver.settings.checkSkillUpdates!({ force: true });
  await driver.settings.updateSkills!({ ids: ["bulk-rnaseq"], previewOnly: true });
  await driver.plugins.checkUpdates!({ force: true });
  driver.disconnect();

  expect(sentFrames).toEqual([
    { method: "settings.browseBioContextCatalog", args: [{ direction: "genomics", cloudOnly: true }] },
    { method: "settings.getBioContextServerTools", args: [{ id: "biocontext-ai/knowledgebase-mcp" }] },
    { method: "skills.checkUpdates", args: [{ force: true }] },
    { method: "skills.update", args: [{ ids: ["bulk-rnaseq"], previewOnly: true }] },
    { method: "plugins.checkUpdates", args: [{ force: true }] },
  ]);

  const mock = createMockFixtureDriver();
  const browse = await mock.settings.browseBioContextCatalog!({ cloudOnly: true });
  expect(browse.items.every((i) => i.installMode === "cloud-https")).toBe(true);
  expect(browse.items.length).toBeGreaterThanOrEqual(3);
  const tools = await mock.settings.getBioContextServerTools!({ id: "mims-harvard/ToolUniverse" });
  expect(tools.toolCount).toBe(2915);
  expect(tools.truncated).toBe(true);
});

test("BioContextAI UI: 6-direction pills, cloud filter, manual-review block, lazy tool drawer & one-click deferred/codemode install", async () => {
  const app = await open(REALRPC_HARNESS, {
    width: 1280,
    height: 800,
    platform: "macos",
    host: { params: { initialDiscoverySection: "biocontext" } },
  });

  await app.waitFor("id:biocontext-catalog-view");
  await app.waitFor("id:biocontext-card-biocontext-kb");
  await app.waitFor("id:biocontext-card-biomart-mcp");
  await app.waitFor("id:biocontext-sync-time");

  // 6 scientific direction pills + cloud-only toggle present
  for (const dir of ["all", "genomics", "single-cell", "literature-clinical", "protein-drug", "pathway-kg", "imaging-workflow"]) {
    expect(app.shows(`id:biocontext-dir-${dir}`)).toBe(true);
  }
  expect(app.shows("id:biocontext-cloud-only-toggle")).toBe(true);

  // Manual-review item (jzinno/biomart-mcp) shows View Source and NEVER has one-click connect
  expect(app.shows("id:biocontext-source-btn-biomart-mcp")).toBe(true);
  expect(app.shows("id:biocontext-connect-btn-biomart-mcp")).toBe(false);

  // Filter by direction -> Protein & Drug
  await app.press("id:biocontext-dir-protein-drug");
  await app.waitFor("id:biocontext-card-tooluniverse");
  expect(app.shows("id:biocontext-card-biocontext-kb")).toBe(false);

  // Open ToolUniverse detail pane -> lazy tools load + codemode preview
  await app.press("id:biocontext-details-btn-tooluniverse");
  await app.waitFor("id:biocontext-detail-pane");
  await app.waitFor("id:biocontext-confirm-preview");
  await app.waitFor("id:biocontext-tools-list");
  const tuText = app.texts("id:biocontext-detail-pane").join("\n");
  expect(tuText).toContain("代码沙盒");
  expect(tuText).toContain("find_drug_targets");

  // Switch back to all + cloud-only -> connect BioContext Knowledgebase
  await app.press("id:biocontext-dir-all");
  await app.press("id:biocontext-cloud-only-toggle");
  await app.waitFor("id:biocontext-card-biocontext-kb");
  expect(app.shows("id:biocontext-card-anndata-mcp")).toBe(false);

  await app.press("id:biocontext-connect-btn-biocontext-kb");
  await app.waitFor("id:biocontext-confirm-install-btn");
  expect(app.texts("id:biocontext-confirm-preview").join(" ")).toContain("https://mcp.biocontext.ai/mcp/");
  await app.press("id:biocontext-confirm-install-btn");
  await app.waitFor("id:biocontext-notice");
  expect(app.texts("id:biocontext-card-biocontext-kb").join(" ")).toContain("已接入");
});

test("BioContextAI narrow modal & missing local runtime friendly guidance + secret account jump", async () => {
  const app = await open(REALRPC_HARNESS, {
    width: 768,
    height: 1024,
    platform: "macos",
    host: { params: { initialDiscoverySection: "biocontext", missingRuntime: true } },
  });

  await app.waitFor("id:biocontext-card-biomcp");
  await app.press("id:biocontext-details-btn-biomcp");
  await app.waitFor("id:biocontext-detail-modal");
  await app.waitFor("id:biocontext-runtime-missing-banner");
  await app.waitFor("id:biocontext-secret-guidance");
  expect(app.shows("id:biocontext-open-accounts-btn")).toBe(true);
  const modalText = app.texts("id:biocontext-detail-modal").join("\n");
  expect(modalText).toContain("Python 工具运行器");
  expect(modalText).toContain("NCBI_API_KEY");
});

test("Security boundaries: BioContext install guards, secret env stripping, ToolUniverse codemode & update race/block guards", async () => {
  const baseItem: BioContextCatalogItem = {
    id: "mims-harvard/ToolUniverse",
    serverName: "tooluniverse",
    name: "Harvard ToolUniverse",
    description: "Large toolset",
    direction: "protein-drug",
    installability: "installable",
    installMode: "local-stdio",
    transport: "stdio",
    command: "uv",
    args: ["run", "tooluniverse-smcp-stdio"],
    defaultExposure: "deferred",
    authKind: "none",
    license: "Apache-2.0",
    homepage: "https://github.com/mims-harvard/ToolUniverse",
    toolCount: 0,
    installed: false,
  };
  // ToolUniverse ALWAYS resolves to codemode even when toolCount=0 & defaultExposure="deferred"
  expect(resolveBioContextExposure(baseItem)).toBe("codemode");
  expect(resolveBioContextExposure({ ...baseItem, id: "org/small-mcp", serverName: "small-mcp", toolCount: 12 })).toBe("deferred");
  // manual-review and metadata-only are strictly non-installable even if installability/installMode disagree
  expect(isBioContextInstallable({ ...baseItem, installability: "manual-review" })).toBe(false);
  expect(isBioContextInstallable({ ...baseItem, installability: "installable", installMode: "manual-review" })).toBe(false);
  expect(isBioContextInstallable({ ...baseItem, installability: "metadata-only", installMode: "metadata-only" })).toBe(false);
  expect(bioContextPreviewEndpoint({ ...baseItem, command: undefined, args: undefined })).toBe("");
  // Sensitive env keys are stripped before calling installCatalogConnector
  expect(sanitizeBioContextEnv(
    { MCP_LOG_LEVEL: "info", UV_PYTHON: "3.12", NCBI_API_KEY: "leaked", CUSTOM_TOKEN: "tok", OMOP_SECRET: "s", MY_SPECIAL: "secret" },
    ["MY_SPECIAL"],
  )).toEqual({ MCP_LOG_LEVEL: "info", UV_PYTHON: "3.12" });

  // Skill update preview cancel race + severity=block refusal + 40-char targetCommit pinning + repo dot clear
  let resolvePreview!: (res: SkillsUpdateResult) => void;
  const updateCalls: SkillsUpdateInput[] = [];
  const fakeClient = {
    settings: {
      listSkills: async () => [],
      checkSkillUpdates: async () => ({
        checkedAt: "2026-12-29T12:00:00Z",
        skills: [{ id: "bulk-rnaseq", scope: "global" as const, repo: "K-Dense-AI/scientific-agent-skills", currentCommit: "1".repeat(40), latestCommit: "a".repeat(40), updateAvailable: true }],
        repos: [{ repo: "K-Dense-AI/scientific-agent-skills", installedCommit: "1".repeat(40), latestCommit: "a".repeat(40), updateAvailable: true, skillNames: ["bulk-rnaseq"] }],
      }),
      updateSkills: async (input: SkillsUpdateInput) => {
        updateCalls.push(input);
        if (input.previewOnly && input.ids?.[0] === "race-skill") {
          return new Promise<SkillsUpdateResult>((r) => { resolvePreview = r; });
        }
        return {
          previewOnly: Boolean(input.previewOnly),
          diffs: [{ id: "bulk-rnaseq", repo: "K-Dense-AI/scientific-agent-skills", oldCommit: "1".repeat(40), newCommit: "a".repeat(40), filesAdded: 1, filesModified: 0, filesRemoved: 0, newScripts: [], securityFindings: [], blocked: false }],
          updated: input.previewOnly ? [] : ["bulk-rnaseq"],
          skipped: [],
          failed: [],
        };
      },
    },
  } as unknown as DroneClient;
  const actions = createSkillShelfActions({ client: () => fakeClient, skills: () => [], onSkillsChange: () => {}, revealRepo: () => {} });
  // Cancel while loading -> late resolve MUST NOT reopen modal
  const p = actions.previewSkillUpdate({ ids: ["race-skill"] });
  actions.cancelSkillUpdatePreview();
  resolvePreview({ previewOnly: true, diffs: [], updated: [], skipped: [], failed: [] });
  await p;
  expect(actions.pendingSkillUpdate()).toBe(null);

  // Security finding with severity="block" blocks confirm even if blocked=false
  actions.pendingSkillUpdate.set({
    input: { ids: ["evil"] }, loading: false, error: null,
    result: { previewOnly: true, updated: [], skipped: [], failed: [], diffs: [{ id: "evil", repo: "x/y", oldCommit: null, newCommit: "b".repeat(40), filesAdded: 1, filesModified: 0, filesRemoved: 0, newScripts: [], securityFindings: [{ code: "RCE", severity: "block", file: "scripts/run.sh", message: "blocked" }], blocked: false }] },
  });
  await actions.confirmSkillUpdate();
  expect(updateCalls.length).toBe(1);

  // Normal check + preview + confirm pins 40-char targetCommit and clears repo update dot
  await actions.checkRepoUpdates();
  expect(actions.repoUpdateInfo("K-Dense-AI/scientific-agent-skills")?.updateAvailable).toBe(true);
  await actions.previewSkillUpdate({ ids: ["bulk-rnaseq"] });
  await actions.confirmSkillUpdate();
  expect(updateCalls[updateCalls.length - 1]?.targetCommit).toBe("a".repeat(40));
  expect(actions.repoUpdateInfo("K-Dense-AI/scientific-agent-skills")?.updateAvailable).toBe(false);

  // Plugin checkUpdates handles RPC failure & rateLimited cleanly; applyUpdate rejects empty digest
  const hubErr = usePluginHubState("discover", {
    snapshot: () => ({ packs: [], accounts: {}, grants: {} }),
    dispatch: () => {},
    disconnect: () => {},
    checkUpdates: async () => { throw new Error("network down"); },
  });
  await hubErr.checkUpdates(true);
  expect(hubErr.notice()).toContain("失败");

  const hubRate = usePluginHubState("discover", {
    snapshot: () => ({ packs: [], accounts: {}, grants: {} }),
    dispatch: () => {},
    disconnect: () => {},
    checkUpdates: async () => ({ checkedAt: "2026-12-29T12:00:00Z", rateLimited: true, items: [] }),
  });
  await hubRate.checkUpdates(true);
  expect(hubRate.notice()).toContain("速率上限");

  const ctrl = createRpcHubUpdatesController({
    client: { plugins: { update: async () => ({ ok: true }) } } as unknown as DroneClient,
    metaByPackId: new Map([["lit", { pluginKey: "builtin:lit", installId: "inst-1", permissionsMtimeMs: 0, providers: [], grantsByProvider: new Map() }]]),
    resolveCwd: () => undefined,
    isDisposed: () => false,
    setBusy: () => {},
    onUpdated: async () => {},
  });
  let digestErr = "";
  try { await ctrl.applyUpdate("lit", "   "); } catch (e) { digestErr = e instanceof Error ? e.message : String(e); }
  expect(digestErr.length).toBeGreaterThan(0);
});
