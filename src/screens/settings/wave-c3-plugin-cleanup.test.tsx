import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { setLanguage } from "../../i18n";
import { formatCapabilityUsageBadge } from "./IdleCapabilityCleanupCard";
import {
  countInstalledBundleMcps,
  createBundleInstallState,
  formatBundleReceiptSummary,
} from "./PluginBundlePreviewCard";

test("Wave-C3 contract: RustPipeDriver wires settings.cleanupIdleCapability & installSkill bundle options", async () => {
  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 99 })),
        );
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })),
        );
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.installSkill!({
    source: "anthropics/life-sciences@life-sci-suite",
    scope: "global",
    previewOnly: false,
    installMcp: true,
    mcpExposure: "codemode",
  });
  await driver.settings.cleanupIdleCapability!({
    kind: "mcp",
    id: "legacy-pubmed",
    action: "disable",
  });
  driver.disconnect();

  expect(sentFrames).toEqual([
    {
      method: "settings.installSkill",
      args: [
        {
          source: "anthropics/life-sciences@life-sci-suite",
          scope: "global",
          previewOnly: false,
          installMcp: true,
          mcpExposure: "codemode",
        },
      ],
    },
    {
      method: "settings.cleanupIdleCapability",
      args: [{ kind: "mcp", id: "legacy-pubmed", action: "disable" }],
    },
  ]);

  // Usage badge formatting in zh & en
  setLanguage("zh");
  expect(formatCapabilityUsageBadge(0, null)).toBe("闲置 · 0 次");
  expect(formatCapabilityUsageBadge(12, null, 2)).toBe("12 次 · 2 天前");
  expect(formatCapabilityUsageBadge(5, null, 0)).toBe("5 次 · 今天");
  expect(formatCapabilityUsageBadge(Number.NaN, "bad-date")).toBe("");

  setLanguage("en");
  expect(formatCapabilityUsageBadge(0, null)).toBe("Idle · 0 calls");
  expect(formatCapabilityUsageBadge(12, null, 2)).toBe("12 calls · 2d ago");
  setLanguage("zh");

  // Bundle options align with frozen backend fields (exposure, blockedReason, installed)
  const state = createBundleInstallState();
  state.initForBundle({
    isCompositePlugin: true,
    skills: [{ slug: "qc", name: "QC", fileCount: 2 }],
    mcpServers: [
      { name: "pubmed", transport: "https", exposure: "deferred" },
      { name: "tooluniverse", transport: "https", exposure: "codemode" },
    ],
    skippedClaudeHooks: [],
    skippedClaudeCommands: [],
  });
  expect(state.toInstallInput({
    isCompositePlugin: true,
    skills: [],
    mcpServers: [{ name: "tooluniverse", transport: "https", exposure: "codemode" }],
    skippedClaudeHooks: [],
    skippedClaudeCommands: [],
  })).toEqual({ installMcp: true, mcpExposure: "codemode" });

  // Receipt count reflects actual installed === true (0 when installMcp: false)
  const skippedBundle = {
    isCompositePlugin: true,
    skills: [
      { slug: "s1", name: "S1", fileCount: 2 },
      { slug: "s2", name: "S2", fileCount: 1 },
    ],
    mcpServers: [
      { name: "pubmed", transport: "https" as const, exposure: "deferred" as const, installed: false },
      { name: "evil", transport: "stdio" as const, exposure: "deferred" as const, blockedReason: "blocked", installed: false },
    ],
    skippedClaudeHooks: [],
    skippedClaudeCommands: [],
  };
  expect(countInstalledBundleMcps(skippedBundle)).toBe(0);
  expect(formatBundleReceiptSummary(skippedBundle)).toBe("已写入 2 个科研技能，接入 0 个 MCP 连接器。");
});

