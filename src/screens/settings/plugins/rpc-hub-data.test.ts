import { effect, signal } from "nsh";
import { expect, test } from "nsh/test";
import type { DroneClient, DroneEvent } from "../../../client";
import type {
  AccountsListResult,
  PluginDetailDto,
  PluginsCatalogResult,
  PluginsListResult,
} from "../../../client/protocol.generated";
import { isPluginsChangedEvent } from "../../../client";
import { createRpcPluginHubDataSource } from "./rpc-hub-data";
import { mapCatalogPack, mergeDetailIntoPack } from "./rpc-hub-mappers";
import { resolvePromptViewer, stats } from "./HubParts";
import { copy } from "./strings-plugins";
import { usePluginHubState } from "./use-plugin-hub-state";

function makeStubClient(overrides?: {
  catalog?: () => Promise<PluginsCatalogResult>;
  list?: () => Promise<PluginsListResult>;
  getDetail?: () => Promise<PluginDetailDto>;
  accountsList?: () => Promise<AccountsListResult>;
}) {
  const listeners = new Set<(e: DroneEvent) => void>();
  const calls: string[] = [];
  const defaultCatalog: PluginsCatalogResult = {
    catalogRevision: "rev-1",
    packs: [{
      packId: "literature",
      pluginKey: "builtin:literature",
      sourceKey: "builtin",
      name: ["科研文献", "Scientific Literature"],
      category: ["文献与引用", "Literature"],
      description: ["检索与核验引文", "Search & audit citations"],
      version: "1.0.0",
      license: "Apache-2.0",
      iconIndex: 0,
      sourcesSummary: "PubMed · OpenAlex",
      prompts: [["检索纵向研究", "Search longitudinal studies"]],
      commands: [{ name: "/papers", task: ["检索论文", "Search papers"] }],
      skillCount: 5,
      mcpCount: 1,
      viewCount: 1,
      requiresAccount: false,
      installed: true,
      installId: "inst-lit",
    }],
  };
  const defaultList: PluginsListResult = {
    revision: 1,
    items: [{
      installId: "inst-lit",
      pluginKey: "builtin:literature",
      sourceKey: "builtin",
      sourceKind: "builtin_pack",
      name: ["科研文献", "Scientific Literature"],
      category: ["文献与引用", "Literature"],
      description: ["检索与核验引文", "Search & audit citations"],
      version: "1.0.0",
      license: "Apache-2.0",
      revision: "r1",
      scope: "project",
      enabled: true,
      installedAt: "2026-12-28T00:00:00Z",
      updatedAt: "2026-12-28T00:00:00Z",
      availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
      skillCount: 5,
      mcpCount: 1,
      viewCount: 1,
    }],
    looseComponentCount: 0,
    summary: { total: 1, ready: 1, needsAttention: 0, disabled: 0 },
  };
  const defaultAccounts: AccountsListResult = {
    revision: 1,
    accounts: [{
      accountId: "acc-1",
      provider: "NCBI",
      label: "Lab",
      maskedHint: "•••• 4821",
      method: "api_key",
      createdAt: "2026-12-28T00:00:00Z",
    }],
    grants: [{
      grantId: "gr-1",
      accountId: "acc-1",
      provider: "NCBI",
      consumerKind: "plugin",
      consumerId: "inst-lit",
      scope: "project",
      domains: ["eutils.ncbi.nlm.nih.gov"],
      domainsHash: "hash-1",
      delivery: "env",
      envKeys: ["NCBI_API_KEY"],
      revision: "r1",
      status: "active",
      grantedAt: "2026-12-28T00:00:00Z",
    }],
  };

  const client = {
    plugins: {
      catalog: async () => { calls.push("catalog"); return overrides?.catalog ? overrides.catalog() : defaultCatalog; },
      list: async () => { calls.push("list"); return overrides?.list ? overrides.list() : defaultList; },
      getDetail: async () => {
        calls.push("getDetail");
        if (overrides?.getDetail) return overrides.getDetail();
        return {
          ...defaultCatalog.packs[0]!,
          installId: "inst-lit",
          availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
          providers: [{ provider: "NCBI", domains: ["eutils.ncbi.nlm.nih.gov"], method: "api_key", delivery: "env", envKeys: ["NCBI_API_KEY"], required: false }],
          accounts: defaultAccounts.accounts,
          grants: defaultAccounts.grants,
          skills: [{ id: "pubmed_database", name: "pubmed_database", enabled: true, hasScripts: false, readableDoc: true }],
          mcpServers: [],
          permissions: [{ ruleId: "perm-1", label: ["读取文件", "Read"], scope: "exclusive", action: "read", subject: "*", revocable: true }],
          permissionsMtimeMs: 123,
          views: [{ id: "citations", name: "Citations Viewer", ownerPluginKey: "builtin:literature", state: "idle", compatible: true }],
        };
      },
      preview: async () => { calls.push("preview"); return { previewDigest: "dig-1", blocked: false, risks: [] } as never; },
      install: async () => { calls.push("install"); return { ok: true } as never; },
      update: async () => ({ ok: true }) as never,
      remove: async () => { calls.push("remove"); return { ok: true } as never; },
      toggle: async () => { calls.push("toggle"); return { ok: true } as never; },
      readSkillDoc: async () => ({ pluginKey: "builtin:literature", skillId: "pubmed_database", content: "# Doc", truncated: false, totalBytes: 5 }),
      accounts: {
        list: async () => { calls.push("accounts.list"); return overrides?.accountsList ? overrides.accountsList() : defaultAccounts; },
        connect: async () => { calls.push("accounts.connect"); return { ok: true } as never; },
        switch: async () => { calls.push("accounts.switch"); return { ok: true } as never; },
        revoke: async () => { calls.push("accounts.revoke"); return { ok: true } as never; },
        resign: async () => { calls.push("accounts.resign"); return { ok: true } as never; },
        disconnectProvider: async () => { calls.push("accounts.disconnectProvider"); return { ok: true } as never; },
        migrationPlan: async () => ({ planId: "p", generatedAt: "", items: [], totalSecrets: 0 }),
        runMigration: async () => ({ ok: true, migratedIds: [], skippedIds: [], failed: [] }),
      },
      listPermissions: async () => ({ mtimeMs: 123, rules: [] }),
      revokePermission: async () => { calls.push("revokePermission"); return { ok: true, ruleId: "perm-1", mtimeMs: 124 }; },
      clearPermissions: async () => { calls.push("clearPermissions"); return { ok: true, clearedCount: 1, mtimeMs: 125 }; },
      openSidecar: async () => { calls.push("openSidecar"); return { instanceId: "sc-1", pluginKey: "builtin:literature", viewId: "citations", panelKey: "sidecar:sc-1", state: "running", url: "http://127.0.0.1:43123/bootstrap" }; },
      stopSidecar: async () => { calls.push("stopSidecar"); return { ok: true as const }; },
      sidecarStatus: async () => [],
      sidecarAction: async () => ({ ok: true }),
    },
    settings: { refreshMcpServer: async () => ({}) as never },
    events: {
      subscribe: (fn: (e: DroneEvent) => void) => {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
    },
  } as unknown as DroneClient;

  return { client, calls, emit: (e: DroneEvent) => { for (const fn of listeners) fn(e); } };
}

test("rpc hub loads catalog/list/accounts and clears grants on disconnect", async () => {
  const { client, emit } = makeStubClient();
  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 10));
  expect(source.snapshot().packs.length).toBe(1);
  expect(source.snapshot().grants["literature/NCBI"]?.accountId).toBe("acc-1");
  expect(source.unsupported?.()).toBe(false);

  emit({ type: "connection_state", state: "disconnected" });
  expect(source.disconnected?.()).toBe(true);
  expect(Object.keys(source.snapshot().grants).length).toBe(0);
  source.dispose?.();
});

