import { expect, test } from "nsh/test";
import type { DroneClient } from "../../client";
import {
  clearAllSidecarRecords,
  closeSidecarInDock,
  extractLoopbackOrigin,
  openSidecarInDock,
} from "../../app/sidecar-layout";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import { collectLayoutPanelKeys } from "../shell/window-layout-ops";
import {
  decoratePreviewHtml,
  isSidecarBlockedNavError,
  parseSidecarInboundMessage,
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

test("extractLoopbackOrigin strictly allows 127.0.0.1:<port> only", () => {
  expect(extractLoopbackOrigin("http://127.0.0.1:54321/bootstrap")).toBe("http://127.0.0.1:54321");
  expect(extractLoopbackOrigin("http://localhost:54321/bootstrap")).toBe(null);
  expect(extractLoopbackOrigin("https://example.com/")).toBe(null);
  expect(extractLoopbackOrigin("http://127.0.0.1:99999/")).toBe(null);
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
