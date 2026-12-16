import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { setLanguage } from "../../i18n";
import { formatCapabilityUsageBadge } from "./IdleCapabilityCleanupCard";
import { createBundleInstallState } from "./PluginBundlePreviewCard";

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

  setLanguage("en");
  expect(formatCapabilityUsageBadge(0, null)).toBe("Idle · 0 calls");
  expect(formatCapabilityUsageBadge(12, null, 2)).toBe("12 calls · 2d ago");
  setLanguage("zh");

  // Bundle options clamp exposure to deferred/codemode only
  const state = createBundleInstallState();
  state.initForBundle({
    isCompositePlugin: true,
    skills: [{ slug: "qc", name: "QC", fileCount: 2 }],
    mcpServers: [{ name: "pubmed", transport: "https", defaultExposure: "deferred" }],
    skippedClaudeHooks: [],
    skippedClaudeCommands: [],
  });
  expect(state.toInstallInput({
    isCompositePlugin: true,
    skills: [],
    mcpServers: [{ name: "pubmed", transport: "https" }],
    skippedClaudeHooks: [],
    skippedClaudeCommands: [],
  })).toEqual({ installMcp: true, mcpExposure: "deferred" });
});

test("Wave-C3 UI: composite plugin dryRun preview, no direct exposure, skipped Claude hooks, and dual-write receipt", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "plugin-bundle", language: "zh" } },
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
  expect(previewText).toContain("Single-Cell QC");
  expect(previewText).toContain("pubmed-readonly");
  expect(previewText).toContain("未签名本地命令被零信任闸门拦截");
  expect(previewText).toContain("PreToolUse");
  expect(previewText).toContain("/deploy-lab");

  // Only deferred & codemode options exist; never direct
  expect(app.shows("id:plugin-bundle-exposure-deferred")).toBe(true);
  expect(app.shows("id:plugin-bundle-exposure-codemode")).toBe(true);
  expect(app.shows("id:plugin-bundle-exposure-direct")).toBe(false);

  // Switch exposure to codemode and confirm dual-write install
  await app.press("id:plugin-bundle-exposure-codemode");
  await app.press("id:skill-preview-confirm-install-btn");

  await app.waitFor("id:plugin-bundle-install-receipt");
  const afterText = app.texts().join("\n");
  expect(afterText).toContain("双落盘安装完成");
  expect(afterText).toContain("已写入 2 个科研技能，接入 1 个 MCP 连接器");
  expect(afterText).toContain('"installMcp":true');
  expect(afterText).toContain('"mcpExposure":"codemode"');
});

test("Wave-C3 UI: idle capability cleanup disable/remove with inline confirmation & refresh", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "idle-cleanup", language: "zh" } },
  });

  await app.waitFor("id:usage-idle-cleanup-card");
  await app.waitFor("id:idle-cleanup-row-mcp-legacy-pubmed");
  await app.waitFor("id:idle-cleanup-row-skill-stale-skill");

  // 1. One-click disable MCP candidate
  await app.press("id:idle-cleanup-disable-mcp-legacy-pubmed");
  await app.waitFor("id:usage-idle-cleanup-notice");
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

test("Wave-C3 UI: McpServerCard displays active & idle usage badges", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__wave_c3_harness__.tsx", {
    width: 1000,
    height: 600,
    platform: "macos",
    host: { params: { mode: "mcp-card", language: "zh" } },
  });

  await app.waitFor("id:settings-mcp-usage-biomcp");
  await app.waitFor("id:settings-mcp-usage-idle-srv");
  const allText = app.texts().join("\n");
  expect(allText).toContain("12 次 · 2 天前");
  expect(allText).toContain("闲置 · 0 次");
});
