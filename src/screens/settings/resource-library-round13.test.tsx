import { expect, open, test } from "nsh/test";
import type { DiscoveredExtensionEntry, McpStatusSnapshot } from "../../client";
import { mcpBuiltinBannerKind } from "./McpBuiltinBanner";
import { displayExtensionPath, extensionStateLabel } from "./ResourceDiscoveredExtensions";
import { countShelfExtensions } from "./ResourceExtensionShelf";

const HARNESS = "../../../tests/harnesses/screens/settings/__resource_library_r13_harness__.tsx";
const calls = (app: { texts: () => string[] }) => app.texts().join("\n");

test("#544 r13: 拓展 groups the Pi inventory, hides drone-harness and switches orca-*.ts for this project", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "extensions", backend: "new" } } });
  const orca = "/Users/alice/.pi/agent/extensions/orca-agent-status.ts";
  await app.waitFor(`id:resources-discovered-ext-row-${orca}`);
  expect(app.shows("id:resources-extensions-pi-card")).toBe(true);
  expect(app.shows("id:resources-extensions-pi-builtin-card")).toBe(true);
  expect(app.shows("id:resources-discovered-ext-row-drone-harness")).toBe(false);
  expect(app.texts().join("\n")).toContain("~/.pi/agent/extensions/orca-agent-status.ts");
  expect(app.shows(`id:resources-discovered-ext-source-${orca} >> 用户目录`)).toBe(true);
  // State tags
  expect(app.shows("id:resources-discovered-ext-state-/Users/alice/proj-a/.pi/extensions/lint.ts >> Pi 设置已禁用")).toBe(true);
  expect(app.shows("id:resources-discovered-ext-state-/Users/alice/.pi/agent/npm/node_modules/pi-shadow >> 已由随包版本替代")).toBe(true);
  expect(app.shows("id:resources-discovered-ext-state-missing:global:npm:pi-gone >> 未安装")).toBe(true);
  // Only toggleable rows get a switch; only drone-local rows can be removed; Pi built-ins read-only
  expect(app.shows("id:resources-discovered-ext-switch-missing:global:npm:pi-gone")).toBe(false);
  expect(app.shows(`id:resources-discovered-ext-remove-${orca}`)).toBe(false);
  expect(app.shows("id:resources-discovered-ext-remove-local-1")).toBe(true);
  expect(app.shows("id:resources-pi-builtin-ext-status-builtin:mcp >> 生效中")).toBe(true);
  expect(app.shows("id:settings-local-ext-input")).toBe(true);

  await app.press(`id:resources-discovered-ext-switch-${orca}`);
  await app.waitUntil(() => calls(app).includes(`setExtensionEnabled:${orca}:false:/Users/alice/proj-a`));
  expect(calls(app)).toContain("listExtensions:/Users/alice/proj-a");
});

test("#544 r13: switching project re-reads extensions, MCP, MCP status and skills for the new folder", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "skill", backend: "new" } } });
  await app.waitUntil(() => calls(app).includes("listSkills:/Users/alice/proj-a"));
  await app.press("id:r13-switch-project");
  await app.waitUntil(() => calls(app).includes("listSkills:/Users/alice/proj-b"));
  for (const m of ["listExtensions", "listIntegrations", "getMcpStatus"]) {
    await app.waitUntil(() => calls(app).includes(`${m}:/Users/alice/proj-b`));
  }
});

test("#544 r13: -builtin:mcp banner restores MCP; project servers hide edit/remove/exposure and test via cwd listMcpTools", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "mcp", backend: "new" } } });
  await app.waitFor("id:resources-mcp-builtin-banner");
  expect(app.shows("id:settings-mcp-scope-int-mcp-proj >> 当前项目")).toBe(true);
  expect(app.shows("id:settings-mcp-override-int-mcp-pubmed >> 项目覆写")).toBe(true);
  // Pure project-scope MCP rows hide Edit and Remove (never write to global mcp.json), keeping Test + Tools + Switch.
  expect(app.shows("id:settings-mcp-edit-int-mcp-proj")).toBe(false);
  expect(app.shows("id:settings-mcp-remove-int-mcp-proj")).toBe(false);
  expect(app.shows("id:settings-mcp-edit-int-mcp-pubmed")).toBe(true);
  expect(app.shows("id:settings-mcp-remove-int-mcp-pubmed")).toBe(true);
  expect(app.shows("id:settings-integration-switch-int-mcp-proj")).toBe(true);
  expect(app.shows("id:settings-mcp-refresh-int-mcp-proj")).toBe(true);

  // Expanding a project MCP row shows its tools via cwd-scoped listMcpTools, without global exposure editor.
  await app.press("id:settings-mcp-tools-int-mcp-proj");
  await app.waitFor("id:settings-mcp-tools-list-int-mcp-proj");
  expect(calls(app)).toContain("listMcpTools:int-mcp-proj:/Users/alice/proj-a");
  expect(app.shows("id:settings-mcp-exposure-seg-int-mcp-proj")).toBe(false);

  // Testing connection on a project MCP row uses cwd-scoped listMcpTools and renders an in-row ok strip.
  await app.press("id:settings-mcp-refresh-int-mcp-proj");
  await app.waitFor("id:settings-mcp-ping-status-int-mcp-proj");
  expect(app.texts().some((t) => t.includes("连接正常 · 发现 1 个工具"))).toBe(true);
  expect(calls(app)).not.toContain("updateMcpServer:proj-tools");

  await app.press("id:resources-mcp-builtin-restore");
  await app.waitUntil(() => !app.shows("id:resources-mcp-builtin-banner"));
  expect(calls(app)).toContain("enableBuiltinMcp:/Users/alice/proj-a");
});

