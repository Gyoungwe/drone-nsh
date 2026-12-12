import { expect, test } from "nsh/test";
import { createDroneApp } from "../app";
import {
  createDroneClient,
  createMobileGatewayWsDriver,
  createMockFixtureDriver,
  applyHistoryTokenDelta,
  generateStressTurns,
  MobileGatewayAuthError,
  rewriteHtmlPreviewUrl,
  toMobileWsUrl,
  type DroneEvent,
} from "./index";

class FakeWebSocket {
  static readonly OPEN = 1;
  readyState = 0;
  readonly sent: string[] = [];
  private readonly handlers = new Map<string, Set<(ev: unknown) => void>>();

  constructor(readonly url: string) {}

  addEventListener(type: string, fn: (ev: unknown) => void): void {
    const set = this.handlers.get(type) ?? new Set();
    set.add(fn);
    this.handlers.set(type, set);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ""): void {
    this.readyState = 3;
    this.emit("close", { code, reason, wasClean: code === 1000 });
  }

  triggerOpen(): void {
    this.readyState = 1;
    this.emit("open", {});
  }

  triggerMessage(payload: unknown): void {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  triggerClose(code: number, reason = ""): void {
    this.readyState = 3;
    this.emit("close", { code, reason, wasClean: false });
  }

  private emit(type: string, event: unknown): void {
    for (const fn of this.handlers.get(type) ?? []) fn(event);
  }
}

test("MockFixtureDriver covers sessions, streaming, approval, knowledge diff, literature, ops, and 200-turn stress", async () => {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const events: DroneEvent[] = [];
  const unsub = client.events.subscribe((e) => events.push(e));

  await client.connect();
  const list = await client.sessions.list();
  expect(list.length).toBeGreaterThanOrEqual(2);

  // Send message & receive streaming deltas
  const sent = await client.sessions.send("sess-lung-gut-01", "验证 scVI 隐空间");
  expect(sent.messageId.length).toBeGreaterThan(0);
  await new Promise((r) => setTimeout(r, 40));
  expect(events.some((e) => e.type === "stream_delta" && e.done === true)).toBe(true);

  // Approve pending Slurm permission & respond ask
  await client.ops.approveAction("perm-slurm-01", "once");
  await client.sessions.respondAsk("ask-scvi-01", { q1: "DESeq2 (~ batch + condition)" });
  const detail = await client.sessions.get("sess-lung-gut-01");
  expect(detail.pendingPermission).toBeUndefined();
  expect(detail.pendingAsk).toBeUndefined();

  // Knowledge read + applyPatch diff
  const note = await client.knowledge.read("protocols/scvi-integration.md");
  expect(note.content).toContain("n_latent = 30");
  const diff = await client.knowledge.applyPatch(
    "protocols/scvi-integration.md",
    `${note.content}\n- 已通过 12 万细胞核验`,
  );
  expect(diff.unifiedDiff).toContain("+");

  // Literature search & preview URL
  const litResults = await client.literature.search("scANVI");
  expect(litResults.length).toBe(1);
  const preview = await client.literature.previewUrl("lit-002");
  expect(preview.startsWith("data:text/html;charset=utf-8,")).toBe(true);

  // Ops hosts, jobs, schedules, and 200-turn stress benchmark generator
  expect((await client.ops.listBots()).length).toBe(5);
  expect((await client.ops.listHosts()).length).toBeGreaterThanOrEqual(2);
  expect((await client.ops.listJobs()).length).toBeGreaterThanOrEqual(2);
  expect((await client.ops.listSchedules()).length).toBeGreaterThanOrEqual(2);

  const stressMeta = client.seedStressSession(200);
  expect(stressMeta.messageCount).toBe(400);
  expect(generateStressTurns(5).length).toBe(10);

  unsub();
  client.disconnect();
});

test("MobileGatewayWsDriver implements hello handshake, RPC invoke, URL rewrite, broadcast mapping, and reconnect", async () => {
  expect(toMobileWsUrl("https://lab.local:8443/app?token=leak")).toBe("wss://lab.local:8443/mobile/ws");
  expect(rewriteHtmlPreviewUrl("drone-html://tok123/fig1.html", "http://127.0.0.1:4319/")).toBe(
    "http://127.0.0.1:4319/mobile/html-preview/tok123/fig1.html",
  );

  const sockets: FakeWebSocket[] = [];
  const events: DroneEvent[] = [];
  const driver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: "dev-secret-token",
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      sockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });
  driver.events.subscribe((e) => events.push(e));

  const connectPromise = driver.connect();
  expect(sockets.length).toBe(1);
  sockets[0]!.triggerOpen();

  // Verify first-frame hello auth
  const helloFrame = JSON.parse(sockets[0]!.sent[0]!) as Record<string, unknown>;
  expect(helloFrame.type).toBe("hello");
  expect(helloFrame.token).toBe("dev-secret-token");
  expect(helloFrame.lastSeq).toBe(0);

