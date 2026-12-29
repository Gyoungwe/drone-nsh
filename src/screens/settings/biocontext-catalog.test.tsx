import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { createMockFixtureDriver } from "../../../tests/mocks";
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
