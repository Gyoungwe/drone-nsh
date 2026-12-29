import { expect, open, test } from "nsh/test";
import type { GrantSummaryDto, PluginInstalledSummaryDto } from "../../client/protocol.generated";
import { resolveSciencePackBadge } from "./InspectorLoadedSciencePacksRow";

const HARNESS = "../../../tests/harnesses/screens/shell/__i694_loaded_science_packs_harness__.tsx";

const makePack = (overrides: Partial<PluginInstalledSummaryDto> = {}): PluginInstalledSummaryDto => ({
  installId: "inst-lit",
  pluginKey: "builtin:literature",
  sourceKey: "google-deepmind/science-skills",
  sourceKind: "builtin_pack",
  name: ["文献检索与引文核验", "Literature Search"],
  category: ["文献与引用", "Literature"],
  description: ["检索文献", "Search literature"],
  version: "1.2.0",
  license: "Apache-2.0",
  revision: "370f8f33",
  scope: "global",
  enabled: true,
  installedAt: "2026-12-28T00:00:00Z",
  updatedAt: "2026-12-28T00:00:00Z",
  availability: { installed: true, enabledInProject: true, accountStatus: "ready", health: "healthy" },
  skillCount: 5,
  mcpCount: 1,
  viewCount: 1,
  ...overrides,
});

const makeGrant = (overrides: Partial<GrantSummaryDto> = {}): GrantSummaryDto => ({
  grantId: "g-1",
  accountId: "acc-secret-id",
  provider: "openalex",
  consumerKind: "plugin",
  consumerId: "builtin:literature",
  scope: "global",
  projectCwd: null,
  domains: ["api.openalex.org"],
  domainsHash: "sha256:oa",
  delivery: "env",
  envKeys: ["OPENALEX_API_KEY"],
  revision: "rev-1",
  status: "active",
  grantedAt: "2026-12-28T00:00:00Z",
  ...overrides,
});

test("#694 P0-C: resolveSciencePackBadge formats zero-secret badges for ok, other-project, missing, and keyless states", () => {
  const cwd = "/proj/current";
  const lit = makePack();
  expect(
    resolveSciencePackBadge(lit, [makeGrant({ provider: "openalex" }), makeGrant({ grantId: "g-2", provider: "ncbi", scope: "project", projectCwd: cwd })], cwd, true),
  ).toEqual({ label: "OpenAlex · NCBI 已生效", tone: "ok" });

  expect(
    resolveSciencePackBadge(lit, [makeGrant({ provider: "openalex", scope: "project", projectCwd: "/proj/other" })], cwd, true),
  ).toEqual({ label: "仅限其他项目", tone: "warn" });

  expect(
    resolveSciencePackBadge(makePack({ availability: { installed: true, enabledInProject: true, accountStatus: "missing", health: "healthy" } }), [], cwd, true),
  ).toEqual({ label: "未配置密钥", tone: "warn" });

  expect(
    resolveSciencePackBadge(makePack({ availability: { installed: true, enabledInProject: true, accountStatus: "not_required", health: "healthy" } }), [], cwd, true),
  ).toEqual({ label: "免密钥", tone: "neutral" });
});

test("#694 P0-C: InspectorLoadedSciencePacksRow renders active packs, zero secrets, click navigation, and live refresh", async () => {
  const app = await open(HARNESS, { platform: "macos", width: 1120, height: 820 });
  await app.waitFor("id:inspector-loaded-science-packs");
  await app.waitFor("id:inspector-science-pack-builtin:literature");
  await app.waitFor("id:inspector-science-pack-builtin:genomics");
  await app.waitFor("id:inspector-science-pack-builtin:compute");

  expect(app.shows("id:inspector-science-pack-builtin:disabled-pack")).toBe(false);

  const panelText = app.texts("id:inspector-loaded-science-packs").join(" ");
  expect(panelText.includes("已加载科研包")).toBe(true);
  expect(panelText.includes("文献检索与引文核验")).toBe(true);
  expect(panelText.includes("OpenAlex · NCBI 已生效")).toBe(true);
  expect(panelText.includes("基因与变异")).toBe(true);
  expect(panelText.includes("仅限其他项目")).toBe(true);
  expect(panelText.includes("生信统计与可视化")).toBe(true);
  expect(panelText.includes("免密钥")).toBe(true);
  expect(panelText.includes("acc-oa-secret-id")).toBe(false);
  expect(panelText.includes("OPENALEX_API_KEY")).toBe(false);

  // Clicking a pack row navigates directly via onOpenPlugin
  await app.press("id:inspector-science-pack-builtin:literature");
  await app.waitUntil(() => app.texts("id:opened-plugin-log").join("").includes("builtin:literature"));

  // Emitting plugins.changed refreshes badges automatically
  await app.press("id:emit-plugins-changed");
  await app.waitUntil(() => app.texts("id:inspector-loaded-science-packs").join(" ").includes("AlphaGenome 已生效"));

  // Disconnect clears loaded science packs fail-closed; reconnect restores them automatically
  await app.press("id:emit-disconnected");
  await app.waitUntil(() => !app.shows("id:inspector-loaded-science-packs"));
  await app.press("id:emit-connected");
  await app.waitFor("id:inspector-loaded-science-packs");
  expect(app.texts("id:inspector-loaded-science-packs").join(" ").includes("AlphaGenome 已生效")).toBe(true);
});

test("#694 P0-C: InspectorLoadedSciencePacksRow collapses cleanly when 0 enabled science packs exist", async () => {
  const app = await open(HARNESS, { platform: "macos", width: 1120, height: 820, host: { params: { mode: "empty" } } });
  await app.waitFor("id:i694-inspector-host");
  await new Promise((r) => setTimeout(r, 40));
  expect(app.shows("id:inspector-loaded-science-packs")).toBe(false);
});