  sockets[0]!.triggerMessage({
    type: "welcome",
    deviceId: "dev-1",
    accessMode: "collaborate",
    currentSeq: 10,
  });
  await connectPromise;

  // Verify invoke/result correlation & drone-html:// rewrite
  const previewPromise = driver.literature.previewUrl("lit-002");
  const invokeFrame = JSON.parse(sockets[0]!.sent[1]!) as { id: number; channel: string; args: unknown[] };
  expect(invokeFrame.channel).toBe("app:htmlPreviewUrl");
  sockets[0]!.triggerMessage({
    type: "result",
    id: invokeFrame.id,
    ok: true,
    data: "drone-html://abc/summary.html",
  });
  expect(await previewPromise).toBe("http://127.0.0.1:4319/mobile/html-preview/abc/summary.html");

  // Verify broadcast event mapping & seq tracking
  sockets[0]!.triggerMessage({
    type: "event",
    seq: 11,
    channel: "sessions:event",
    payload: { sessionId: "s1", event: { type: "message_update", messageId: "m1", delta: "hello" } },
  });
  expect(events.some((e) => e.type === "stream_delta" && e.delta === "hello")).toBe(true);

  // Simulate transient disconnect -> exponential backoff reconnect carrying lastSeq: 11
  sockets[0]!.triggerClose(1006, "network_drop");
  await new Promise((r) => setTimeout(r, 360));
  expect(sockets.length).toBe(2);
  sockets[1]!.triggerOpen();
  const reconnectHello = JSON.parse(sockets[1]!.sent[0]!) as { lastSeq: number };
  expect(reconnectHello.lastSeq).toBe(11);

  driver.disconnect();
});

test("MobileGatewayWsDriver halts reconnect on 4001 revocation", async () => {
  const sockets: FakeWebSocket[] = [];
  const driver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: "expired-token",
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      sockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });

  const p = driver.connect();
  sockets[0]!.triggerOpen();
  sockets[0]!.triggerClose(4001, "invalid_token");

  let caught: unknown = null;
  try {
    await p;
  } catch (err) {
    caught = err;
  }
  expect(caught instanceof MobileGatewayAuthError).toBe(true);
});

test("MobileGatewayWsDriver enforces hello timeout, token redaction, clean disconnect, 4002/4401 halt, and multi-retry backoff", async () => {
  // 1. URL sanitizer strips userinfo, query, and hash
  expect(toMobileWsUrl("https://user:pass@lab.local:8443/app?token=secret#frag")).toBe(
    "wss://lab.local:8443/mobile/ws",
  );

  // 2. Hello handshake timeout rejects and closes stalled socket
  const timeoutSockets: FakeWebSocket[] = [];
  const timeoutDriver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: "tok-timeout-secret",
    helloTimeoutMs: 40,
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      timeoutSockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });
  const timeoutConnect = timeoutDriver.connect();
  timeoutSockets[0]!.triggerOpen();
  let timeoutErr = "";
  try {
    await timeoutConnect;
  } catch (err) {
    timeoutErr = err instanceof Error ? err.message : String(err);
  }
  expect(timeoutErr).toContain("hello handshake timeout");
  expect(timeoutSockets[0]!.readyState).toBe(3);

  // 3. Token redaction in invoke errors + disconnect cancels scheduled reconnect with zero orphan sockets
  const sockets: FakeWebSocket[] = [];
  const secretToken = "super-secret-device-token-987";
  const driver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: secretToken,
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      sockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });

  const p = driver.connect();
  sockets[0]!.triggerOpen();
  sockets[0]!.triggerMessage({ type: "welcome", accessMode: "collaborate", currentSeq: 3 });
  await p;

  // Gateway error echoing secretToken must be redacted
  const failingInvoke = driver.sessions.list();
  const frame = JSON.parse(sockets[0]!.sent[1]!) as { id: number };
  sockets[0]!.triggerMessage({
    type: "result",
    id: frame.id,
    ok: false,
    error: { message: `Denied for token ${secretToken}` },
  });
  let redactedMsg = "";
  try {
    await failingInvoke;
  } catch (err) {
    redactedMsg = err instanceof Error ? err.message : String(err);
  }
  expect(redactedMsg).not.toContain(secretToken);
  expect(redactedMsg).toContain("[redacted]");

  // Transient drop -> retry #1 fails before welcome -> retry #2 still scheduled (backoff progresses)
  sockets[0]!.triggerClose(1006, "drop_1");
  await new Promise((r) => setTimeout(r, 340));
  expect(sockets.length).toBe(2);
  sockets[1]!.triggerClose(1006, "drop_during_retry_1");
  await new Promise((r) => setTimeout(r, 1060));
  expect(sockets.length).toBe(3);

  // 4401 revocation during reconnect halts any further retries
  sockets[2]!.triggerClose(4401, "revoked");
  await new Promise((r) => setTimeout(r, 400));
  expect(sockets.length).toBe(3);

  // Disconnect during in-flight connect rejects immediately and spawns no orphan reconnects
  const cleanSockets: FakeWebSocket[] = [];
  const cleanDriver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: "tok-clean",
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      cleanSockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });
  const pendingConnect = cleanDriver.connect();
  cleanDriver.disconnect();
  let discErr = "";
  try {
    await pendingConnect;
  } catch (err) {
    discErr = err instanceof Error ? err.message : String(err);
  }
  expect(discErr).toContain("disconnected");
  await new Promise((r) => setTimeout(r, 360));
  expect(cleanSockets.length).toBe(1);
});