test("Wave-C3 UI: composite plugin preview, no direct/STDIO exposure, retry recovery, and dual-write receipt", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "plugin-bundle", language: "zh", failOnce: true } },
  });

  await app.waitFor("id:plugin-bundle-preview-card");
  await app.waitFor("id:plugin-bundle-skills-section");
  await app.waitFor("id:plugin-bundle-skill-single-cell-qc");
  await app.waitFor("id:plugin-bundle-skill-pathway-enrich");
  await app.waitFor("id:plugin-bundle-mcp-section");
  await app.waitFor("id:plugin-bundle-mcp-pubmed-readonly");
  await app.waitFor("id:plugin-bundle-mcp-blocked-unsafe-shell");
  await app.waitFor("id:plugin-bundle-skipped-claude");

  const previewText = app.texts().join("\n");
  expect(previewText).toContain("复合包双落盘清单");
  expect(previewText).toContain("仅支持按需调用或代码模式");
  expect(previewText).toContain("Single-Cell QC");
  expect(previewText).toContain("pubmed-readonly");
  expect(previewText).toContain("未签名本地命令被零信任闸门拦截");
  expect(previewText).toContain("bash -c evil");
  expect(previewText).toContain("本机命令");
  expect(previewText).not.toContain("STDIO");
  expect(previewText).toContain("PreToolUse");
  expect(previewText).toContain("/deploy-lab");

  // Only deferred & codemode options exist; never direct
  expect(app.shows("id:plugin-bundle-exposure-deferred")).toBe(true);
  expect(app.shows("id:plugin-bundle-exposure-codemode")).toBe(true);
  expect(app.shows("id:plugin-bundle-exposure-direct")).toBe(false);

  // Switch exposure to codemode; first attempt fails, then retry succeeds cleanly
  await app.press("id:plugin-bundle-exposure-codemode");
  await app.press("id:skill-preview-confirm-install-btn");
  await app.waitFor("id:skill-preview-error");
  expect(app.texts().join("\n")).toContain("模拟网络超时，请重试");

  await app.press("id:skill-preview-confirm-install-btn");
  await app.waitFor("id:plugin-bundle-install-receipt");
  await app.waitFor("id:plugin-bundle-mcp-installed-pubmed-readonly");
  expect(app.shows("id:skill-preview-error")).toBe(false);
  expect(app.shows("id:plugin-bundle-sync-mcp-switch")).toBe(false);
  expect(app.shows("id:skill-preview-scope-select")).toBe(false);
  expect(app.shows("id:skill-preview-scope-locked")).toBe(true);

  const afterText = app.texts().join("\n");
  expect(afterText).toContain("双落盘安装完成");
  expect(afterText).toContain("已写入 2 个科研技能，接入 1 个 MCP 连接器");
  expect(afterText).toContain('"installMcp":true');
  expect(afterText).toContain('"mcpExposure":"codemode"');
});

test("Wave-C3 UI: toggling off MCP sync sends installMcp: false and reports 0 installed MCPs", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "plugin-bundle-skip-mcp", language: "zh", defaultCodemode: true } },
  });

  await app.waitFor("id:plugin-bundle-preview-card");
  await app.waitFor("id:plugin-bundle-sync-mcp-switch");
  // Backend exposure: "codemode" initializes preview to codemode
  expect(app.texts().join("\n")).toContain("代码模式");

  // Disable MCP sync -> shows "将跳过写入" and submits installMcp: false
  await app.press("id:plugin-bundle-sync-mcp-switch");
  await app.waitFor("id:plugin-bundle-mcp-will-skip-pubmed-readonly");
  await app.press("id:skill-preview-confirm-install-btn");

  await app.waitFor("id:plugin-bundle-install-receipt");
  await app.waitFor("id:plugin-bundle-mcp-skipped-pubmed-readonly");
  const afterText = app.texts().join("\n");
  expect(afterText).toContain("已写入 2 个科研技能，接入 0 个 MCP 连接器");
  expect(afterText).toContain('"installMcp":false');
});

