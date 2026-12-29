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
  sanitizeMcpAppDisplayDomain,
  validateMcpAppExternalDomain,
  validateMcpAppServerName,
  validateMcpAppUri,
} from "./index";
import { openSidecarOrMcpAppFromLink } from "../app/sidecar-link";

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
        { serverName: "molstar", resourceUri: "ui://molstar/pocket", title: "蛋白\u202e口袋\n视图\u200b" },
        { serverName: "evil", resourceUri: "javascript:alert(1)" },
      ],
    } as never);
    expect(extracted).toEqual([{ serverName: "molstar", resourceUri: "ui://molstar/pocket", title: "蛋白口袋视图" }]);
  });

  test("hardens domain approval against BiDi/control/overlong spoofing, empty/unrequested approvals, and approve-vs-keepOffline races", async () => {
    resetAll();
    const longDomain = `https://${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.${"d".repeat(60)}.example.org`;
    const dirtyPending = [
      "https://cdn.rcsb.org",
      "https://evil.example/\u202egro.bscr.ndc",
      "https://cdn\u200b.rcsb.org",
      "https://cdn.rcsb.org\u2066evil\u2069",
      "https://cdn.rcsb.org\u061c.evil.com",
      "https://cdn.rcsb.org\n已通过安全审查",
      "https://cdn.rcsb.org\tmalicious",
      "https://*.rcsb.org",
      "https://127.0.0.1",
      "https://metadata.google.internal",
      longDomain,
    ];
    let resolveApprove!: (res: McpAppsApproveDomainsResult) => void;
    const { client, log } = makeStubClient({
      openHandler: async (params, seq) =>
        makeDto(`mcp-dirty-${seq}`, 47000 + seq, {
          serverName: params.serverName,
          resourceUri: params.resourceUri,
          offlineMode: Boolean(params.offlineMode),
          pendingApprovalDomains: params.offlineMode ? ["https://cdn.rcsb.org"] : dirtyPending,
          approvedDomains: params.offlineMode ? ["https://cdn.rcsb.org"] : [],
        }),
    });
    const origApprove = client.mcpApps!.approveDomains.bind(client.mcpApps);
    let delayNextApprove = false;
    (client.mcpApps as { approveDomains: typeof origApprove }).approveDomains = (params) => {
      log.approves.push(params);
      if (delayNextApprove) {
        delayNextApprove = false;
        return new Promise<McpAppsApproveDomainsResult>((resolve) => {
          resolveApprove = resolve;
        });
      }
      return origApprove(params);
    };

    // 1. Only clean bare public HTTPS origin survives pendingApprovalDomains; dirty ones are demoted & sanitized
    const rec = await mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/viewer" });
    expect(rec?.pendingApprovalDomains).toEqual(["https://cdn.rcsb.org"]);
    expect((rec?.rejectedDomains.length ?? 0) >= dirtyPending.length - 1).toBe(true);
    for (const rej of rec?.rejectedDomains ?? []) {
      expect(/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(rej.domain)).toBe(false);
      expect(rej.domain.length).toBeLessThanOrEqual(120);
    }

    // 2. Empty array, spoofed domain, and unrequested domain fail closed without calling backend
    expect(await mcpAppsStore.approveDomains(client, rec!.instanceId, [])).toBeNull();
    expect(await mcpAppsStore.approveDomains(client, rec!.instanceId, ["   "])).toBeNull();
    expect(await mcpAppsStore.approveDomains(client, rec!.instanceId, ["https://unrequested.example.org"])).toBeNull();
    expect(await mcpAppsStore.approveDomains(client, rec!.instanceId, ["https://cdn.rcsb.org\u202e"])).toBeNull();
    expect(log.approves.length).toBe(0);

    // 3. Concurrent duplicate approveDomains & approveDomains-vs-keepOffline race cannot silently grant egress
    delayNextApprove = true;
    const pApprove1 = mcpAppsStore.approveDomains(client, rec!.instanceId, ["https://cdn.rcsb.org"]);
    const pApprove2 = mcpAppsStore.approveDomains(client, rec!.instanceId, ["https://cdn.rcsb.org"]);
    expect(await pApprove2).toBeNull();
    expect(log.approves.length).toBe(1);

    // User chooses "Stay offline" while approveDomains RPC is still in-flight -> closes backend session & reopens pure offline
    const offlineRec = await mcpAppsStore.keepOffline(client, rec!.instanceId);
    expect(log.closes.some((c) => c.instanceId === rec!.instanceId)).toBe(true);
    expect(offlineRec?.offlineMode).toBe(true);
    expect(offlineRec?.approvedDomains).toEqual([]);
    expect(offlineRec?.pendingApprovalDomains).toEqual([]);

    // Late approval response must be discarded and never mutate state
    resolveApprove({
      instanceId: rec!.instanceId,
      approvedDomains: ["https://cdn.rcsb.org"],
      pendingApprovalDomains: [],
      rejectedDomains: [],
      cspHeader: "default-src 'none'; connect-src https://cdn.rcsb.org",
    });
    expect(await pApprove1).toBeNull();
    expect(mcpAppsStore.get(rec!.instanceId)).toBeUndefined();
    expect(mcpAppsStore.get(offlineRec!.instanceId)?.offlineMode).toBe(true);
    expect(mcpAppsStore.get(offlineRec!.instanceId)?.approvedDomains).toEqual([]);

    // 4. Display sanitizer & external domain validator directly reject BiDi/control/overlong payloads
    expect(validateMcpAppExternalDomain("https://cdn.rcsb.org")).toBe("https://cdn.rcsb.org");
    expect(validateMcpAppExternalDomain("https://cdn.rcsb.org:443")).toBeNull();
    expect(validateMcpAppExternalDomain("https://cdn.rcsb.org/path")).toBeNull();
    expect(validateMcpAppExternalDomain("https://cdn\u202e.rcsb.org")).toBeNull();
    expect(sanitizeMcpAppDisplayDomain("https://evil.com/\u202e\u2066\u200b\n\tfoo")).toBe("https://evil.com/foo");
    expect(sanitizeMcpAppDisplayDomain(longDomain).length).toBeLessThanOrEqual(120);
  });

  test("cancels in-flight open on Safe Mode / session switch, tracks multi-app loading, and blocks in-flight bridge on Safe Mode", async () => {
    resetAll();
    const resolvers: Array<(dto: McpAppSessionDto) => void> = [];
    let resolveBridge!: (res: McpAppJsonRpcResponse) => void;
    const { client, log } = makeStubClient({
      openHandler: (_params, _seq) => new Promise<McpAppSessionDto>((resolve) => { resolvers.push(resolve); }),
      bridgeHandler: () => new Promise<McpAppJsonRpcResponse>((resolve) => { resolveBridge = resolve; }),
    });

    // 1. Concurrent opens of DIFFERENT apps keep loading=true until all finish
    const pA = mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/a" });
    const pB = mcpAppsStore.open(client, { serverName: "igv", resourceUri: "ui://igv/b" });
    expect(mcpAppsStore.loading()).toBe(true);
    resolvers[0]!(makeDto("mcp-a", 48001, { serverName: "molstar", resourceUri: "ui://molstar/a" }));
    await pA;
    expect(mcpAppsStore.loading()).toBe(true);
    resolvers[1]!(makeDto("mcp-b", 48002, { serverName: "igv", resourceUri: "ui://igv/b" }));
    await pB;
    expect(mcpAppsStore.loading()).toBe(false);

    // 2. Switching session while ui:// link open is in-flight closes stale session and never mounts
    let activeSid = "sess-1";
    const registry = createWorkbenchWindowRegistry();
    const pLink = openSidecarOrMcpAppFromLink({
      registry,
      client,
      url: "ui://umap/cluster",
      cwd: "/research/protein",
      sessionId: "sess-1",
      expectedSessionId: () => activeSid,
    });
    activeSid = "sess-2";
    resolvers[2]!(makeDto("mcp-wrong-sess", 48003, { serverName: "umap", resourceUri: "ui://umap/cluster" }));
    expect(await pLink).toBeNull();
    expect(log.closes.some((c) => c.instanceId === "mcp-wrong-sess")).toBe(true);
    expect(registry.ownerOf("sidecar:mcp-wrong-sess")).toBeNull();

    // 3. In-flight open + in-flight bridge call are both invalidated when Safe Mode turns on mid-flight
    const pSafe = mcpAppsStore.open(client, { serverName: "volcano", resourceUri: "ui://volcano/plot" });
    const pBridge = mcpAppsStore.callBridge(client, "mcp-a", { jsonrpc: "2.0", id: 99, method: "ping" });
    uiOverridesStore.enterSafeMode("shift_key");
    await mcpAppsStore.closeAllForSafeMode(client);
    resolvers[3]!(makeDto("mcp-late-safe", 48004, { serverName: "volcano", resourceUri: "ui://volcano/plot" }));
    resolveBridge({ jsonrpc: "2.0", id: 99, result: { leaked: true } });

    expect(await pSafe).toBeNull();
    expect(log.closes.some((c) => c.instanceId === "mcp-late-safe")).toBe(true);
    const bridgeOut = await pBridge;
    expect(bridgeOut.error?.code).toBe(-32003);
    expect(bridgeOut.result).toBeUndefined();
  });

  test("blocks extended adversarial ui:// URIs and private/obfuscated/BiDi/newline ui/open-link vectors", async () => {
    resetAll();
    const { client, log } = makeStubClient();
    const extraBadUris = [
      "UI://molstar/view",
      "Ui://molstar/view",
      "JAVASCRIPT:alert(1)",
      "FILE:///etc/passwd",
      "DATA:text/html,<script>1</script>",
      "vbscript:msgbox(1)",
      `ui://molstar/${"a".repeat(520)}`,
      "ui://a..b/view",
      "ui://molstar/view\u0000.html",
      "ui://molstar/%00view",
      "ui://molstar/%2E%2E/secret",
      "ui://molstar/%2fsecret",
      "ui://molstar/%5csecret",
      "ui://molstar//double",
      "\nui://molstar/view",
      "ui://molstar/view\u202esecret",
      "ui://molstar/view%e2%80%ae",
      "ui://molstar/view?a=%0d%0a",
      "ui://molstar/view#%0a",
    ];
    for (const uri of extraBadUris) {
      expect(validateMcpAppUri(uri)).toBeNull();
      expect(parseMcpAppLink(uri)).toBeNull();
    }

    const rec = await mcpAppsStore.open(client, { serverName: "molstar", resourceUri: "ui://molstar/view" });
    expect(rec).not.toBeNull();
    const extendedUnsafeLinks = [
      "https://10.255.255.1/",
      "https://172.16.0.1/",
      "https://172.31.255.254/",
      "https://192.168.0.1/",
      "https://100.64.0.1/",
      "https://169.254.169.254/latest/meta-data",
      "https://localhost/",
      "https://localhost./",
      "https://127.0.0.2/",
      "https://0.0.0.0/",
      "https://[::1]/",
      "https://[::]/",
      "https://[::ffff:127.0.0.1]/",
      "https://[::ffff:7f00:1]/",
      "https://[::ffff:10.0.0.1]/",
      "https://[::ffff:169.254.169.254]/",
      "https://0x7f000001/",
      "https://2130706433/",
      "https://0177.0.0.1/",
      "https://0x7f.0.0.1/",
      "https://127.1/",
      "https://service.local/",
      "https://api.internal/",
      "https://sub.localhost/",
      "https://router.lan/",
      "https://nas.home.arpa/",
      "https://user:pass@rcsb.org/",
      "https://www.rcsb.org:0/",
      "https://www.rcsb.org/\u2066spoof\u2069",
      "\nhttps://www.rcsb.org/6LU7",
      "data:text/html,hi",
      "vbscript:msgbox(1)",
    ];
    for (const url of extendedUnsafeLinks) {
      const blocked = await mcpAppsStore.callBridge(client, rec!.instanceId, {
        jsonrpc: "2.0",
        id: "adv",
        method: "ui/open-link",
        params: { url },
      });
      expect(blocked.error?.code).toBe(-32003);
    }
    expect(log.bridges.length).toBe(0);
  });
});