test("createDroneApp driver hot-switch race ignores stale callbacks and preserves active client on invalid config", async () => {
  const app = createDroneApp({ kind: "mock", streamChunkDelayMs: 5 });
  await new Promise((r) => setTimeout(r, 30));
  expect(app.driverKind()).toBe("mock");
  expect(app.connectionState()).toBe("connected");

  // Invalid socket configuration must NOT disconnect or replace healthy Mock client
  app.switchDriver({ kind: "rust-pipe", mode: "socket", socketPath: "" });
  expect(app.driverKind()).toBe("mock");
  expect(app.connectionState()).toBe("connected");
  expect(app.driverBanner()?.tone).toBe("warn");

  // Rapid Mock -> MobileGateway (stalled socket) -> Mock leaves Mock cleanly connected
  const staleSockets: FakeWebSocket[] = [];
  app.switchDriver({
    kind: "mobile-gateway",
    gatewayOrigin: "http://127.0.0.1:49999",
    deviceToken: "tok-race",
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      staleSockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });
  app.fallbackToMock();
  await new Promise((r) => setTimeout(r, 30));

  // Late close from superseded MobileGateway socket must NOT overwrite Mock state or show error banner
  staleSockets[0]?.triggerClose(1006, "late_close");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.driverKind()).toBe("mock");
  expect(app.connectionState()).toBe("connected");
  expect(app.driverBanner()).toBeNull();

  app.dispose();
});

test("NSH-7 mutations: idempotent proposal acceptance, project cwd session migration, and local extension path validation", async () => {
  const app = createDroneApp({ kind: "mock", streamChunkDelayMs: 5 });
  await new Promise((r) => setTimeout(r, 30));

  // 1. Concurrent double-accept of the same proposal writes ONLY ONE MemoryItem
  const beforeMemCount = app.memoryItems().length;
  app.resolveMemoryProposal("prop-1", "accept_project");
  app.resolveMemoryProposal("prop-1", "accept_project");
  await new Promise((r) => setTimeout(r, 20));
  expect(app.memoryItems().length).toBe(beforeMemCount + 1);
  expect(app.memoryProposals().find((p) => p.id === "prop-1")?.status).toBe("accepted");

  // 2. Direct driver resolveProposal is also idempotent on non-pending proposals
  const dup = await app.client().memory!.resolveProposal("prop-1", "accept_global");
  expect(dup).toBeNull();

  // 3. Migrating project cwd migrates existing sessions & project memories cleanly
  const proj = app.projects()[0]!;
  const oldCwd = proj.cwd;
  const migratedCwd = `${oldCwd}-migrated`;
  await app.client().ops.updateProject!(proj.id, { cwd: migratedCwd });
  const sessionsAfter = await app.client().sessions.list();
  expect(sessionsAfter.some((s) => s.cwd === migratedCwd)).toBe(true);
  expect(sessionsAfter.some((s) => s.cwd === oldCwd)).toBe(false);

  // 4. Local extension path validation rejects traversal/relative & duplicates
  let badExtErr = "";
  try {
    await app.client().extensions!.addLocal("../bad/traversal");
  } catch (err) {
    badExtErr = err instanceof Error ? err.message : String(err);
  }
  expect(badExtErr).toContain("..");

  const added = await app.client().extensions!.addLocal("~/dev/valid-ext/");
  expect(added.path).toBe("~/dev/valid-ext");
  let dupExtErr = "";
  try {
    await app.client().extensions!.addLocal("~/dev/valid-ext");
  } catch (err) {
    dupExtErr = err instanceof Error ? err.message : String(err);
  }
  expect(dupExtErr).toContain("already loaded");

  app.dispose();
});

