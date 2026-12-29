import { expect, open, test } from "nsh/test";
import { mockHubData } from "../../../../tests/fixtures/plugins/demo-hub-data";
import { copy } from "./strings-plugins";
import { gridColumns, usePluginHubState } from "./use-plugin-hub-state";

test("catalog exposes 18 full prompts, zero demo copy, and launches through onLaunchPrompt", () => {
  const launched: string[] = [];
  const hub = usePluginHubState("discover", mockHubData(), {
    onLaunchPrompt: ({ message }) => { launched.push(message); },
  });
  expect(hub.view()).toBe("discover");
  expect(hub.results().length).toBe(6);
  expect(hub.data().packs.flatMap(p => p.skills).length).toBe(37);
  expect(hub.data().packs[4]!.providers[3]!.domains).toEqual(["drivemcp.googleapis.com"]);

  // Verify zero demo/drill/mock strings remain in production labels.
  const prodLabels = [
    copy("resignGrant"), copy("connectAccount"), copy("addApiKey"), copy("addContactEmail"),
    copy("saveAndAuthorize"), copy("pasteApiKey"), copy("removeAllAccountsAndLinked"),
    copy("startProjectConversation"), copy("fetchSecurityPreview"), copy("confirmInstall"),
  ].join(" ");
  for (const banned of ["演练", "模拟", "测试 Key", "测试账号", "虚构值", "演示", "静态预览", "evil.example"]) {
    expect(prodLabels.includes(banned)).toBe(false);
  }

  for (const pack of hub.data().packs) {
    hub.open(pack.id);
    expect(pack.prompts.length).toBe(3);
    if (!pack.installed) {
      hub.launch("preview", pack.views[0]?.id);
      expect(launched.includes("preview")).toBe(false);
      hub.act(pack.id, { type: "install", installed: true });
    }
    for (const [text] of pack.prompts) {
      hub.launch(text, pack.views[0]?.id);
    }
  }
  expect(launched.length).toBe(18);
});

test("paused domain drift grant blocks account switching until re-signed, and disconnect isolates providers", async () => {
  const source = mockHubData();
  const hub = usePluginHubState("installed", source);
  // genomics/AlphaGenome starts in paused_domain_drift with real driftDiff.
  expect(hub.grant("genomics", "AlphaGenome")?.paused).toBe(true);
  expect(hub.grant("genomics", "AlphaGenome")?.driftDiff?.addedDomains).toEqual(["batch.gdmscience.googleapis.com"]);
  hub.act("genomics", { type: "switch", provider: "AlphaGenome", accountId: "personal" });
  expect(hub.grant("genomics", "AlphaGenome")?.accountId).toBe("lab");
  expect(hub.grant("compute", "NCBI")?.paused).toBe(false);

  // Re-signing clears paused state and driftDiff.
  hub.act("genomics", { type: "sign", provider: "AlphaGenome" });
  expect(hub.grant("genomics", "AlphaGenome")?.paused).toBe(false);
  expect(hub.grant("genomics", "AlphaGenome")?.driftDiff).toBe(null);

  await hub.connectAccount("literature", { provider: "NCBI", method: "key", label: "Workstation", secret: "sk-123" });
  expect(source.snapshot().accounts.NCBI!.length).toBe(3);
  hub.act("literature", { type: "switch", provider: "NCBI" });
  expect(hub.grant("compute", "NCBI")?.accountId).toBe("lab");

  hub.disconnect("NCBI");
  expect(hub.grant("compute", "NCBI")?.accountId).toBe(undefined);
  expect(source.snapshot().accounts.NCBI!.length).toBe(0);
  expect(hub.grant("workspace", "Zotero")?.accountId).toBe("personal");
});

test("search, filters, independent capability state and exclusive permission reset", () => {
  const hub = usePluginHubState("discover", mockHubData());
  expect([366, 736, 1040, 1400].map(gridColumns)).toEqual([1, 2, 3, 3]);
  hub.query.set("/citation-audit");
  expect(hub.results().map(p => p.id)).toEqual(["literature"]);
  hub.query.set("");
  hub.free.set(true);
  hub.interactive.set(true);
  expect(hub.results().map(p => p.id)).toEqual(["literature", "compute"]);
  hub.act("literature", { type: "skill", id: "pubmed_database" });
  hub.act("literature", { type: "refresh", id: "citations_viewer" });
  hub.act("literature", { type: "revoke", id: "read" });
  expect(hub.current()?.permissions.length).toBe(3);
  hub.act("literature", { type: "revoke" });
  expect(hub.current()?.permissions.map(p => p.scope)).toEqual(["shared", "system"]);
  expect(hub.current()?.skills[0]?.enabled).toBe(false);
  expect(hub.current()?.servers[0]?.refreshed).toBe(true);
});

