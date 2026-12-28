import { expect, open, test } from "nsh/test";
import { mockHubData } from "./demo-hub-data";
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
  const hub = usePluginHubState();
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

test("native discovery, real driftDiff resign, SKILL.md modal, import wizard, and advanced components", async () => {
  const app = await open("../../../../__app_harness__.tsx", { platform: "macos", width: 1440, height: 900 });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-nav-resources");
  await app.waitFor("id:featured-task");
  await app.press("id:featured-task");
  await app.waitFor("id:tab-skills");
  await app.press("id:tab-skills");
  await app.waitFor("id:skill-doc-pubmed_database");
  await app.press("id:skill-doc-pubmed_database");
  await app.waitFor("id:skill-doc-modal");
  await app.press("关闭");

  // Switch to genomics pack and verify real driftDiff banner (zero evil.example) and resign flow.
  await app.press("id:index-genomics");
  await app.press("id:tab-accounts");
  await app.waitFor("id:breaker-AlphaGenome");
  const breakerText = app.texts("id:breaker-AlphaGenome").join(" ");
  expect(breakerText.includes("batch.gdmscience.googleapis.com")).toBe(true);
  expect(breakerText.includes("evil.example")).toBe(false);
  await app.press("id:sign-AlphaGenome");
  await app.waitUntil(() => !app.shows("id:breaker-AlphaGenome"));

  // Open real import wizard, reject malicious URL, and cancel cleanly.
  await app.press("id:hub-add");
  await app.waitFor("id:import-0");
  await app.press("id:import-0");
  await app.waitFor("id:import-source-input");
  await app.type("id:import-source-input", "javascript:alert(1)");
  await app.press("id:import-preview-btn");
  await app.waitFor("id:import-error");
  await app.press("id:import-cancel");

  // Switch to legacy components view and back.
  await app.press("id:hub-more");
  await app.press("id:hub-components");
  await app.waitFor("id:resources-header");
  await app.press("id:hub-back");
  await app.waitFor("id:featured-task");
});