test("#544 r13: project-level -builtin:mcp has no restore button", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "mcp", backend: "new", mcp: "project" } } });
  await app.waitFor("id:resources-mcp-builtin-detail");
  expect(app.texts().join("\n")).toContain(".pi/settings.json");
  expect(app.shows("id:resources-mcp-builtin-restore")).toBe(false);
});

test("#544 r13: detection-only ACP rows have no switch and say 本机已检测到", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "acp", backend: "new" } } });
  await app.waitFor("id:settings-acp-row-int-acp-agy");
  expect(app.shows("id:resources-acp-status-int-acp-agy >> 本机已检测到")).toBe(true);
  expect(app.shows("id:settings-integration-switch-int-acp-agy")).toBe(false);
  expect(app.shows("id:resources-acp-readonly-note-int-acp-agy")).toBe(true);
});

test("#544 r13: an older host keeps builtin + local extensions and shows no MCP banner or error", async () => {
  const app = await open(HARNESS, { width: 1280, height: 900, platform: "macos", host: { params: { shelf: "extensions", backend: "old" } } });
  await app.waitFor("id:resources-extensions-builtin-card");
  expect(app.shows("id:resources-extensions-pi-card")).toBe(false);
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-tab-mcp");
  expect(app.shows("id:resources-mcp-builtin-banner")).toBe(false);
  expect(app.shows("id:resources-load-error")).toBe(false);
  expect(app.shows("id:settings-integration-switch-int-acp-agy")).toBe(false);
  await app.press("id:resources-tab-acp");
  await app.waitFor("id:settings-integration-switch-int-acp-agy");
});

test("#544 r13: helpers — counts, state labels, ~ paths, banner kinds", () => {
  const base = { path: "", scope: "global", enabled: true, enabledNative: true, disabledByDrone: false, toggleable: true, removable: false } as const;
  const list: DiscoveredExtensionEntry[] = [
    { ...base, id: "drone-harness", label: "h", sourceKind: "drone-bundled" },
    { ...base, id: "a", label: "a", sourceKind: "pi-user" },
    { ...base, id: "b", label: "b", sourceKind: "pi-builtin" },
  ];
  const builtins = [{ id: "x", name: "drone-harness" }, { id: "y", name: "drone-research" }] as never;
  expect(countShelfExtensions(builtins, [], list)).toBe(3);
  expect(countShelfExtensions(builtins, [{ id: "l" }] as never, null)).toBe(2);
  expect(extensionStateLabel({ ...list[1]!, missing: true }, true)?.text).toBe("未安装");
  expect(extensionStateLabel(list[1]!, true)).toBe(null);
  expect(displayExtensionPath("/Users/alice/.pi/agent/x.ts")).toBe("~/.pi/agent/x.ts");
  const status = (p: Partial<McpStatusSnapshot>): McpStatusSnapshot =>
    ({ cwd: "/p", projectTrusted: true, builtinMcpEnabled: false, thirdPartyMcp: false, globalConfig: "", errors: [], ...p });
  expect(mcpBuiltinBannerKind(status({ builtinMcpEnabled: true }))).toBe(null);
  expect(mcpBuiltinBannerKind(status({ builtinMcpDisabledBy: "global" }))).toBe("restorable");
  expect(mcpBuiltinBannerKind(status({ builtinMcpDisabledBy: "project" }))).toBe("project");
  expect(mcpBuiltinBannerKind(status({ builtinMcpDisabledBy: "global", thirdPartyMcp: true }))).toBe("third-party");
  expect(mcpBuiltinBannerKind(null)).toBe(null);
});