test("rpc hub degrades gracefully on isMethodMissingError for legacy hosts", async () => {
  const { client } = makeStubClient({
    catalog: async () => {
      const err = Object.assign(new Error("Unknown method: plugins.catalog"), { code: "METHOD_NOT_FOUND" });
      throw err;
    },
  });
  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 10));
  expect(source.unsupported?.()).toBe(true);
  expect(source.error?.()).toBe(null);
  source.dispose?.();
});

test("rpc hub epoch guard discards stale late refresh responses", async () => {
  let resolveFirst!: (v: PluginsCatalogResult) => void;
  let callNum = 0;
  const { client } = makeStubClient({
    catalog: () => {
      callNum++;
      if (callNum === 1) {
        return new Promise((r) => { resolveFirst = r; });
      }
      return Promise.resolve({
        catalogRevision: "rev-2",
        packs: [{
          packId: "compute", pluginKey: "builtin:compute", sourceKey: "builtin",
          name: ["计算", "Compute"], category: ["计算", "Compute"], description: ["新数据", "Fresh"],
          version: "2.0.0", license: "Apache-2.0", iconIndex: 5, sourcesSummary: "NCBI",
          prompts: [], commands: [], skillCount: 1, mcpCount: 0, viewCount: 1, requiresAccount: false, installed: false,
        }],
      });
    },
  });
  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await source.refresh?.();
  expect(source.snapshot().packs.map((p) => p.id)).toEqual(["compute"]);

  resolveFirst({
    catalogRevision: "rev-1-stale",
    packs: [{
      packId: "stale", pluginKey: "builtin:stale", sourceKey: "builtin",
      name: ["旧数据", "Stale"], category: ["旧", "Old"], description: ["过期", "Stale"],
      version: "0.1.0", license: "MIT", iconIndex: 0, sourcesSummary: "",
      prompts: [], commands: [], skillCount: 0, mcpCount: 0, viewCount: 0, requiresAccount: false, installed: false,
    }],
  });
  await new Promise((r) => setTimeout(r, 10));
  expect(source.snapshot().packs.map((p) => p.id)).toEqual(["compute"]);
  source.dispose?.();
});

