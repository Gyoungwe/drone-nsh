import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__resource_library_r12_harness__.tsx";

const inside = (
  inner: { x: number; y: number; width: number; height: number },
  outer: { x: number; y: number; width: number; height: number },
) =>
  inner.x >= outer.x - 1 &&
  inner.y >= outer.y - 1 &&
  inner.x + inner.width <= outer.x + outer.width + 1 &&
  inner.y + inner.height <= outer.y + outer.height + 1;

test("#544 r12: 资源库 shows four shelves in order Skill | MCP | 拓展 | ACP, each with a count", async () => {
  const app = await open(HARNESS, { width: 1280, height: 860, platform: "macos" });
  await app.waitFor("id:resources-tab-skill");
  const xs = ["skill", "mcp", "extensions", "acp"].map((id) => app.layout(`id:resources-tab-${id}`)!.x);
  expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  expect(app.shows("id:resources-tab-mcp >> 2")).toBe(true);

  await app.press("id:resources-tab-extensions");
  await app.waitFor("id:settings-tab-extensions");
  expect(app.shows("id:settings-tab-skills")).toBe(false);
  await app.press("id:resources-tab-acp");
  await app.waitFor("id:settings-section-acp");
  expect(app.shows("id:settings-tab-mcp")).toBe(false);
});

test("#544 r12 / #557: testing MCP server B shows result inside the right inspector, never as a page-top banner", async () => {
  const app = await open(HARNESS, { width: 1280, height: 860, platform: "macos", host: { params: { shelf: "mcp" } } });
  await app.waitFor("id:settings-mcp-select-int-mcp-slurm");

  await app.press("id:settings-mcp-select-int-mcp-slurm");
  await app.waitFor("id:settings-mcp-refresh-int-mcp-slurm");
  await app.press("id:settings-mcp-refresh-int-mcp-slurm");
  await app.waitFor("id:settings-mcp-ping-status-int-mcp-slurm");
  expect(app.texts().join("\n")).toContain("ECONNREFUSED");
  // Result lives inside the right inspector pane; server A has none; nothing at the top of the page.
  expect(inside(app.layout("id:settings-mcp-ping-status-int-mcp-slurm")!, app.layout("id:resources-mcp-inspector")!)).toBe(true);
  expect(app.shows("id:settings-mcp-ping-status-int-mcp-pubmed")).toBe(false);
  expect(app.shows("id:settings-integrations-notice")).toBe(false);

  // × clears just that server's result
  await app.press("id:settings-mcp-test-dismiss-int-mcp-slurm");
  await app.waitUntil(() => !app.shows("id:settings-mcp-ping-status-int-mcp-slurm"));

  // Selecting server A and testing reports inline: connected · N tools · latency
  await app.press("id:settings-mcp-select-int-mcp-pubmed");
  await app.waitFor("id:settings-mcp-refresh-int-mcp-pubmed");
  await app.press("id:settings-mcp-refresh-int-mcp-pubmed");
  await app.waitFor("id:settings-mcp-ping-status-int-mcp-pubmed");
  expect(app.texts().join("\n")).toMatch(/连接正常 · 发现 \d+ 个工具 · \d+ ms/);
  expect(inside(app.layout("id:settings-mcp-ping-status-int-mcp-pubmed")!, app.layout("id:resources-mcp-inspector")!)).toBe(true);
  expect(app.shows("id:settings-integrations-notice")).toBe(false);
});

test("#544 r12: Skill shelf starts with every repo group folded; search opens hits; expand-all toggles", async () => {
  const app = await open(HARNESS, { width: 1280, height: 860, platform: "macos", host: { params: { shelf: "skill" } } });
  await app.waitFor("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:settings-repo-toggle-drone-lab/knowledge-skills");
  expect(app.shows("id:settings-skill-select-skill-nature-figure")).toBe(false);

  // Clicking a group bar opens just that group
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitUntil(() => !app.shows("id:settings-skill-select-skill-nature-figure"));

  // Search temporarily shows hits, clearing restores the folded state
  await app.type("id:resources-skill-search", "nature");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  await app.clear("id:resources-skill-search");
  await app.waitUntil(() => !app.shows("id:settings-skill-select-skill-nature-figure"));

  // 展开全部 / 全部收起
  await app.press("id:resources-skill-expand-all");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  expect(app.shows("id:resources-skill-expand-all >> 全部收起")).toBe(true);
  await app.press("id:resources-skill-expand-all");
  await app.waitUntil(() => !app.shows("id:settings-skill-select-skill-nature-figure"));
});