test("real-RPC discovery counts, uninstall confirmation, readable skills, import security diff, driftDiff resign, and legacy fallback", async () => {
  // 1) Real-RPC-contract harness verifies discovery counts, badges, skills, import security diff, and accounts.
  const app = await open("../../../../tests/harnesses/screens/plugin-hub-realrpc.harness.tsx", { platform: "macos", width: 1440, height: 900 });
  await app.waitFor("id:featured-task");
  const discTexts = app.texts("id:discovery").join(" ");
  expect(discTexts.includes("5 Skill · 1 MCP · 1 视图")).toBe(true);
  expect(discTexts.includes("13 Skill · 0 MCP · 1 视图")).toBe(true);
  expect(discTexts.includes("文献检索与引文核验")).toBe(true);

  // Clicking "已添加 ✓" opens uninstall confirmation modal instead of silently removing.
  await app.press("id:install-literature");
  await app.waitFor("id:uninstall-confirm-modal");
  await app.press("取消");
  await app.waitUntil(() => !app.shows("id:uninstall-confirm-modal"));

  // Open literature detail -> sticky header + Skills tab shows readable skill name & description + SKILL.md modal.
  await app.press("id:featured-task");
  await app.waitFor("id:plugin-detail-sticky-header");
  await app.press("id:tab-skills");
  await app.waitFor("id:skill-doc-pubmed_database");
  const detailTexts = app.texts("id:plugin-detail").join(" ");
  expect(detailTexts.includes("PubMed 生物医学文献检索")).toBe(true);
  await app.press("id:skill-doc-pubmed_database");
  await app.waitFor("id:skill-doc-modal");
  await app.press("关闭");

  // Switch to genomics -> Accounts tab shows displayName, real driftDiff banner, and resign with nextDomainsHash succeeds.
  await app.press("id:index-genomics");
  await app.press("id:tab-accounts");
  await app.waitFor("id:breaker-AlphaGenome");
  const breakerText = app.texts("id:breaker-AlphaGenome").join(" ");
  expect(breakerText.includes("batch.gdmscience.googleapis.com")).toBe(true);
  expect(breakerText.includes("evil.example")).toBe(false);
  await app.press("id:sign-AlphaGenome");
  await app.waitUntil(() => !app.shows("id:breaker-AlphaGenome"));

  // Open import wizard with `owner/repo` shorthand -> normalizes and displays real security preview diff card.
  await app.press("id:hub-add");
  await app.waitFor("id:import-0");
  await app.press("id:import-0");
  await app.waitFor("id:import-source-input");
  await app.type("id:import-source-input", "google-deepmind/science-skills");
  await app.press("id:import-preview-btn");
  await app.waitFor("id:import-preview-card");
  const previewText = app.texts("id:import-preview-card").join(" ");
  expect(previewText.includes("sha256:9f84c2e1b7a041d3c9f58a22")).toBe(true);
  expect(previewText.includes("eutils.ncbi.nlm.nih.gov")).toBe(true);
  await app.press("id:import-confirm-install");

  // 2) Legacy host without client.plugins falls back to ResourceComponentsPage with zero mockHubData.
  const legacyApp = await open("../../../../__app_harness__.tsx", { platform: "macos", width: 1440, height: 900 });
  await legacyApp.waitFor("id:screen-home");
  await legacyApp.press("id:sidebar-nav-resources");
  await legacyApp.waitFor("id:hub-legacy-fallback");
  await legacyApp.waitFor("id:resources-header");
  expect(legacyApp.shows("id:featured-task")).toBe(false);
});

test("unified discovery 3-section bar, slim Skill/MCP links back to Discovery, and plugin update check/preview/apply", async () => {
  const app = await open("../../../../tests/harnesses/screens/plugin-hub-realrpc.harness.tsx", {
    platform: "macos",
    width: 1280,
    height: 800,
  });

  // 1) Top discovery segment bar filters all 3 ecosystems
  await app.waitFor("id:discovery-section-bar");
  await app.press("id:discovery-section-skills");
  await app.waitFor("id:skill-source-card-grid");
  expect(app.shows("id:discovery-packs-section")).toBe(false);

  await app.press("id:discovery-section-biocontext");
  await app.waitFor("id:biocontext-catalog-view");
  expect(app.shows("id:skill-source-card-grid")).toBe(false);

  await app.press("id:discovery-section-all");
  await app.waitFor("id:discovery-packs-section");

  // 2) Slim MCP component page -> quiet link jumps straight to Discovery -> BioContext MCP
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-tab-mcp");
  await app.waitFor("id:resources-mcp-go-discovery");
  await app.press("id:resources-mcp-go-discovery");
  await app.waitFor("id:biocontext-catalog-view");

  // 3) Plugin Check Updates -> badge + per-row badge + sticky preview update modal + apply
  await app.waitFor("id:hub-check-updates");
  await app.press("id:hub-check-updates");
  await app.waitFor("id:hub-updates-badge");
  await app.press("id:hub-installed");
  await app.waitFor("id:preview-update-literature");
  await app.press("id:preview-update-literature");
  await app.waitFor("id:plugin-update-preview-modal");
  await app.waitFor("id:plugin-update-commit-diff");
  await app.waitFor("id:plugin-update-drift-notice");
  expect(app.texts("id:plugin-update-commit-diff").join(" ")).toContain("370f8f33 → 91e4c8d2");
  await app.press("id:plugin-update-confirm-btn");
  await app.waitUntil(() => !app.shows("id:plugin-update-preview-modal"));
  await app.waitFor("id:hub-notice");
  expect(app.texts("id:hub-notice").join(" ")).toContain("1");
});