test("rpc hub supports real previewImport, installImport, connectAccount, and readSkillDoc", async () => {
  const { client, calls } = makeStubClient();
  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 10));

  const preview = await source.previewImport?.({ source: "google-deepmind/science-skills", subPackage: "literature" });
  expect(preview?.previewDigest).toBe("dig-1");
  const installed = await source.installImport?.({
    source: "google-deepmind/science-skills",
    subPackage: "literature",
    previewDigest: "dig-1",
  });
  expect(installed).toBeTruthy();

  const conn = await source.connectAccount?.("literature", {
    provider: "NCBI",
    method: "key",
    label: "Lab Key",
    secret: "secret-key-val",
  });
  expect(conn?.ok).toBe(true);

  const doc = await source.readSkillDoc?.("literature", "pubmed_database");
  expect(doc).toBe("# Doc");
  expect(calls.includes("preview")).toBe(true);
  expect(calls.includes("install")).toBe(true);
  expect(calls.includes("accounts.connect")).toBe(true);

  // Rejects empty previewDigest on installImport.
  let emptyDigestRejected = false;
  try {
    await source.installImport?.({ source: "google-deepmind/science-skills", previewDigest: "   " });
  } catch {
    emptyDigestRejected = true;
  }
  expect(emptyDigestRejected).toBe(true);

  // Redacts secret if accounts.connect fails and backend echoes it.
  (client.plugins!.accounts as unknown as { connect: () => Promise<never> }).connect = async () => {
    throw new Error("Invalid api_key=my-live-secret-7777 for provider");
  };
  const failedConn = await source.connectAccount?.("literature", {
    provider: "NCBI",
    method: "key",
    secret: "my-live-secret-7777",
  });
  expect(failedConn?.ok).toBe(false);
  expect(failedConn?.error?.includes("my-live-secret-7777")).toBe(false);
  source.dispose?.();
});

test("rpc hub invalidates in-flight refresh on disconnect, clears grants on timeout error, and removes revoked grants on detail reload", async () => {
  let resolveSlow!: (v: PluginsCatalogResult) => void;
  let catalogCall = 0;
  let detailRevoked = false;
  const { client, emit } = makeStubClient({
    catalog: () => {
      catalogCall++;
      if (catalogCall === 2) return new Promise((r) => { resolveSlow = r; });
      if (catalogCall === 3) return Promise.reject(new Error("Pipe invoke timeout: plugins.catalog"));
      return Promise.resolve({
        catalogRevision: "rev-1",
        packs: [{
          packId: "genomics", pluginKey: "builtin:genomics", sourceKey: "builtin",
          name: ["基因", "Genomics"], category: ["基因", "Genomics"], description: ["变异", "Variants"],
          version: "1.0.0", license: "Apache-2.0", iconIndex: 1, sourcesSummary: "ClinVar",
          prompts: [["检查变异", "Check variants"]], commands: [],
          skillCount: 1, mcpCount: 0, viewCount: 0, requiresAccount: true, installed: true, installId: "inst-lit",
        }],
      });
    },
    getDetail: async () => ({
      packId: "genomics", pluginKey: "builtin:genomics", sourceKey: "builtin", installId: "inst-lit",
      name: ["基因", "Genomics"], category: ["基因", "Genomics"], description: ["变异", "Variants"],
      version: "1.0.0", license: "Apache-2.0", sourcesSummary: "ClinVar",
      availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
      prompts: [["检查变异", "Check variants"]], commands: [],
      providers: [{ provider: "NCBI", domains: ["eutils.ncbi.nlm.nih.gov"], method: "api_key", delivery: "env", envKeys: ["NCBI_API_KEY"], required: true }],
      accounts: [],
      grants: detailRevoked
        ? [{ grantId: "gr-1", accountId: "acc-1", provider: "NCBI", consumerKind: "plugin", consumerId: "inst-lit", scope: "project", domains: ["eutils.ncbi.nlm.nih.gov"], domainsHash: "h", delivery: "env", envKeys: ["NCBI_API_KEY"], revision: "r2", status: "revoked", grantedAt: "2026-12-28T00:00:00Z" }]
        : [],
      skills: [], mcpServers: [], permissions: [], views: [],
    }),
  });

  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 10));
  expect(source.snapshot().grants["genomics/NCBI"]?.accountId).toBe("acc-1");

  // Trigger slow refresh #2, then disconnect before it resolves -> late resolution must NOT restore grants.
  const slowP = source.refresh?.();
  emit({ type: "connection_state", state: "disconnected" });
  resolveSlow({ catalogRevision: "rev-late", packs: [] });
  await slowP;
  expect(source.disconnected?.()).toBe(true);
  expect(Object.keys(source.snapshot().grants).length).toBe(0);

  // Timeout error on refresh #3 keeps grants empty (fail-closed) and surfaces error.
  await source.refresh?.();
  expect(Object.keys(source.snapshot().grants).length).toBe(0);
  expect(source.error?.()).toContain("timeout");

  // Reconnect (#4) restores grant, then loadDetail with revoked grant deletes stale grant entry.
  emit({ type: "connection_state", state: "connected" });
  await new Promise((r) => setTimeout(r, 10));
  expect(source.snapshot().grants["genomics/NCBI"]?.accountId).toBe("acc-1");
  detailRevoked = true;
  await source.loadDetail?.("genomics");
  expect(source.snapshot().grants["genomics/NCBI"]).toBe(undefined);

  // Pack with 0 views and missing required account gates cleanly without throwing.
  let capturedMissing: boolean | undefined;
  let capturedViewer: string | undefined = "unset";
  const hub = usePluginHubState("installed", source, {
    onLaunchPrompt: (req) => {
      capturedMissing = req.requiredAccountMissing;
      capturedViewer = req.viewer;
    },
  });
  hub.open("genomics");
  hub.launch("检查变异", undefined);
  expect(capturedMissing).toBe(true);
  expect(capturedViewer).toBe(undefined);
  source.dispose?.();
});

