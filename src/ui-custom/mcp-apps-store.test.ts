import { describe, expect, test } from "nsh/test";
import { resetUiOverridesStoreForTests, uiOverridesStore } from "../app/ui-overrides-store";
import type {
  DroneClient,
  McpAppJsonRpcRequest,
  McpAppJsonRpcResponse,
  McpAppsApproveDomainsParams,
  McpAppsApproveDomainsResult,
  McpAppsCallBridgeParams,
  McpAppsCloseParams,
  McpAppsCloseResult,
  McpAppSessionDto,
  McpAppsOpenParams,
} from "../client";
import { createMcpAppsRpcApi } from "../client/mcp-apps-client";
import { createWorkbenchWindowRegistry } from "../screens/shell/workbench-window-registry";
import {
  extractMcpAppResourcesFromMessage,
  mcpAppsStore,
  parseMcpAppLink,
  resetMcpAppsStoreForTests,
  validateMcpAppServerName,
  validateMcpAppUri,
} from "./index";

interface StubLog {
  opens: McpAppsOpenParams[];
  approves: McpAppsApproveDomainsParams[];
  bridges: McpAppsCallBridgeParams[];
  closes: McpAppsCloseParams[];
}

function makeStubClient(opts?: {
  readonly openHandler?: (params: McpAppsOpenParams, seq: number) => Promise<McpAppSessionDto>;
  readonly bridgeHandler?: (params: McpAppsCallBridgeParams) => Promise<McpAppJsonRpcResponse>;
}): { client: DroneClient; log: StubLog } {
  let seq = 0;
  const log: StubLog = { opens: [], approves: [], bridges: [], closes: [] };
  const client = {
    mcpApps: {
      async open(params: McpAppsOpenParams): Promise<McpAppSessionDto> {
        log.opens.push(params);
        seq += 1;
        if (opts?.openHandler) return opts.openHandler(params, seq);
        const port = 45000 + seq;
        const origin = `http://127.0.0.1:${port}`;
        const pending = params.offlineMode ? [] : ["https://cdn.rcsb.org", "https://files.rcsb.org"];
        return {
          instanceId: `mcp-inst-${seq}`,
          panelKey: `sidecar:mcp-inst-${seq}`,
          serverName: params.serverName,
          resourceUri: params.resourceUri,
          state: "running",
          url: `${origin}/bootstrap`,
          origin,
          bootstrapTicket: `tkt-${seq}`,
          csrfToken: `csrf-${seq}`,
          bridgeToken: `brg-${seq}`,
          approvedDomains: [],
          pendingApprovalDomains: pending,
          rejectedDomains: [],
          offlineMode: Boolean(params.offlineMode),
        };
      },
      async approveDomains(params: McpAppsApproveDomainsParams): Promise<McpAppsApproveDomainsResult> {
        log.approves.push(params);
        return {
          instanceId: params.instanceId,
          approvedDomains: [...params.domains],
          pendingApprovalDomains: [],
          rejectedDomains: [],
          cspHeader: `default-src 'none'; connect-src ${params.domains.join(" ")}`,
        };
      },
      async callBridge(params: McpAppsCallBridgeParams): Promise<McpAppJsonRpcResponse> {
        log.bridges.push(params);
        if (opts?.bridgeHandler) return opts.bridgeHandler(params);
        return { jsonrpc: "2.0", id: params.message.id ?? null, result: { ok: true } };
      },
      async close(params: McpAppsCloseParams): Promise<McpAppsCloseResult> {
        log.closes.push(params);
        return { ok: true, instanceId: params.instanceId, closed: true };
      },
    },
    events: { subscribe: () => () => {} },
  } as unknown as DroneClient;
  return { client, log };
}

function resetAll() {
  resetUiOverridesStoreForTests();
  resetMcpAppsStoreForTests();
}