test("Wave-C3 UI: idle capability cleanup handles source, removable: false, failure retry, disable & 2-step remove", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "idle-cleanup", language: "zh", failOnce: true } },
  });

  // Dashboard stays slim: cleanup proposals open on demand from the governance entry.
  await app.waitFor("id:usage-governance-entry");
  expect(app.shows("id:usage-idle-cleanup-card")).toBe(false);
  await app.press("id:usage-governance-entry");
  await app.waitFor("id:usage-governance-inline");
  await app.waitFor("id:usage-idle-cleanup-card");
  await app.waitFor("id:idle-cleanup-row-mcp-legacy-pubmed");
  await app.waitFor("id:idle-cleanup-row-skill-stale-skill");
  await app.waitFor("id:idle-cleanup-row-skill-protected-skill");

  // Source badges rendered & removable === false hides remove button and shows protected hint
  await app.waitFor("id:idle-cleanup-source-mcp-legacy-pubmed");
  await app.waitFor("id:idle-cleanup-source-skill-stale-skill");
  await app.waitFor("id:idle-cleanup-unremovable-skill-protected-skill");
  expect(app.shows("id:idle-cleanup-remove-skill-protected-skill")).toBe(false);
  expect(app.shows("id:idle-cleanup-disable-skill-stale-skill")).toBe(false);

  // 1. First disable attempt fails -> error notice shown, button remains available for retry
  await app.press("id:idle-cleanup-disable-mcp-legacy-pubmed");
  await app.waitFor("id:usage-idle-cleanup-notice");
  expect(app.texts().join("\n")).toContain("模拟清理写入失败");
  expect(app.shows("id:idle-cleanup-disable-mcp-legacy-pubmed")).toBe(true);

  // Retry disable succeeds -> disabled tag shown, disable button hidden
  await app.press("id:idle-cleanup-disable-mcp-legacy-pubmed");
  await app.waitFor("id:idle-cleanup-disabled-tag-mcp-legacy-pubmed");
  expect(app.texts().join("\n")).toContain("已停用 Legacy PubMed MCP");
  expect(app.shows("id:idle-cleanup-disable-mcp-legacy-pubmed")).toBe(false);

  // 2. Remove skill candidate requires inline 2-step confirmation (no Dialog)
  await app.press("id:idle-cleanup-remove-skill-stale-skill");
  await app.waitFor("id:idle-cleanup-confirm-remove-skill-stale-skill");
  await app.press("id:idle-cleanup-confirm-remove-skill-stale-skill");

  // Refreshed list removes stale-skill
  await app.waitFor("id:usage-idle-cleanup-notice");
  expect(app.shows("id:idle-cleanup-row-skill-stale-skill")).toBe(false);
  const finalText = app.texts().join("\n");
  expect(finalText).toContain('"action":"disable"');
  expect(finalText).toContain('"action":"remove"');
});

test("Wave-C3 UI: idle capability cleanup hides card cleanly when candidates list is empty", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "idle-cleanup-empty", language: "zh" } },
  });

  await app.waitFor("id:settings-tab-usage");
  expect(app.shows("id:usage-idle-cleanup-card")).toBe(false);
  expect(app.shows("id:usage-governance-inline")).toBe(false);
});

test("Wave-C3 UI: McpServerCard displays active/idle usage badges and omits empty invalid badges", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1000,
    height: 600,
    platform: "macos",
    host: { params: { mode: "mcp-card", language: "zh" } },
  });

  await app.waitFor("id:settings-mcp-usage-biomcp");
  await app.waitFor("id:settings-mcp-usage-idle-srv");
  expect(app.shows("id:settings-mcp-usage-invalid-usage-srv")).toBe(false);
  const allText = app.texts().join("\n");
  expect(allText).toContain("12 次 · 2 天前");
  expect(allText).toContain("闲置 · 0 次");
});
