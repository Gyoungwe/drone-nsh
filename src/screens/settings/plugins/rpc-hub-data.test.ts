import { expect, test } from "nsh/test";
import type { DroneClient, DroneEvent } from "../../../client";
import type {
  AccountsListResult,
  PluginDetailDto,
  PluginsCatalogResult,
  PluginsListResult,
} from "../../../client/protocol.generated";
import { createRpcPluginHubDataSource } from "./rpc-hub-data";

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