test("NSH-8a contracts (MockFixtureDriver): all 6-page extensions, mutations, and backward compatibility", async () => {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  const events: DroneEvent[] = [];
  const unsub = client.events.subscribe((e) => events.push(e));
  await client.connect();

  // Page 1: Context breakdown, ProcessTraceStep, SubagentHandoffSnapshot, getChild & sendToChild
  const detail = await client.sessions.get("sess-lung-gut-01");
  expect(detail.context.breakdown?.length).toBe(5);
  const assistantMsg = detail.messages.find((m) => m.role === "assistant");
  expect(assistantMsg?.durationMs).toBeGreaterThan(0);
  expect(assistantMsg?.costUsd).toBeGreaterThan(0);
  expect((assistantMsg?.processSteps?.length ?? 0) >= 4).toBe(true);
  expect(assistantMsg?.subagentHandoff?.childSessionId).toBe("child-dragonfly-lit-01");

  const childBefore = await client.sessions.getChild("child-dragonfly-lit-01");
  expect(childBefore?.botId).toBe("dragonfly");
  const childCountBefore = childBefore?.childMessages.length ?? 0;
  const childReply = await client.sessions.sendToChild("child-dragonfly-lit-01", "请补充 Luecken 2022 的 cLISI 数值");
  expect(childReply.messageId.length).toBeGreaterThan(0);
  const childAfter = await client.sessions.getChild("child-dragonfly-lit-01");
  expect(childAfter?.childMessages.length).toBe(childCountBefore + 2);
  expect(await client.sessions.getChild("non-existent-child")).toBeNull();

  // Page 2: ProjectSpace background/batches, createProject, updateProject (trusted/background), archiveProject
  const initialProjects = await client.ops.listProjects();
  expect(initialProjects[0]?.background?.length).toBeGreaterThan(0);
  expect((initialProjects[0]?.recentBatches?.length ?? 0) >= 1).toBe(true);

  const createdProj = await client.ops.createProject({
    name: "空间转录组肿瘤微环境",
    cwd: "/research/spatial-tme",
    trusted: false,
    background: "Visium HD 结直肠癌切片空间生态位解析",
  });
  expect(createdProj.trusted).toBe(false);
  const updatedProj = await client.ops.updateProject(createdProj.id, {
    trusted: true,
    background: "Visium HD + Xenium 联合空间生态位解析",
  });
  expect(updatedProj.trusted).toBe(true);
  expect(updatedProj.background).toContain("Xenium");
  await client.ops.archiveProject(createdProj.id);
  expect((await client.ops.listProjects()).some((p) => p.id === createdProj.id)).toBe(false);

  // Page 3: Knowledge createNote, listVaults, bindVault, runTidy & Memory resolveProposal with edited options
  const createdNote = await client.knowledge.createNote({
    path: "notes/scvi-qc-checklist.md",
    title: "scVI 质控核查表",
    content: "# scVI 质控\n\n检查线粒体比例与双细胞率。",
    tags: ["QC", "scVI"],
  });
  expect(createdNote.path).toBe("notes/scvi-qc-checklist.md");
  const fetchedNote = await client.knowledge.read("notes/scvi-qc-checklist.md");
  expect(fetchedNote.title).toBe("scVI 质控核查表");
  expect((await client.knowledge.tree()).some((n) => n.path === "notes")).toBe(true);

  const vaultsBefore = await client.knowledge.listVaults();
  expect(vaultsBefore.length).toBeGreaterThanOrEqual(2);
  const boundVault = await client.knowledge.bindVault({ name: "新课题知识库", path: "/vault/spatial-kb" });
  expect(boundVault.active).toBe(true);
  const vaultsAfter = await client.knowledge.listVaults();
  expect(vaultsAfter.filter((v) => v.active).length).toBe(1);
  expect(vaultsAfter.find((v) => v.path === "/vault/spatial-kb")?.active).toBe(true);

  const tidyReport = await client.knowledge.runTidy("/vault/spatial-kb");
  expect(tidyReport.checkedFiles).toBeGreaterThan(0);
  expect(tidyReport.fixedCount).toBe(tidyReport.issuesFound);

  const props = await client.memory!.listProposals();
  expect(props[0]?.sourceSessionTitle?.length).toBeGreaterThan(0);
  const acceptedWithEdits = await client.memory!.resolveProposal("prop-1", "accept_project", {
    projectCwd: "/research/lung-gut-atlas",
    editedTitle: "肺肠轴稀有亚群保真阈值（已修订）",
    editedContent: "仅在 cLISI <= 1.05 且召回率 > 95% 时锁定 scVI。",
  });
  expect(acceptedWithEdits?.title).toBe("肺肠轴稀有亚群保真阈值（已修订）");
  expect(acceptedWithEdits?.content).toContain("95%");

  // Backward-compatible string 3rd argument still works
  const acceptedLegacy = await client.memory!.resolveProposal("prop-2", "accept_global", "/research/lung-gut-atlas");
  expect(acceptedLegacy?.scope).toBe("global");

  // Page 4: Literature category, importRecord, translateSelection, askAboutPaper, institutionStatus/toggle
  const litList = await client.literature.list();
  expect(litList.every((r) => typeof r.category === "string" && r.category.length > 0)).toBe(true);
  const importedLit = await client.literature.importRecord({
    queryOrDoi: "10.1038/s41587-024-02199-x",
    category: "单细胞与空间转录组",
  });
  expect(importedLit.doi).toBe("10.1038/s41587-024-02199-x");
  expect((await client.literature.list()).some((r) => r.id === importedLit.id)).toBe(true);

  const tr = await client.literature.translateSelection("Alveolar macrophage polarization", "zh");
  expect(tr.translated).toContain("Alveolar macrophage polarization");
  expect(tr.model.length).toBeGreaterThan(0);

  const qa = await client.literature.askAboutPaper("lit-001", "scANVI 如何处理未标注细胞？");
  expect(qa.answer.length).toBeGreaterThan(0);
  expect(qa.citations.length).toBeGreaterThanOrEqual(1);

  const inst0 = await client.literature.institutionStatus();
  expect(inst0.loggedIn).toBe(true);
  const inst1 = await client.literature.toggleInstitutionLogin();
  expect(inst1.loggedIn).toBe(false);
  const inst2 = await client.literature.toggleInstitutionLogin("Tsinghua Library");
  expect(inst2.loggedIn).toBe(true);
  expect(inst2.institution).toBe("Tsinghua Library");

  // Page 5: Bot docs/runs/handoffs, schedules CRUD + trigger, hosts add/test, jobs cancel/log
  const bots = await client.ops.listBots();
  expect(bots[0]?.soulContent).toContain("Bee");
  expect((bots[0]?.recentRuns?.length ?? 0) >= 1).toBe(true);
  const updatedBot = await client.ops.updateBotDoc("bee", "soul", "# Bee Updated Soul\n");
  expect(updatedBot.soulContent).toBe("# Bee Updated Soul\n");

  const newSch = await client.ops.createSchedule({ botId: "mantis", title: "每周统计复核", rhythm: "每周一 09:00" });
  expect(newSch.enabled).toBe(true);
  const patchedSch = await client.ops.updateSchedule(newSch.id, { enabled: false, rhythm: "每周二 10:00" });
  expect(patchedSch.enabled).toBe(false);
  expect(patchedSch.rhythm).toBe("每周二 10:00");
  const triggeredSch = await client.ops.triggerScheduleNow(newSch.id);
  expect(triggeredSch.lastOutcome).toBe("pass");
  await client.ops.deleteSchedule(newSch.id);
  expect((await client.ops.listSchedules()).some((s) => s.id === newSch.id)).toBe(false);

  const newHost = await client.ops.addHost({ label: "GPU Node 03", address: "gpu03.lab.edu", scheduler: "slurm" });
  expect(newHost.online).toBe(true);
  const hostTest = await client.ops.testHost(newHost.id);
  expect(hostTest.ok).toBe(true);
  expect(hostTest.latencyMs).toBeGreaterThan(0);

  const logText = await client.ops.getJobLog("job-4821");
  expect(logText).toContain("Epoch");
  const cancelledJob = await client.ops.cancelJob("job-4821");
  expect(cancelledJob.state).toBe("cancelled");
  expect(events.some((e) => e.type === "job_updated" && e.job.id === "job-4821" && e.job.state === "cancelled")).toBe(true);

  // Page 6: Providers, model toggle & upstream sync, skills list/update, integrations list/toggle, builtin ext update, settings fields
  const snap = await client.settings.get();
  expect(snap.translationModel?.length).toBeGreaterThan(0);
  expect(snap.webdavUrl).toContain("https://");
  expect(snap.webdavEnabled).toBe(true);

  const providers = await client.settings.listProviders();
  expect(providers.length).toBeGreaterThanOrEqual(3);

  const toggledModels = await client.settings.toggleModelEnabled("deepseek-r1", false);
  expect(toggledModels.find((m) => m.id === "deepseek-r1")?.enabled).toBe(false);

  const synced = await client.settings.syncUpstreamModels("anthropic");
  expect(synced.added).toBe(1);
  expect(synced.models.some((m) => m.id === "claude-sonnet-4-6")).toBe(true);

  const skills = await client.settings.listSkills();
  expect(skills.length).toBeGreaterThanOrEqual(3);
  const updatedSkill = await client.settings.updateSkill("skill-nature-figure");
  expect(updatedSkill.version).toBe("2.3.2");
  expect(updatedSkill.updatable).toBe(false);

  const integrations = await client.settings.listIntegrations();
  expect(integrations.some((i) => i.kind === "mcp")).toBe(true);
  expect(integrations.some((i) => i.kind === "acp")).toBe(true);
  const toggledInt = await client.settings.toggleIntegration("int-acp-zotero", true);
  expect(toggledInt.enabled).toBe(true);

  const updatedExt = await client.settings.updateBuiltinExtension("pi-research");
  expect(updatedExt.version).toBe("1.8.3");

  unsub();
  client.disconnect();
});