test("P0-10 & P0-11: mapCatalogPack preserves real DTO counts/requiresAccount/sourceLabel, custom views are not collapsed, and default hub has zero mock data", () => {
  const emptyHub = usePluginHubState();
  expect(emptyHub.data().packs.length).toBe(0);
  expect(Object.keys(emptyHub.data().accounts).length).toBe(0);
  expect(Object.keys(emptyHub.data().grants).length).toBe(0);

  const litPack = mapCatalogPack({
    packId: "literature",
    pluginKey: "builtin:literature",
    sourceKey: "google-deepmind/science-skills",
    name: ["文献检索与引文核验", "Literature"],
    category: ["文献", "Literature"],
    description: ["检索与核验", "Search"],
    version: "1.2.0",
    license: "Apache-2.0",
    iconIndex: 0,
    sourcesSummary: "PubMed",
    prompts: [],
    commands: [],
    skillCount: 5,
    mcpCount: 1,
    viewCount: 1,
    requiresAccount: false,
    installed: true,
    installId: "inst-lit",
  }, undefined, undefined);
  expect(stats(litPack)).toBe("5 Skill · 1 MCP · 1 视图");
  expect(litPack.sourceLabel).toBe("google-deepmind/science-skills");

  const genPack = mapCatalogPack({
    packId: "genomics",
    pluginKey: "builtin:genomics",
    sourceKey: "google-deepmind/science-skills",
    name: ["基因组与变异分析", "Genomics"],
    category: ["基因", "Genomics"],
    description: ["变异分析", "Variants"],
    version: "1.4.0",
    license: "Apache-2.0",
    iconIndex: 1,
    sourcesSummary: "AlphaGenome",
    prompts: [],
    commands: [],
    skillCount: 13,
    mcpCount: 0,
    viewCount: 1,
    requiresAccount: true,
    installed: false,
  }, undefined, undefined);
  expect(stats(genPack)).toBe("13 Skill · 0 MCP · 1 视图");
  expect(genPack.requiresAccount).toBe(true);

  const detailed = mergeDetailIntoPack(genPack, {
    pluginKey: "builtin:genomics",
    sourceKey: "acme/custom-plugin",
    revision: "abcdef123456",
    name: ["基因组与变异分析", "Genomics"],
    category: ["基因", "Genomics"],
    description: ["变异分析", "Variants"],
    version: "1.4.0",
    license: "Apache-2.0",
    sourcesSummary: "AlphaGenome",
    availability: { installed: true, enabledInProject: true, accountStatus: "missing", health: "healthy" },
    prompts: [],
    commands: [],
    providers: [{
      provider: "github-remote",
      displayName: ["GitHub 科研代码库", "GitHub Remote"],
      domains: ["api.github.com"],
      method: "oauth",
      delivery: "bearer",
      envKeys: [],
      required: true,
    }],
    accounts: [],
    grants: [],
    skills: [{ id: "pubmed_database", name: "PubMed 生物医学文献检索", description: "检索摘要与全文", enabled: true, hasScripts: false, readableDoc: true }],
    mcpServers: [],
    permissions: [],
    views: [{ id: "protein-3d", name: "Protein 3D Viewer", ownerPluginKey: "builtin:genomics", state: "idle", compatible: true }],
  });
  expect(detailed.skills[0]?.name).toBe("PubMed 生物医学文献检索");
  expect(detailed.skills[0]?.description).toBe("检索摘要与全文");
  expect(detailed.providers[0]?.displayName).toEqual(["GitHub 科研代码库", "GitHub Remote"]);
  expect(detailed.views[0]?.id).toBe("protein-3d");
  expect(detailed.sourceLabel).toBe("acme/custom-plugin @ abcdef12");
});

