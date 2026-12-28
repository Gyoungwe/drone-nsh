import { expect, open, test } from "nsh/test";
import { mockHubData } from "./demo-hub-data";
import { gridColumns, usePluginHubState } from "./use-plugin-hub-state";

test("catalog exposes 18 full prompts and keeps explicit actions separate from installation", () => {
  const hub = usePluginHubState();
  expect(hub.view()).toBe("discover");
  expect(hub.results().length).toBe(6);
  expect(hub.data().packs.flatMap(p => p.skills).length).toBe(37);
  expect(hub.data().claims.length).toBe(4);
  expect(hub.data().rows.length).toBe(5);
  expect(hub.data().packs[4]!.providers[3]!.domains).toEqual(["drivemcp.googleapis.com"]);
  for (const pack of hub.data().packs) {
    hub.open(pack.id);
    expect(pack.prompts.length).toBe(3);
    if (!pack.installed) {
      hub.launch("preview", pack.views[0]!.id);
      expect(hub.session()).toBe(null);
      hub.act(pack.id, { type: "install", installed: true });
    }
    for (const [text] of pack.prompts) {
      hub.launch(text, pack.views[0]!.id);
      hub.launch("duplicate", "dataset");
      expect(hub.session()?.message).toBe(text);
      hub.session.set(null);
    }
  }
});

test("domain pause locks only the affected grant and cannot be bypassed by switching accounts", () => {
  const source = mockHubData();
  const { act, grant, disconnect } = usePluginHubState("installed", source);
  const provider = "NCBI";
  act("literature", { type: "pause", provider });
  act("literature", { type: "switch", provider, accountId: "personal" });
  expect(grant("literature", provider)?.accountId).toBe("lab");
  expect(grant("compute", provider)?.paused).toBe(false);
  act("literature", { type: "sign", provider });
  act("literature", { type: "addAccount", provider });
  expect(source.snapshot().accounts.NCBI!.length).toBe(3);
  act("literature", { type: "switch", provider });
  expect(grant("compute", provider)?.accountId).toBe("lab");
  disconnect(provider);
  expect(grant("compute", provider)?.accountId).toBe(undefined);
  expect(source.snapshot().accounts.NCBI!.length).toBe(0);
  expect(grant("workspace", "Zotero")?.accountId).toBe("personal");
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

test("native discovery to citation review, account drill and advanced components", async () => {
  const app = await open("../../../../__app_harness__.tsx", { platform: "macos", width: 1440, height: 900 });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-nav-resources");
  await app.waitFor("id:featured-task");
  await app.press("id:featured-task");
  await app.press("id:prompt-1");
  await app.press("id:claim-02");
  await app.press("id:review-claim");
  await app.waitFor("id:review");
  expect(app.texts("id:review").join("")).toContain("02 · 支持 · p.6");
  await app.press("id:back-pack");
  await app.press("id:tab-accounts");
  await app.press("id:pause-NCBI");
  await app.waitFor("id:breaker-NCBI");
  await app.press("id:sign-NCBI");
  await app.waitUntil(() => !app.shows("id:breaker-NCBI"));
  await app.press("id:hub-more");
  await app.press("id:hub-components");
  await app.waitFor("id:resources-header");
  await app.press("id:hub-back");
  await app.waitFor("id:featured-task");
});
