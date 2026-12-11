import { expect, test } from "nsh/test";
import {
  createDroneClient,
  createMobileGatewayWsDriver,
  createMockFixtureDriver,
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
  expect(preview).toContain("drone-html://");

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

test("MobileGatewayWsDriver halts reconnect on 4001 revocation and createDroneClient reserves rust-pipe", async () => {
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

  // Reserved rust-pipe slot throws descriptive error
  let rustPipeErr = "";
  try {
    createDroneClient({ kind: "rust-pipe", socketPath: "/tmp/drone.sock" });
  } catch (err) {
    rustPipeErr = err instanceof Error ? err.message : String(err);
  }
  expect(rustPipeErr).toContain("Step 2");
});