test("P0-4, P0-6 & P0-7: consumerId uses pluginKey, resign sends nextDomainsHash, and SCIENCE_SKILLS_OFFLINE blocks install with install error title", async () => {
  const { client } = makeStubClient();
  const captured: { connectConsumerId?: string; switchConsumerId?: string; resignHash?: string; installCalled: boolean } = {
    installCalled: false,
  };
  (client.plugins!.accounts as unknown as {
    connect: (i: { consumerId?: string }) => Promise<unknown>;
    switch: (i: { consumerId?: string }) => Promise<unknown>;
    resign: (i: { expectedDomainsHash: string }) => Promise<unknown>;
    list: () => Promise<AccountsListResult>;
  }).connect = async (i) => { captured.connectConsumerId = i.consumerId; return { ok: true }; };
  (client.plugins!.accounts as unknown as { switch: (i: { consumerId?: string }) => Promise<unknown> }).switch = async (i) => {
    captured.switchConsumerId = i.consumerId;
    return { ok: true };
  };
  (client.plugins!.accounts as unknown as { resign: (i: { expectedDomainsHash: string }) => Promise<unknown> }).resign = async (i) => {
    captured.resignHash = i.expectedDomainsHash;
    return { ok: true };
  };
  (client.plugins!.accounts as unknown as { list: () => Promise<AccountsListResult> }).list = async () => ({
    revision: 1,
    accounts: [{ accountId: "acc-1", provider: "NCBI", label: "Lab", maskedHint: "•••• 4821", method: "api_key", createdAt: "" }],
    grants: [{
      grantId: "gr-drift",
      accountId: "acc-1",
      provider: "NCBI",
      consumerKind: "plugin",
      consumerId: "builtin:literature",
      scope: "project",
      domains: ["eutils.ncbi.nlm.nih.gov"],
      domainsHash: "sha256:old-hash",
      delivery: "env",
      envKeys: ["NCBI_API_KEY"],
      revision: "rev-2",
      status: "paused_domain_drift",
      driftDiff: {
        previousDomainsHash: "sha256:old-hash",
        nextDomainsHash: "sha256:new-hash",
        addedDomains: ["batch.ncbi.nlm.nih.gov"],
        removedDomains: [],
        addedEnvKeys: [],
        removedEnvKeys: [],
      },
      grantedAt: "",
    }],
  });
  (client.plugins! as unknown as { preview: () => Promise<unknown>; install: () => Promise<unknown> }).preview = async () => ({
    previewDigest: "dig-offline",
    blocked: false,
    risks: [{ severity: "warn", code: "SCIENCE_SKILLS_OFFLINE", message: "offline" }],
  });
  (client.plugins! as unknown as { install: () => Promise<unknown> }).install = async () => {
    captured.installCalled = true;
    return { ok: true };
  };

  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 15));

  await source.connectAccount?.("literature", { provider: "NCBI", method: "key", secret: "sk-1" });
  expect(captured.connectConsumerId).toBe("builtin:literature");

  source.dispatch("literature", { type: "switch", provider: "NCBI", accountId: "acc-1" });
  await new Promise((r) => setTimeout(r, 15));
  expect(captured.switchConsumerId).toBe("builtin:literature");

  source.dispatch("literature", { type: "sign", provider: "NCBI" });
  await new Promise((r) => setTimeout(r, 15));
  expect(captured.resignHash).toBe("sha256:new-hash");

  source.dispatch("literature", { type: "install", installed: true });
  await new Promise((r) => setTimeout(r, 15));
  expect(captured.installCalled).toBe(false);
  expect(source.errorTitle?.()).toBe(copy("actionErrorInstall"));
  expect(source.error?.()).toBe(copy("offlineInstallBlocked"));
  source.dispose?.();
});

test("accounts.resign fails closed when driftDiff.nextDomainsHash is missing/empty, and uninstall stops sidecars & clears modal on navigation", async () => {
  const { client, calls } = makeStubClient();
  let resignCalls = 0;
  const stoppedPlugins: string[] = [];
  (client.plugins!.accounts as unknown as {
    resign: () => Promise<unknown>;
    list: () => Promise<AccountsListResult>;
  }).resign = async () => { resignCalls++; return { ok: true }; };
  (client.plugins!.accounts as unknown as { list: () => Promise<AccountsListResult> }).list = async () => ({
    revision: 1,
    accounts: [{ accountId: "acc-1", provider: "NCBI", label: "Lab", maskedHint: "•••• 4821", method: "api_key", createdAt: "" }],
    grants: [{
      grantId: "gr-no-hash",
      accountId: "acc-1",
      provider: "NCBI",
      consumerKind: "plugin",
      consumerId: "builtin:literature",
      scope: "project",
      domains: ["eutils.ncbi.nlm.nih.gov"],
      domainsHash: "sha256:stale-old-hash",
      delivery: "env",
      envKeys: ["NCBI_API_KEY"],
      revision: "rev-2",
      status: "paused_domain_drift",
      driftDiff: {
        previousDomainsHash: "sha256:stale-old-hash",
        nextDomainsHash: "   ",
        addedDomains: ["new.ncbi.nlm.nih.gov"],
        removedDomains: [],
        addedEnvKeys: [],
        removedEnvKeys: [],
      },
      grantedAt: "",
    }],
  });
  (client.plugins! as unknown as { stopSidecar: (i: { pluginKey?: string }) => Promise<{ ok: true }> }).stopSidecar = async (i) => {
    if (i.pluginKey) stoppedPlugins.push(i.pluginKey);
    return { ok: true as const };
  };

  const source = createRpcPluginHubDataSource(client, "/workspace/proj-a");
  await new Promise((r) => setTimeout(r, 15));

  // Missing/blank nextDomainsHash must fail-closed without calling resign with stale hash.
  source.dispatch("literature", { type: "sign", provider: "NCBI" });
  await new Promise((r) => setTimeout(r, 15));
  expect(resignCalls).toBe(0);
  expect(source.errorTitle?.()).toBe(copy("actionErrorResign"));
  expect(source.error?.()).toBe(copy("resignMissingHash"));
  expect(source.isBusy?.("sign:literature:NCBI")).toBe(false);

  // Uninstall modal resets on navigation; confirming uninstall removes pack & stops owner sidecars.
  const hub = usePluginHubState("installed", source);
  const pack = source.snapshot().packs[0]!;
  hub.requestUninstall(pack);
  expect(hub.uninstallTarget()?.id).toBe("literature");
  hub.go("discover");
  expect(hub.uninstallTarget()).toBe(null);

  hub.requestUninstall(pack);
  hub.confirmUninstall();
  await new Promise((r) => setTimeout(r, 20));
  expect(calls.includes("remove")).toBe(true);
  expect(stoppedPlugins).toEqual(["builtin:literature"]);
  source.dispose?.();
});