test("NSH-8a contracts (MobileGatewayWsDriver): dispatches new RPC channels cleanly", async () => {
  const sockets: FakeWebSocket[] = [];
  const driver = createMobileGatewayWsDriver({
    gatewayOrigin: "http://127.0.0.1:4319",
    deviceToken: "tok-nsh8a",
    webSocketFactory: (url) => {
      const sock = new FakeWebSocket(url);
      sockets.push(sock);
      return sock as unknown as WebSocket;
    },
  });

  const connectP = driver.connect();
  sockets[0]!.triggerOpen();
  sockets[0]!.triggerMessage({ type: "welcome", accessMode: "collaborate", currentSeq: 1 });
  await connectP;

  const expectChannel = async <T>(call: Promise<T>, expectedChannel: string, mockData: T): Promise<T> => {
    const rawFrame = sockets[0]!.sent[sockets[0]!.sent.length - 1]!;
    const frame = JSON.parse(rawFrame) as { id: number; channel: string };
    expect(frame.channel).toBe(expectedChannel);
    sockets[0]!.triggerMessage({ type: "result", id: frame.id, ok: true, data: mockData });
    return call;
  };

  expect(await expectChannel(driver.sessions.getChild("child-1"), "sessions:getChild", null)).toBeNull();
  expect(
    (await expectChannel(driver.sessions.sendToChild("child-1", "hi"), "sessions:promptChild", { messageId: "m-c1" }))
      .messageId,
  ).toBe("m-c1");
  expect(
    (await expectChannel(driver.knowledge.listVaults(), "knowledgeRead:query", [])).length,
  ).toBe(0);
  expect(
    (await expectChannel(driver.literature.institutionStatus(), "knowledgeRead:query", { loggedIn: false })).loggedIn,
  ).toBe(false);
  expect(
    (await expectChannel(driver.ops.getJobLog("job-1"), "compute:getJobLog", "ok")).trim(),
  ).toBe("ok");
  expect(
    (await expectChannel(driver.settings.listProviders(), "settings:listProviders", [])).length,
  ).toBe(0);

  driver.disconnect();
});