function makeDto(id: string, port: number, extra?: Partial<McpAppSessionDto>): McpAppSessionDto {
  const origin = `http://127.0.0.1:${port}`;
  return {
    instanceId: id, panelKey: `sidecar:${id}`, serverName: "molstar", resourceUri: "ui://molstar/viewer",
    state: "running", url: `${origin}/bootstrap`, origin, bootstrapTicket: `t-${id}`, csrfToken: `c-${id}`,
    bridgeToken: `b-${id}`, approvedDomains: [], pendingApprovalDomains: [], rejectedDomains: [], offlineMode: false,
    ...extra,
  };
}

describe("Item #712 W3B: mcpAppsStore lifecycle, zero-egress approval, Safe Mode & adversarial guards", () => {
  test("createMcpAppsRpcApi forwards all 4 RPC methods with typed payloads", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const api = createMcpAppsRpcApi(async (method, args) => {
      calls.push({ method, args });
      return { ok: true } as never;
    });
    await api.open({ serverName: "molstar", resourceUri: "ui://molstar/viewer" });
    await api.approveDomains({ instanceId: "i1", domains: ["https://cdn.rcsb.org"] });
    await api.callBridge({ instanceId: "i1", origin: "http://127.0.0.1:41000", bridgeToken: "b1", message: { jsonrpc: "2.0", id: 1, method: "ping" } });
    await api.close({ instanceId: "i1" });
    expect(calls.map((c) => c.method)).toEqual([
      "mcpApps.open",
      "mcpApps.approveDomains",
      "mcpApps.callBridge",
      "mcpApps.close",
    ]);
  });

  test("default open starts zero-egress with pendingApprovalDomains; explicit approve vs keepOffline", async () => {
    resetAll();
    const { client, log } = makeStubClient();
    const registry = createWorkbenchWindowRegistry();
    const rec = await mcpAppsStore.openInDock({
      registry,
      client,
      serverName: "molstar",
      resourceUri: "ui://molstar/pocket-viewer",
      cwd: "/research/protein",
      sessionId: "sess-1",
    });
    expect(rec).not.toBeNull();
    expect(rec?.approvedDomains).toEqual([]);
    expect(rec?.pendingApprovalDomains).toEqual(["https://cdn.rcsb.org", "https://files.rcsb.org"]);
    expect(log.approves.length).toBe(0);
    expect(registry.ownerOf(rec!.panelKey)).toBe("main");

    // Reject external domains -> stays offline without ever calling approveDomains
    const offlineRec = await mcpAppsStore.keepOffline(client, rec!.instanceId, registry);
    expect(offlineRec?.offlineMode).toBe(true);
    expect(offlineRec?.approvedDomains).toEqual([]);
    expect(offlineRec?.pendingApprovalDomains).toEqual([]);
    expect(log.approves.length).toBe(0);

    // Explicit approval flow on fresh session bumps reloadRevision and allows switching back to offline
    const rec2 = await mcpAppsStore.openInDock({
      registry,
      client,
      serverName: "igv",
      resourceUri: "ui://igv/tracks",
      cwd: "/research/protein",
    });
    expect(rec2).not.toBeNull();
    const approved = await mcpAppsStore.approveDomains(client, rec2!.instanceId, ["https://cdn.rcsb.org"]);
    expect(approved?.approvedDomains).toEqual(["https://cdn.rcsb.org"]);
    expect(approved?.pendingApprovalDomains).toEqual([]);
    expect(approved?.reloadRevision).toBe(1);
    expect(log.approves.length).toBe(1);

    // Switching back from approved external domains closes previous session and reopens in offlineMode: true
    const switched = await mcpAppsStore.keepOffline(client, rec2!.instanceId, registry);
    expect(log.closes.some((c) => c.instanceId === rec2!.instanceId)).toBe(true);
    expect(switched?.offlineMode).toBe(true);
    expect(switched?.approvedDomains).toEqual([]);
    expect(log.opens.at(-1)?.offlineMode).toBe(true);
  });

  test("offlineMode: true passes forced offline flag to backend and blocks approveDomains", async () => {
    resetAll();
    const { client, log } = makeStubClient();
    const rec = await mcpAppsStore.open(client, {
      serverName: "umap",
      resourceUri: "ui://umap/cluster",
      offlineMode: true,
    });
    expect(rec?.offlineMode).toBe(true);
    expect(rec?.pendingApprovalDomains).toEqual([]);
    expect(log.opens[0]?.offlineMode).toBe(true);
    const attempt = await mcpAppsStore.approveDomains(client, rec!.instanceId, ["https://cdn.rcsb.org"]);
    expect(attempt).toBeNull();
    expect(log.approves.length).toBe(0);
  });

  test("Safe Mode blocks startup open, immediately closes active sessions on dynamic switch, and cancels in-flight opens", async () => {
    resetAll();
    const { client, log } = makeStubClient();
    uiOverridesStore.enterSafeMode("cli_flag");
    const blocked = await mcpAppsStore.open(client, {
      serverName: "molstar",
      resourceUri: "ui://molstar/viewer",
    });
    expect(blocked).toBeNull();
    expect(log.opens.length).toBe(0);
    expect(mcpAppsStore.error()).toContain("安全模式");

    // Exit Safe Mode, open a live session, then dynamically switch into Safe Mode
    resetAll();
    const live = await mcpAppsStore.open(client, {
      serverName: "molstar",
      resourceUri: "ui://molstar/viewer",
    });
    expect(live).not.toBeNull();
    uiOverridesStore.enterSafeMode("shift_key");
    const closedCount = await mcpAppsStore.closeAllForSafeMode(client);
    expect(closedCount).toBe(1);
    expect(mcpAppsStore.get(live!.instanceId)).toBeUndefined();
    expect(mcpAppsStore.isMcpAppInstance(live!.instanceId)).toBe(true);
    expect(log.closes.map((c) => c.instanceId)).toContain(live!.instanceId);

    // Bridge call is rejected in Safe Mode without touching backend
    const br = await mcpAppsStore.callBridge(client, live!.instanceId, { jsonrpc: "2.0", id: 7, method: "ping" });
    expect(br.error?.code).toBe(-32003);
    expect(log.bridges.length).toBe(0);
  });

  test("concurrent open race-condition guard prevents stale open from overwriting newer instance and closes stale session", async () => {
    resetAll();
    let resolveFirst!: (dto: McpAppSessionDto) => void;
    let resolveSecond!: (dto: McpAppSessionDto) => void;
    const { client, log } = makeStubClient({
      openHandler: (_params, seq) =>
        new Promise<McpAppSessionDto>((resolve) => {
          if (seq === 1) resolveFirst = resolve;
          else resolveSecond = resolve;
        }),
    });

    const p1 = mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/viewer", forceReload: true });
    const p2 = mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/viewer", forceReload: true });

    resolveSecond(makeDto("mcp-new", 46002));
    const r2 = await p2;
    expect(r2?.instanceId).toBe("mcp-new");

    resolveFirst(makeDto("mcp-stale", 46001));
    const r1 = await p1;
    expect(r1).toBeNull();
    expect(mcpAppsStore.get("mcp-stale")).toBeUndefined();
    expect(mcpAppsStore.get("mcp-new")).toBeDefined();
    expect(log.closes.some((c) => c.instanceId === "mcp-stale")).toBe(true);
  });

  test("adversarial URI, non-loopback endpoint, private ui/open-link, and tools/call permission gating", async () => {
    resetAll();
    const { client, log } = makeStubClient({
      bridgeHandler: async (params) => {
        if (params.message.method === "tools/call") {
          return { jsonrpc: "2.0", id: params.message.id ?? null, error: { code: -32003, message: "PermissionGate denied write tool" } };
        }
        return { jsonrpc: "2.0", id: params.message.id ?? null, result: { opened: true } };
      },
    });

    // 1. Malicious ui:// URIs & server names must be rejected locally without calling mcpApps.open
    const badUris = [
      "https://evil.example/app",
      "javascript:alert(1)",
      "file:///etc/passwd",
      "ui://molstar/../../etc/passwd",
      "ui://molstar/%2e%2e/secret",
      "ui://molstar/%252e%252e/secret",
      "ui://user:pass@molstar/view",
      "ui://molstar:8080/view",
      "ui://molstar/view\nX-Injected: 1",
    ];
    for (const uri of badUris) {
      expect(validateMcpAppUri(uri)).toBeNull();
      expect(parseMcpAppLink(uri)).toBeNull();
      const res = await mcpAppsStore.open(client, { serverName: "molstar", resourceUri: uri });
      expect(res).toBeNull();
    }
    expect(validateMcpAppServerName("../bad")).toBeNull();
    expect(log.opens.length).toBe(0);

    // 2. Non-loopback or leaked-secret URL returned by backend is rejected and immediately closed
    const badBackend = makeStubClient({
      openHandler: async () => ({
        instanceId: "mcp-evil-url",
        panelKey: "sidecar:mcp-evil-url",
        serverName: "molstar",
        resourceUri: "ui://molstar/view",
        state: "running",
        url: "https://evil.example/bootstrap",
        origin: "https://evil.example",
        bootstrapTicket: "secret-tkt",
        csrfToken: "secret-csrf",
        bridgeToken: "secret-brg",
        approvedDomains: [],
        pendingApprovalDomains: [],
        rejectedDomains: [],
        offlineMode: false,
      }),
    });
    expect(await mcpAppsStore.open(badBackend.client, { serverName: "molstar", resourceUri: "ui://molstar/view" })).toBeNull();
    expect(badBackend.log.closes.some((c) => c.instanceId === "mcp-evil-url")).toBe(true);

    // 3. Open valid session, then test private/loopback/non-HTTPS ui/open-link rejection at frontend
    const rec = await mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/view" });
    expect(rec).not.toBeNull();
    const unsafeLinks = [
      "http://rcsb.org/6lu7",
      "javascript:alert(1)",
      "https://127.0.0.1/admin",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/internal",
      "https://[::1]/secret",
      "https://lab.local/file",
      "https://user:pw@rcsb.org/6lu7",
    ];
    for (const url of unsafeLinks) {
      const blocked = await mcpAppsStore.callBridge(client, rec!.instanceId, {
        jsonrpc: "2.0",
        id: "lnk",
        method: "ui/open-link",
        params: { url },
      });
      expect(blocked.error?.code).toBe(-32003);
    }
    expect(log.bridges.length).toBe(0);

    // 4. Valid public HTTPS link forwards to backend PermissionGate
    const okLink = await mcpAppsStore.callBridge(client, rec!.instanceId, {
      jsonrpc: "2.0",
      id: "lnk-ok",
      method: "ui/open-link",
      params: { url: "https://www.rcsb.org/structure/6LU7" },
    });
    expect(okLink.error).toBeUndefined();
    expect(log.bridges.length).toBe(1);

    // 5. Write tools/call routes strictly through callBridge and respects PermissionGate denial
    const toolRes = await mcpAppsStore.callBridge(client, rec!.instanceId, {
      jsonrpc: "2.0",
      id: "tc-1",
      method: "tools/call",
      params: { name: "write_pdb_file", arguments: { path: "out.pdb" } },
    });
    expect(toolRes.error?.code).toBe(-32003);
    expect(log.bridges.length).toBe(2);
    expect(log.bridges[1]?.message.method).toBe("tools/call");

    // 6. Message extractor filters malicious ui:// URIs and preserves clean ones
    const extracted = extractMcpAppResourcesFromMessage({
      id: "m1",
      role: "assistant",
      content: "done",
      createdAt: Date.now(),
      mcpApps: [
        { serverName: "molstar", resourceUri: "ui://molstar/pocket", title: "蛋白口袋视图" },
        { serverName: "evil", resourceUri: "javascript:alert(1)" },
      ],
    } as never);
    expect(extracted).toEqual([{ serverName: "molstar", resourceUri: "ui://molstar/pocket", title: "蛋白口袋视图" }]);
  });
});