test("Opus R2 P2: built-in drone-builtin:// sourceKey formats human-readable labels while preserving third-party sources", () => {
  const basePack = {
    sourceKey: "drone-builtin://literature",
    pluginKey: "builtin:literature",
    packId: "literature",
    name: ["科研文献", "Literature"] as const,
    category: ["文献", "Literature"] as const,
    description: ["检索", "Search"] as const,
    version: "1.0.0",
    license: "Apache-2.0",
    iconIndex: 0,
    sourcesSummary: "PubMed",
    prompts: [],
    commands: [],
    skillCount: 5,
    mcpCount: 1,
    viewCount: 1,
    requiresAccount: false,
    installed: true,
  };
  expect(mapCatalogPack(basePack, undefined, undefined).sourceLabel).toBe("science-skills");
  expect(mapCatalogPack(basePack, {
    installId: "inst-1", pluginKey: "builtin:literature", sourceKey: "drone-builtin://literature", sourceKind: "builtin_pack",
    name: basePack.name, category: basePack.category, description: basePack.description, version: "1.0.0", license: "Apache-2.0",
    revision: "370f8f33aabb", scope: "project", enabled: true, installedAt: "", updatedAt: "",
    availability: { installed: true, enabledInProject: true, accountStatus: "not_required", health: "healthy" },
    skillCount: 5, mcpCount: 1, viewCount: 1,
  }, undefined).sourceLabel).toBe("science-skills @ 370f8f33");
  expect(mapCatalogPack({ ...basePack, packId: "connectors", sourceKey: "drone-builtin://connectors" }, undefined, undefined).sourceLabel)
    .toBe("MIT · Zotero / GitHub");
  expect(mapCatalogPack({ ...basePack, packId: "ext", pluginKey: "github:acme/bio", sourceKey: "github:acme/bio" }, undefined, undefined).sourceLabel)
    .toBe("github:acme/bio");

  // Clinical pack with both citations and dataset views routes dataset/trial prompts to dataset and paper prompts to citations,
  // and explicit DTO promptItems[index].viewId always takes precedence.
  const clinicalPack = {
    ...mapCatalogPack({
      ...basePack,
      sourceDisplay: "science-skills @ 370f8f33",
      promptItems: [
        { text: ["第一条示例", "Prompt 1"], viewId: "dataset" },
        { text: ["第二条示例", "Prompt 2"], viewId: "citations" },
      ],
    }, undefined, undefined),
    id: "clinical",
    views: [
      { id: "citations", name: "Citations Viewer", owner: "literature" },
      { id: "dataset", name: "Curated Dataset Viewer", owner: "compute" },
    ],
  };
  expect(clinicalPack.sourceLabel).toBe("science-skills @ 370f8f33");
  expect(resolvePromptViewer(clinicalPack, "第一条示例", 0)).toBe("dataset");
  expect(resolvePromptViewer(clinicalPack, "第二条示例", 1)).toBe("citations");
  expect(resolvePromptViewer(clinicalPack, "比对临床试验终点与 FDA 不良事件报告")).toBe("dataset");
  expect(resolvePromptViewer(clinicalPack, "核对这篇临床综述稿件中的全部参考文献引文")).toBe("citations");

  // A3: tokenFallback is preserved strictly for declared providers (Notion integration_token) and omitted for GitHub/Drive.
  const detailWithFallback = mergeDetailIntoPack(undefined, {
    pluginKey: "builtin:workspace",
    sourceKey: "drone-builtin://workspace",
    name: ["课题资料连接", "Connectors"],
    category: ["资料连接", "Connectors"],
    description: ["连接外部资料", "Connect workspace"],
    version: "1.0.0",
    license: "MIT",
    sourcesSummary: "GitHub · Notion",
    availability: { installed: true, enabledInProject: true, accountStatus: "missing", health: "healthy" },
    prompts: [],
    commands: [],
    providers: [
      { provider: "github-remote", domains: ["api.githubcopilot.com"], method: "oauth", delivery: "bearer", envKeys: [], required: false },
      { provider: "notion-remote", domains: ["mcp.notion.com"], method: "oauth", delivery: "bearer", envKeys: [], required: false, tokenFallback: "integration_token" },
    ],
    accounts: [],
    grants: [],
    skills: [],
    mcpServers: [],
    permissions: [],
    views: [],
  });
  expect(detailWithFallback.providers[0]?.tokenFallback).toBe(undefined);
  expect(detailWithFallback.providers[1]?.tokenFallback).toBe("integration_token");

  // B7 regression: pack with requiresAccount=true and all optional providers (e.g. workspace connectors)
  // stays in missingRequiredAccount=true both before AND after loadDetail until at least 1 account is linked.
  const wsCatalogPack = mapCatalogPack({
    ...basePack,
    packId: "workspace",
    pluginKey: "builtin:workspace",
    sourceKey: "drone-builtin://workspace",
    requiresAccount: true,
    installed: true,
    installId: "inst-ws",
  }, undefined, undefined);
  let wsState = { packs: [wsCatalogPack], accounts: {}, grants: {} as Record<string, { accountId?: string; paused: boolean }> };
  const wsSig = signal(wsState);
  const wsHub = usePluginHubState("installed", {
    snapshot: wsSig,
    dispatch: () => {},
    disconnect: () => {},
  });
  // Before loadDetail (providers = [])
  expect(wsHub.missingRequiredAccount(wsSig().packs[0]!)).toBe(true);
  // After loadDetail (mergeDetailIntoPack preserves base.requiresAccount even when all providers have required: false)
  const wsDetailed = mergeDetailIntoPack(wsCatalogPack, {
    pluginKey: "builtin:workspace",
    sourceKey: "drone-builtin://workspace",
    name: ["课题资料连接", "Connectors"],
    category: ["资料连接", "Connectors"],
    description: ["连接外部资料", "Connect workspace"],
    version: "1.0.0",
    license: "MIT",
    sourcesSummary: "GitHub · Notion",
    availability: { installed: true, enabledInProject: true, accountStatus: "missing", health: "healthy" },
    prompts: [],
    commands: [],
    providers: [
      { provider: "github-remote", domains: ["api.githubcopilot.com"], method: "oauth", delivery: "bearer", envKeys: [], required: false },
      { provider: "notion-remote", domains: ["mcp.notion.com"], method: "oauth", delivery: "bearer", envKeys: [], required: false, tokenFallback: "integration_token" },
    ],
    accounts: [],
    grants: [],
    skills: [],
    mcpServers: [],
    permissions: [],
    views: [],
  });
  expect(wsDetailed.requiresAccount).toBe(true);
  wsState = { ...wsState, packs: [wsDetailed] };
  wsSig.set(wsState);
  expect(wsHub.missingRequiredAccount(wsSig().packs[0]!)).toBe(true);
  // After linking 1 optional provider -> no longer missingRequiredAccount!
  wsSig.set({ ...wsState, grants: { "workspace/notion-remote": { accountId: "acc-notion-1", paused: false } } });
  expect(wsHub.missingRequiredAccount(wsSig().packs[0]!)).toBe(false);

  // A6: plugins.changed event bumps pluginsRev and triggers slash command reload cleanly.
  const pluginsRev = signal(0);
  const loadedCmds: string[][] = [];
  const listeners = new Set<(e: DroneEvent) => void>();
  const unsub = (() => {
    const fn = (ev: DroneEvent) => { if (isPluginsChangedEvent(ev)) pluginsRev.update((n) => n + 1); };
    listeners.add(fn);
    return () => listeners.delete(fn);
  })();
  effect(() => {
    const rev = pluginsRev();
    loadedCmds.push(rev === 0 ? ["/help"] : ["/help", "/papers"]);
  });
  expect(loadedCmds).toEqual([["/help"]]);
  for (const fn of listeners) {
    fn({ type: "plugins.changed", scope: "project", revision: 2, pluginKey: "builtin:literature", status: "installed" });
  }
  expect(loadedCmds).toEqual([["/help"], ["/help", "/papers"]]);
  unsub();
});