test("Item #402: Mock context usage is self-consistent (usedTokens === sum(breakdown), ratio === used/max) before and after streaming", async () => {
  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });
  await client.connect();

  const assertConsistent = (usage: { usedTokens: number; maxTokens: number; ratio: number; breakdown?: readonly { tokens: number; ratio: number }[] }) => {
    const sum = (usage.breakdown ?? []).reduce((acc, seg) => acc + seg.tokens, 0);
    expect(usage.breakdown?.length).toBe(5);
    expect(usage.usedTokens).toBe(sum);
    expect(Math.abs(usage.ratio - usage.usedTokens / usage.maxTokens) < 1e-9).toBe(true);
    for (const seg of usage.breakdown ?? []) {
      expect(Math.abs(seg.ratio - seg.tokens / usage.maxTokens) < 1e-9).toBe(true);
    }
  };

  const detail = await client.sessions.get("sess-lung-gut-01");
  assertConsistent(detail.context);
  const before = await client.sessions.contextUsage("sess-lung-gut-01");
  assertConsistent(before);
  expect(before.usedTokens).toBe(detail.context.usedTokens);

  // Appending history (send + streamed reply) re-derives usedTokens and ratio from the breakdown
  await client.sessions.send("sess-lung-gut-01", "请对比 scANVI 与 Harmony 的 cLISI");
  await new Promise<void>((resolve) => setTimeout(resolve, 60));
  const after = await client.sessions.contextUsage("sess-lung-gut-01");
  assertConsistent(after);
  expect(after.usedTokens > before.usedTokens).toBe(true);

  // Client-side streaming increments keep the history segment and totals in lockstep
  const streamed = applyHistoryTokenDelta(after, 180);
  assertConsistent(streamed);
  expect(streamed.usedTokens).toBe(after.usedTokens + 180);
  const historySeg = streamed.breakdown?.find((seg) => (seg as { key?: string }).key === "history");
  const prevHistorySeg = after.breakdown?.find((seg) => seg.key === "history");
  expect(historySeg?.tokens).toBe((prevHistorySeg?.tokens ?? 0) + 180);

  // Snapshots without a breakdown (e.g. MobileGateway fallbacks) still recompute ratio
  const bare = applyHistoryTokenDelta({ usedTokens: 1_000, maxTokens: 200_000, ratio: 0.005 }, 1_000);
  expect(bare.usedTokens).toBe(2_000);
  expect(bare.ratio).toBe(0.01);
  expect(bare.breakdown).toBe(undefined);
  client.disconnect();
});

