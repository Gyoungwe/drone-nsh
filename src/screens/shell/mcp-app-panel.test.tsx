import { describe, expect, open, test } from "nsh/test";
import { parseSidecarOrMcpAppUrl } from "../../app/sidecar-link";
import { setDroneThemePreset } from "../../theme";
import {
  buildMcpAppInitializeThemeContext,
  buildMcpAppThemePayload,
  buildMcpAppThemeVariables,
  sanitizeMcpAppThemeVariables,
  syncMcpAppThemeToWebView,
} from "./mcp-app-theme-sync";

const L3_HARNESS = "../../../tests/harnesses/ui-custom/__l3_mcp_apps_harness__.tsx";

const FORBIDDEN_JARGON = ["SEP-1865", "stdio", "SidecarSecurityProxy", "CSP"];

describe("Item #712 W3B: SidecarDockPanel L3 MCP App view, domain approval, Safe Mode & theme sync", () => {
  test("renders default zero-egress sandbox inside SidecarDockPanel with natural Chinese copy and zero jargon", async () => {
    const app = await open(L3_HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
      host: { params: { mode: "offline", theme: "warm-alabaster" } },
    });

    await app.waitFor("id:l3-sidecar-dock-panel-mcp");
    await app.waitFor("id:mcp-app-topbar");
    await app.waitFor("id:mcp-app-title");
    await app.waitFor("id:mcp-app-network-badge");
    await app.waitFor("id:mcp-app-refresh-btn");
    await app.waitFor("id:mcp-app-close-btn");
    expect(app.shows("离线沙箱 · 零外网")).toBe(true);
    expect(app.shows("蛋白结合口袋与差异表达交互视图")).toBe(true);
    expect(app.shows("id:mcp-app-domain-approval-bar")).toBe(false);
    expect(app.shows("id:mcp-app-switch-offline-btn")).toBe(false);

    for (const term of FORBIDDEN_JARGON) {
      expect(app.shows(term)).toBe(false);
    }
  });

  test("renders non-blocking domain approval strip; user can explicitly approve or keep offline", async () => {
    // 1. Explicit approval path
    const approveApp = await open(L3_HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
      host: { params: { mode: "approval", theme: "warm-alabaster" } },
    });

    await approveApp.waitFor("id:mcp-app-domain-approval-bar");
    expect(approveApp.shows("外网域名访问请求")).toBe(true);
    expect(approveApp.shows("· 2 个待确认")).toBe(true);
    expect(approveApp.shows("当前视图默认运行在零外网离线沙箱中。允许后仅开放以下受限域名，不会自动授权本地文件或命令执行。")).toBe(true);
    expect(approveApp.shows("text:https://cdn.rcsb.org")).toBe(true);
    expect(approveApp.shows("text:https://files.rcsb.org")).toBe(true);
    expect(approveApp.shows("已自动拦截 1 个不符合安全策略的域名")).toBe(true);

    await approveApp.press("id:mcp-app-approve-domains-btn");
    await approveApp.waitFor("id:mcp-app-switch-offline-btn");
    expect(approveApp.shows("已放行 2 个外网域")).toBe(true);
    expect(approveApp.shows("id:mcp-app-domain-approval-bar")).toBe(false);

    // 2. Stay-offline path (never calls approveDomains)
    const offlineApp = await open(L3_HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
      host: { params: { mode: "approval", theme: "light-glass" } },
    });

    await offlineApp.waitFor("id:mcp-app-domain-approval-bar");
    await offlineApp.press("id:mcp-app-keep-offline-btn");
    await offlineApp.waitFor("离线沙箱 · 零外网");
    expect(offlineApp.shows("id:mcp-app-domain-approval-bar")).toBe(false);
    expect(offlineApp.shows("id:mcp-app-switch-offline-btn")).toBe(false);
  });

  test("Safe Mode renders local gentle degradation card and suppresses WebView mount", async () => {
    const app = await open(L3_HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
      host: { params: { mode: "safemode", theme: "warm-alabaster" } },
    });

    await app.waitFor("id:mcp-app-safemode-card");
    expect(app.shows("安全模式已暂停外部交互视图")).toBe(true);
    expect(app.shows("id:mcp-app-safemode-close-btn")).toBe(false);
    expect(app.shows("id:mcp-app-close-btn")).toBe(true);
    expect(app.shows("id:mcp-app-webview-mcp-qa-01")).toBe(false);
    expect(app.shows("id:mcp-app-domain-approval-bar")).toBe(false);
  });

  test("unmounting SidecarDockPanel automatically triggers mcpApps.close cleanup", async () => {
    const app = await open(L3_HARNESS, {
      width: 1080,
      height: 760,
      platform: "macos",
      host: { params: { mode: "unmount", theme: "warm-alabaster" } },
    });

    await app.waitFor("id:l3-sidecar-dock-panel-mcp");
    expect(app.shows("text:closed:0")).toBe(true);
    await app.press("id:l3-toggle-mount-btn");
    await app.waitFor("text:closed:1");
  });

  test("InlineMcpAppCard renders quiet sandbox entry point and ui:// link router validates strictly", async () => {
    const app = await open(L3_HARNESS, {
      width: 900,
      height: 480,
      platform: "macos",
      host: { params: { mode: "inline-card", theme: "warm-alabaster" } },
    });

    await app.waitFor("id:inline-mcp-app-card-molstar-protein");
    expect(app.shows("在隔离安全窗打开")).toBe(true);
    expect(app.shows("text:ui://molstar-protein/pocket-viewer")).toBe(true);

    expect(parseSidecarOrMcpAppUrl("ui://molstar-protein/pocket-viewer")).toBe("ui://molstar-protein/pocket-viewer");
    expect(parseSidecarOrMcpAppUrl("ui://molstar-protein/../secret")).toBeNull();
    expect(parseSidecarOrMcpAppUrl("javascript:alert(1)")).toBeNull();
  });

  test("dual-theme sync emits Quiet Monochrome tokens for Warm Alabaster and Soft Light Glass with zero cold blue", () => {
    setDroneThemePreset("warm-alabaster", { persist: false });
    const warmVars = buildMcpAppThemeVariables("warm");
    const warmCtx = buildMcpAppInitializeThemeContext("warm");
    expect(warmCtx.theme).toBe("warm-alabaster");
    expect(warmVars["--canvas-bg"]).toBe("#FAF8F3");
    expect(warmVars["--agys-primary"]).toBe("#2F6655");
    expect(JSON.stringify(warmVars)).not.toContain("#2563EB");
    expect(JSON.stringify(warmVars)).not.toContain("#007AFF");

    setDroneThemePreset("light-glass", { persist: false });
    const glassPayload = buildMcpAppThemePayload("glass");
    expect(glassPayload.preset).toBe("soft-light-glass");
    expect(glassPayload.variables["--agys-primary"]).toBe("#A65438");

    const posted: string[] = [];
    expect(syncMcpAppThemeToWebView((d) => posted.push(d), "glass")).toBe(true);
    expect(posted.length).toBe(1);
    expect(JSON.parse(posted[0]!).type).toBe("sidecar:theme");
    setDroneThemePreset("warm-alabaster", { persist: false });
  });

  test("sanitizeMcpAppThemeVariables blocks CSS/JS injection, comment/tag breakout, newlines, BiDi, and prototype pollution", () => {
    const poisoned = JSON.parse(
      '{"__proto__":{"polluted":"yes"},"constructor":"evil","--drone-ok":"#FAF8F3","--drone-url":"url(https://evil.com/x)","--drone-expr":"expression(alert(1))","--drone-semi":"#fff;background:red","--drone-brace":"#fff}body{display:none}","--drone-tag":"</style><script>alert(1)</script>","--drone-nl":"#FAF8F3\\n//injected","--drone-comment":"#FAF8F3 /* evil */","--drone-slash":"#FAF8F3 // evil","--drone-bidi":"#FAF8F3\\u202e","--evil-prefix":"#FAF8F3"}',
    ) as Record<string, unknown>;
    const clean = sanitizeMcpAppThemeVariables(poisoned);
    expect(clean).toEqual({ "--drone-ok": "#FAF8F3" });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
