import { expect, test } from "nsh/test";
import type { DroneClient } from "../../client";
import {
  clearAllSidecarRecords,
  closeSidecarInDock,
  consumeSidecarBootstrapTicket,
  extractLoopbackOrigin,
  getSidecarRecord,
  openSidecarInDock,
  pruneCrossProjectSidecarPanels,
} from "../../app/sidecar-layout";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import { collectLayoutPanelKeys } from "../shell/window-layout-ops";
import {
  decoratePreviewHtml,
  isSidecarBlockedNavError,
  parseSidecarInboundMessage,
  sanitizeSidecarNotice,
  validateSidecarEndpoint,
} from "./lazy-webview-html";

test("sidecar mode never runs decoratePreviewHtml or injects artifact scripts", () => {
  const html = "<html><head></head><body>Hello world</body></html>";
  expect(decoratePreviewHtml(html, { kind: "sidecar", highlightQuery: "Hello", zoom: "1.25" })).toBe(undefined);
  const pdfOut = decoratePreviewHtml(html, { kind: "pdf", highlightQuery: "Hello", zoom: "1.25" });
  expect(Boolean(pdfOut?.includes("data-drone-hl"))).toBe(true);
});

test("sidecar blocked navigation detector handles ERR_ACCESS_DENIED and Frame load interrupted", () => {
  expect(isSidecarBlockedNavError({ code: "ERR_ACCESS_DENIED", message: "blocked" })).toBe(true);
  expect(isSidecarBlockedNavError({ message: "Frame load interrupted" })).toBe(true);
  expect(isSidecarBlockedNavError({ code: "ERR_CONNECTION_REFUSED", message: "refused" })).toBe(false);
});

test("parseSidecarInboundMessage parses sidecar:ready and review snippets safely", () => {
  expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:ready" }))).toEqual({ type: "sidecar:ready" });
  expect(parseSidecarInboundMessage(JSON.stringify({
    type: "sidecar:review_snippet",
    text: "Claim 07 is partial",
    locator: "p.14",
  }))).toEqual({ type: "sidecar:review_snippet", text: "Claim 07 is partial", locator: "p.14" });
  expect(parseSidecarInboundMessage("plain text")).toBe(null);
});

test("extractLoopbackOrigin and validateSidecarEndpoint strictly enforce single-port 127.0.0.1 and reject leaked tickets", () => {
  expect(extractLoopbackOrigin("http://127.0.0.1:54321/bootstrap")).toBe("http://127.0.0.1:54321");
  expect(extractLoopbackOrigin("http://127.0.0.1:08080/bootstrap")).toBe(null);
  expect(extractLoopbackOrigin("http://localhost:54321/bootstrap")).toBe(null);
  expect(extractLoopbackOrigin("https://example.com/")).toBe(null);
  expect(extractLoopbackOrigin("http://127.0.0.1:99999/")).toBe(null);

  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap", "http://127.0.0.1:54321", ["otp-secret-1"])).toEqual({
    url: "http://127.0.0.1:54321/bootstrap",
    origin: "http://127.0.0.1:54321",
  });
  // Reject mismatched port, external origin, query/hash secret params (incl. csrf/auth), or ticket embedded in URL.
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap", "http://127.0.0.1:54322")).toBe(null);
  expect(validateSidecarEndpoint("https://evil.example/bootstrap", "https://evil.example")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap?ticket=abc", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap?csrf=abc", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap?csrftoken=abc", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap?auth=xyz", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap#csrf=abc", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/bootstrap#ticket=abc", "http://127.0.0.1:54321")).toBe(null);
  expect(validateSidecarEndpoint("http://127.0.0.1:54321/otp-secret-1", "http://127.0.0.1:54321", ["otp-secret-1"])).toBe(null);
  expect(sanitizeSidecarNotice("Blocked http://evil/otp-secret-1\x1b[31m", ["otp-secret-1"])).toBe("Blocked http://evil/[REDACTED]");
  // Even after bootstrapTicket is consumed/wiped (empty secrets list), URL query/hash and secret params are stripped.
  expect(sanitizeSidecarNotice("navigation to https://evil.example/cb?ticket=otp-999&csrf=tok-1#secret=s1 is not granted", ["", undefined]))
    .toBe("navigation to https://evil.example/cb is not granted");
  expect(sanitizeSidecarNotice("failed with ticket=otp-999 csrf=tok-1 auth=bearer-x", [""]))
    .toBe("failed with ticket=[REDACTED] csrf=[REDACTED] auth=[REDACTED]");
});