test("Item #402: Mock literature previewUrl returns a self-contained paper-layout data: HTML (no fictional URLs, no network), MobileGateway unchanged", async () => {
  const client = createMockFixtureDriver();
  await client.connect();
  for (const id of ["lit-001", "lit-002", "lit-003"]) {
    const rec = await client.literature.inspect(id);
    const url = await client.literature.previewUrl(id);
    const prefix = "data:text/html;charset=utf-8,";
    expect(url.startsWith(prefix)).toBe(true);
    const html = decodeURIComponent(url.slice(prefix.length));
    expect(html).toContain("<!doctype html>");
    expect(html).toContain(rec.title.replace(/&/g, "&amp;"));
    expect(html).toContain(rec.doi);
    expect(html).toContain(String(rec.year));
    expect(html).toContain("column-count:2");
    expect(html).toContain("Methods");
    expect(html).toContain("Results");
    // Zero external dependencies: no http(s) resources, no scripts, no fictional schemes
    expect(/(src|href)\s*=/i.test(html)).toBe(false);
    expect(html.includes("<script")).toBe(false);
    expect(html.includes("@import")).toBe(false);
    expect(html.includes("drone-html://")).toBe(false);
    expect(html.includes("/vault/papers/")).toBe(false);
  }

  // Imported records also get a clean preview; HTML special chars are escaped
  const imported = await client.literature.importRecord({ queryOrDoi: "<b>Spatial</b> & atlas" });
  const importedHtml = decodeURIComponent((await client.literature.previewUrl(imported.id)).split(",").slice(1).join(","));
  expect(importedHtml).toContain("&lt;b&gt;Spatial&lt;/b&gt; &amp; atlas");
  expect(importedHtml.includes("<b>Spatial</b>")).toBe(false);
  client.disconnect();
});

test("Item #402: unchecking the selected model persists the fallback so a driver hot-switch does not restore the disabled model", async () => {
  const app = createDroneApp({ kind: "mock", streamChunkDelayMs: 5 });
  await new Promise((r) => setTimeout(r, 30));
  const current = app.selectedModelId();
  const nextModels = await app.client().settings.toggleModelEnabled(current, false);
  app.handleModelsChanged(nextModels);
  const fallback = app.selectedModelId();
  expect(fallback === current).toBe(false);
  expect(nextModels.some((m) => m.id === fallback && m.enabled !== false)).toBe(true);
  await new Promise((r) => setTimeout(r, 10));
  expect((await app.client().settings.get()).defaultModel.endsWith(`/${fallback}`)).toBe(true);

  // Reconnecting the same driver must keep an enabled model selected
  app.switchDriver({ kind: "mock", streamChunkDelayMs: 5 });
  await new Promise((r) => setTimeout(r, 30));
  const afterSwitch = app.selectedModelId();
  const models = await app.client().settings.listModels();
  expect(models.some((m) => m.id === afterSwitch && m.enabled !== false)).toBe(true);
});

class TestPipe {
  sent: Array<{ type: string; token: string; lastSeq: number; method: string; args: unknown[]; id: string }> = [];
  queue: unknown[] = [];
  closes = 0;
  sendFrame(json: string) { this.sent.push(JSON.parse(json)); }
  pollFrames(count: number) { return JSON.stringify(this.queue.splice(0, count)); }
  isAlive() { return !this.closes; }
  hostPid() { return 42; }
  lastError() { return ""; }
  close() { this.closes++; }
  welcome(seq: number) {
    this.queue.push({ type: "welcome", protocolVersion: 1, currentSeq: seq, hostPid: 42 });
  }
  event(seq: number) {
    this.queue.push({ type: "event", seq, event: { type: "access_mode", mode: "readonly" } });
  }
}

async function pipeFailure(promise: Promise<unknown>) {
  try { await promise; } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("Expected pipe rejection");
}

test("RustPipeDriver routes all six groups by id and resumes from the last delivered event", async () => {
  let pipe = new TestPipe();
  const client = createDroneClient({ kind: "rust-pipe", mode: "socket", pipeFactory: () => pipe });
  const received: string[] = [];
  const off = client.events.subscribe(event => received.push(event.type));
  pipe.welcome(2);
  pipe.event(1);
  pipe.event(1);
  await client.connect();
  try {
    expect(pipe.sent[0].type).toBe("hello");
    expect(pipe.sent[0].token.length).toBe(64);
    expect(pipe.sent[0].lastSeq).toBe(0);
    expect(received.join(",")).toBe("connection_state,connection_state,access_mode");
    const requests = Promise.all([
      client.sessions.list(), client.workspace.readFile("a b"), client.knowledge.tree(),
      client.literature.list(), client.ops.listJobs(), client.settings.get(),
    ]);
    const calls = pipe.sent.slice(1);
    expect(calls.map(call => call.method).join(",")).toBe(
      "sessions.list,workspace.readFile,knowledge.tree,literature.list,ops.listJobs,settings.get",
    );
    expect(JSON.stringify(calls[1].args)).toBe('["a b"]');
    for (const call of calls.reverse()) {
      pipe.queue.push({ type: "result", id: call.id, ok: true, data: call.method });
    }
    expect((await requests)[1]).toBe("workspace.readFile");
    client.disconnect();
    expect(pipe.closes).toBe(1);
    pipe = new TestPipe();
    pipe.welcome(2);
    pipe.event(1);
    pipe.event(2);
    await client.connect();
    expect(pipe.sent[0].lastSeq).toBe(1);
    expect(received.filter(type => type === "access_mode").length).toBe(2);
    off();
  } finally {
    client.disconnect();
  }
  expect(pipe.closes).toBe(1);
});