test("#694 P0-C: in-flight pack-A scope upgrade never overwrites pack-B grants after switching packs", async () => {
  let resolveSwitch!: () => void;
  const switchInputs: Array<{ consumerId: string; provider: string; scope?: string; projectCwd?: string }> = [];
  let litScope: "project" | "global" = "project";
  const { client } = makeStubClient({
    catalog: async () => ({
      catalogRevision: "rev-1",
      packs: [
        {
          packId: "literature", pluginKey: "builtin:literature", sourceKey: "builtin",
          name: ["文献", "Literature"], category: ["文献", "Literature"], description: ["文献", "Lit"],
          version: "1.0.0", license: "Apache-2.0", iconIndex: 0, sourcesSummary: "OpenAlex",
          prompts: [], commands: [], skillCount: 1, mcpCount: 0, viewCount: 0, requiresAccount: false, installed: true, installId: "inst-lit",
        },
        {
          packId: "genomics", pluginKey: "builtin:genomics", sourceKey: "builtin",
          name: ["基因", "Genomics"], category: ["基因", "Genomics"], description: ["基因", "Gen"],
          version: "1.0.0", license: "Apache-2.0", iconIndex: 1, sourcesSummary: "OpenAlex",
          prompts: [], commands: [], skillCount: 1, mcpCount: 0, viewCount: 0, requiresAccount: false, installed: true, installId: "inst-gen",
        },
      ],
    }),
    list: async () => ({
      revision: 1,
      items: [
        {
          installId: "inst-lit", pluginKey: "builtin:literature", sourceKey: "builtin", sourceKind: "builtin_pack",
          name: ["文献", "Literature"], category: ["文献", "Literature"], description: ["文献", "Lit"],
          version: "1.0.0", license: "Apache-2.0", revision: "r1", scope: "global", enabled: true,
          installedAt: "", updatedAt: "", availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
          skillCount: 1, mcpCount: 0, viewCount: 0,
        },
        {
          installId: "inst-gen", pluginKey: "builtin:genomics", sourceKey: "builtin", sourceKind: "builtin_pack",
          name: ["基因", "Genomics"], category: ["基因", "Genomics"], description: ["基因", "Gen"],
          version: "1.0.0", license: "Apache-2.0", revision: "r1", scope: "global", enabled: true,
          installedAt: "", updatedAt: "", availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
          skillCount: 1, mcpCount: 0, viewCount: 0,
        },
      ],
      looseComponentCount: 0,
      summary: { total: 2, ready: 2, needsAttention: 0, disabled: 0 },
    }),
    accountsList: async () => ({
      revision: 1,
      accounts: [{ accountId: "acc-oa-1", provider: "OpenAlex", label: "Lab", maskedHint: "•••• 9104", method: "api_key", createdAt: "" }],
      grants: [
        {
          grantId: "g-lit", accountId: "acc-oa-1", provider: "OpenAlex", consumerKind: "plugin",
          consumerId: "builtin:literature", scope: litScope, projectCwd: litScope === "project" ? "/proj/other" : null,
          domains: ["api.openalex.org"], domainsHash: "h1", delivery: "env", envKeys: ["OPENALEX_API_KEY"],
          revision: "r1", status: "active", grantedAt: "",
        },
        {
          grantId: "g-gen", accountId: "acc-oa-1", provider: "OpenAlex", consumerKind: "plugin",
          consumerId: "builtin:genomics", scope: "project", projectCwd: "/proj/gen-only",
          domains: ["api.openalex.org"], domainsHash: "h2", delivery: "env", envKeys: ["OPENALEX_API_KEY"],
          revision: "r1", status: "active", grantedAt: "",
        },
      ],
    }),
  });
  (client.plugins!.accounts as unknown as {
    switch: (i: { consumerId: string; provider: string; scope?: string; projectCwd?: string }) => Promise<unknown>;
  }).switch = (i) => {
    switchInputs.push({ consumerId: i.consumerId, provider: i.provider, scope: i.scope, projectCwd: i.projectCwd });
    return new Promise((resolve) => {
      resolveSwitch = () => { litScope = "global"; resolve({ ok: true }); };
    });
  };
  (client.plugins! as unknown as { getDetail: (i: { pluginKey: string }) => Promise<PluginDetailDto> }).getDetail = async (i) => ({
    pluginKey: i.pluginKey, sourceKey: "builtin", installId: i.pluginKey === "builtin:literature" ? "inst-lit" : "inst-gen",
    name: ["Pack", "Pack"], category: ["Cat", "Cat"], description: ["Desc", "Desc"],
    version: "1.0.0", license: "Apache-2.0", sourcesSummary: "OpenAlex",
    availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
    prompts: [], commands: [], providers: [], accounts: [],
    grants: i.pluginKey === "builtin:literature"
      ? [{ grantId: "g-lit", accountId: "acc-oa-1", provider: "OpenAlex", consumerKind: "plugin", consumerId: "builtin:literature", scope: litScope, projectCwd: litScope === "project" ? "/proj/other" : null, domains: ["api.openalex.org"], domainsHash: "h1", delivery: "env", envKeys: ["OPENALEX_API_KEY"], revision: "r1", status: "active", grantedAt: "" }]
      : [{ grantId: "g-gen", accountId: "acc-oa-1", provider: "OpenAlex", consumerKind: "plugin", consumerId: "builtin:genomics", scope: "project", projectCwd: "/proj/gen-only", domains: ["api.openalex.org"], domainsHash: "h2", delivery: "env", envKeys: ["OPENALEX_API_KEY"], revision: "r1", status: "active", grantedAt: "" }],
    skills: [], mcpServers: [], permissions: [], views: [],
  });

  const source = createRpcPluginHubDataSource(client, "/proj/current");
  await new Promise((r) => setTimeout(r, 15));
  await source.loadDetail?.("literature");

  // Trigger Pack A (literature) upgrade, then immediately switch detail to Pack B (genomics) before RPC completes
  source.dispatch("literature", { type: "switch", provider: "OpenAlex", accountId: "acc-oa-1", scope: "global", upgradeFeedback: true });
  await source.loadDetail?.("genomics");
  resolveSwitch();
  await new Promise((r) => setTimeout(r, 25));

  expect(switchInputs).toEqual([{ consumerId: "builtin:literature", provider: "OpenAlex", scope: "global", projectCwd: undefined }]);
  expect(source.snapshot().grants["literature/OpenAlex"]?.scope).toBe("global");
  expect(source.snapshot().grants["genomics/OpenAlex"]?.scope).toBe("project");
  expect(source.snapshot().grants["genomics/OpenAlex"]?.projectCwd).toBe("/proj/gen-only");
  source.dispose?.();
});