test("parseSidecarInboundMessage enforces payload bounds, strips ANSI/control chars, and maps send-message to draft-only snippet", () => {
  expect(parseSidecarInboundMessage("[]")).toBe(null);
  expect(parseSidecarInboundMessage("x".repeat(20_000))).toBe(null);
  expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:ready", instanceId: "bad/id?x=1" }))).toBe(null);
  expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:ready", instanceId: "inst-1" }))).toEqual({
    type: "sidecar:ready",
    instanceId: "inst-1",
  });
  const parsed = parseSidecarInboundMessage(JSON.stringify({
    type: "sidecar:send-message",
    text: `\x1b[31mClaim\x00 ${"a".repeat(5000)}`,
    locator: `p.14\n\r${"b".repeat(200)}`,
  }));
  expect(parsed?.type).toBe("sidecar:review_snippet");
  if (parsed?.type === "sidecar:review_snippet") {
    expect(parsed.text.length).toBe(4000);
    expect(parsed.text.includes("\x1b")).toBe(false);
    expect(parsed.text.includes("\x00")).toBe(false);
    expect(parsed.locator?.length).toBe(120);
  }
});

test("openSidecarInDock focuses same project view, isolates different projects, and stopSidecar releases port", async () => {
  clearAllSidecarRecords();
  const registry = createWorkbenchWindowRegistry();
  const opened: string[] = [];
  const stopped: string[] = [];
  let seq = 0;
  const client = {
    plugins: {
      openSidecar: async (input: { pluginKey: string; viewId: string; cwd?: string }) => {
        const id = `opaque-${++seq}`;
        opened.push(`${input.pluginKey}:${input.viewId}:${input.cwd}`);
        return {
          instanceId: id,
          pluginKey: input.pluginKey,
          viewId: input.viewId,
          panelKey: `sidecar:${id}`,
          state: "running",
          url: `http://127.0.0.1:${43000 + seq}/bootstrap`,
        };
      },
      stopSidecar: async (input: { instanceId?: string }) => {
        if (input.instanceId) stopped.push(input.instanceId);
        return { ok: true as const };
      },
    },
  } as unknown as DroneClient;

  const first = await openSidecarInDock({
    registry, client, pluginKey: "literature", viewId: "citations", cwd: "/proj/a",
  });
  expect(first?.panelKey).toBe("sidecar:opaque-1");
  expect(collectLayoutPanelKeys(registry.mainLayout()).includes("sidecar:opaque-1")).toBe(true);

  // Re-opening same pack + view + project focuses existing without spawning another sidecar.
  const same = await openSidecarInDock({
    registry, client, pluginKey: "literature", viewId: "citations", cwd: "/proj/a",
  });
  expect(same?.instanceId).toBe("opaque-1");
  expect(opened.length).toBe(1);

  // Different project gets an isolated instance.
  const projB = await openSidecarInDock({
    registry, client, pluginKey: "literature", viewId: "citations", cwd: "/proj/b",
  });
  expect(projB?.instanceId).toBe("opaque-2");
  expect(opened.length).toBe(2);

  await closeSidecarInDock({ registry, client, instanceId: "opaque-1" });
  expect(stopped).toEqual(["opaque-1"]);
  expect(collectLayoutPanelKeys(registry.mainLayout()).includes("sidecar:opaque-1")).toBe(false);
  clearAllSidecarRecords();
});