test("RustPipeDriver rejects stalled hello, failed RPC, expired calls and pending work on close", async () => {
  const pipe = new TestPipe();
  const token = "private-fixture";
  const client = createDroneClient({
    kind: "rust-pipe", token, pipeFactory: () => pipe, helloTimeoutMs: 100, invokeTimeoutMs: 80,
  });
  expect(await pipeFailure(client.connect())).toContain("hello timeout");
  expect(pipe.closes).toBe(1);
  pipe.closes = 0;
  pipe.welcome(0);
  await client.connect();
  try {
    expect(JSON.stringify(client)).not.toContain(token);
    const failed = client.settings.get();
    pipe.queue.push({ type: "result", id: pipe.sent[2].id, ok: false, error: token + "/" + token });
    expect(await pipeFailure(failed)).toBe("[redacted]/[redacted]");
    expect(await pipeFailure(client.sessions.list())).toContain("invoke timeout");
    const pending = pipeFailure(client.sessions.list());
    client.disconnect();
    expect(await pending).toContain("disconnected");
  } finally {
    client.disconnect();
  }
  expect(pipe.closes).toBe(1);
  const broken = createDroneClient({
    kind: "rust-pipe", token, pipeFactory: () => { throw new Error("failed " + token); },
  });
  expect(await pipeFailure(broken.connect())).toBe("failed [redacted]");
});

test("RustPipeDriver preserves wire error codes and answers unsupported reverse calls", async () => {
  const pipe = new TestPipe();
  const client = createDroneClient({ kind: "rust-pipe", pipeFactory: () => pipe });
  pipe.queue.push({ type: "error", code: "UNAUTHORIZED", error: "denied" });
  const code = (error: unknown) => (error as { code?: string }).code;
  try {
    expect(await client.connect().catch(code)).toBe("UNAUTHORIZED");
    pipe.closes = 0;
    pipe.welcome(0);
    await client.connect();
    const rpc = client.sessions.list();
    pipe.queue.push({ type: "host_call", id: "reverse", method: "unknown", args: [] },
      { type: "result", id: pipe.sent[2].id, ok: false, error: "busy", code: "BUSY" });
    expect(await rpc.catch(code)).toBe("BUSY");
    expect(pipe.sent[3].type).toBe("host_call_result");
    expect(pipe.sent[3].id).toBe("reverse");
    expect(JSON.stringify(pipe.sent[3])).toContain('"ok":false');
  } finally { client.disconnect(); }
});

test("RustPipeDriver retries replay from zero when the socket daemon restarts", async () => {
  const first = new TestPipe(), restarted = new TestPipe(), replay = new TestPipe();
  const pipes = [first, restarted, replay];
  const client = createDroneClient({ kind: "rust-pipe", mode: "socket", pipeFactory: () => pipes.shift()! });
  const events: string[] = [];
  client.events.subscribe(e => events.push(e.type));
  first.welcome(8);
  first.event(8);
  try {
    await client.connect();
    client.disconnect();
    for (const p of [restarted, replay]) p.queue.push({ type: "welcome", protocolVersion: 1, currentSeq: 1, hostPid: 43 });
    replay.event(1);
    await client.connect();
    expect(restarted.closes).toBe(1);
    expect(replay.sent[0].lastSeq).toBe(0);
    expect(events.filter(e => e === "access_mode").length).toBe(2);
  } finally { client.disconnect(); }
});

test("RustPipeDriver native binding authenticates a real Node child without a supplied token", async () => {
  const client = createDroneClient({
    kind: "rust-pipe",
    command: "node",
    args: ["-e", `
      require("node:readline").createInterface({ input: process.stdin }).on("line", line => {
        const frame = JSON.parse(line);
        if (frame.type === "hello" && frame.token === process.env.DRONE_NSH_PIPE_TOKEN) {
          console.log(JSON.stringify({ type: "welcome", protocolVersion: 1, hostPid: process.pid, currentSeq: 0 }));
        } else if (frame.method === "sessions.list") {
          console.log(JSON.stringify({ type: "result", id: frame.id, ok: true, data: [] }));
        } else process.exit(2);
      });
    `],
  });
  try {
    await client.connect();
    expect((await client.sessions.list()).length).toBe(0);
  } finally {
    client.disconnect();
  }
});