test("sidecar enforces opaque panelKey, ticket wipe-on-consume, concurrent open dedupe, non-loopback rejection, and project switch prune", async () => {
  clearAllSidecarRecords();
  const registry = createWorkbenchWindowRegistry();
  const stopped: string[] = [];
  let openCalls = 0;
  let releaseOpen!: () => void;
  const openGate = new Promise<void>((resolve) => { releaseOpen = resolve; });

  const client = {
    plugins: {
      openSidecar: async (input: { pluginKey: string; viewId: string; cwd?: string }) => {
        openCalls++;
        if (input.viewId === "bad-url") {
          return {
            instanceId: "bad-1",
            pluginKey: input.pluginKey,
            viewId: input.viewId,
            panelKey: "sidecar:bad-1",
            state: "running",
            url: "https://evil.example/phish",
          };
        }
        await openGate;
        return {
          instanceId: "inst-sec-1",
          pluginKey: input.pluginKey,
          viewId: input.viewId,
          // Tampered panelKey with query param must be ignored in favor of opaque sidecar:<instanceId>.
          panelKey: "sidecar:inst-sec-1?ticket=leak",
          state: "running",
          url: "http://127.0.0.1:44111/bootstrap",
          bootstrapTicket: "otp-once-999",
          csrfToken: "csrf-1",
        };
      },
      stopSidecar: async (input: { instanceId?: string }) => {
        if (input.instanceId) stopped.push(input.instanceId);
        return { ok: true as const };
      },
    },
  } as unknown as DroneClient;

  // Rejects non-loopback URL and stops the backend sidecar immediately.
  let rejected = false;
  try {
    await openSidecarInDock({ registry, client, pluginKey: "builtin:literature", viewId: "bad-url", cwd: "/proj/a" });
  } catch {
    rejected = true;
  }
  expect(rejected).toBe(true);
  expect(stopped).toEqual(["bad-1"]);

  // Concurrent opens dedupe into a single RPC.
  const p1 = openSidecarInDock({ registry, client, pluginKey: "builtin:literature", viewId: "citations", cwd: "/proj/a" });
  const p2 = openSidecarInDock({ registry, client, pluginKey: "builtin:literature", viewId: "citations", cwd: "/proj/a" });
  releaseOpen();
  const [r1, r2] = await Promise.all([p1, p2]);
  expect(openCalls).toBe(2);
  expect(r1?.panelKey).toBe("sidecar:inst-sec-1");
  expect(r2?.panelKey).toBe("sidecar:inst-sec-1");
  expect(r1?.bootstrapTicket).toBe("otp-once-999");

  // Consuming the ticket immediately wipes it from memory.
  consumeSidecarBootstrapTicket("inst-sec-1");
  expect(getSidecarRecord("inst-sec-1")?.bootstrapTicket).toBe("");

  // Switching to another project prunes and stops Project A's sidecar.
  const pruned = pruneCrossProjectSidecarPanels({ registry, client, targetCwd: "/proj/b" });
  expect(pruned).toBe(1);
  expect(collectLayoutPanelKeys(registry.mainLayout()).includes("sidecar:inst-sec-1")).toBe(false);
  expect(stopped).toEqual(["bad-1", "inst-sec-1"]);
  clearAllSidecarRecords();
});

test("in-flight openSidecarInDock from Project A is stopped and aborted if Project B switch happens before resolve", async () => {
  clearAllSidecarRecords();
  const registry = createWorkbenchWindowRegistry();
  const stopped: string[] = [];
  let releaseProjA!: () => void;
  const projAGate = new Promise<void>((resolve) => { releaseProjA = resolve; });

  const client = {
    plugins: {
      openSidecar: async (input: { pluginKey: string; viewId: string; cwd?: string }) => {
        if (input.cwd === "/proj/a") await projAGate;
        return {
          instanceId: input.cwd === "/proj/a" ? "stale-proj-a" : "live-proj-b",
          pluginKey: input.pluginKey,
          viewId: input.viewId,
          panelKey: `sidecar:${input.cwd === "/proj/a" ? "stale-proj-a" : "live-proj-b"}`,
          state: "running",
          url: `http://127.0.0.1:${input.cwd === "/proj/a" ? 45101 : 45102}/bootstrap`,
        };
      },
      stopSidecar: async (input: { instanceId?: string }) => {
        if (input.instanceId) stopped.push(input.instanceId);
        return { ok: true as const };
      },
    },
  } as unknown as DroneClient;

  // Start opening Project A's sidecar, then switch to Project B before it resolves.
  const pendingA = openSidecarInDock({
    registry, client, pluginKey: "builtin:literature", viewId: "citations", cwd: "/proj/a",
  });
  pruneCrossProjectSidecarPanels({ registry, client, targetCwd: "/proj/b" });
  releaseProjA();

  const resA = await pendingA;
  expect(resA).toBe(null);
  expect(stopped).toEqual(["stale-proj-a"]);
  expect(getSidecarRecord("stale-proj-a")).toBe(undefined);
  expect(collectLayoutPanelKeys(registry.mainLayout()).includes("sidecar:stale-proj-a")).toBe(false);

  // Opening Project B's sidecar afterward succeeds cleanly.
  const resB = await openSidecarInDock({
    registry, client, pluginKey: "builtin:literature", viewId: "citations", cwd: "/proj/b",
  });
  expect(resB?.instanceId).toBe("live-proj-b");
  expect(collectLayoutPanelKeys(registry.mainLayout()).includes("sidecar:live-proj-b")).toBe(true);
  clearAllSidecarRecords();
});
