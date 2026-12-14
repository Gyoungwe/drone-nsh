import { expect, open, test } from "nsh/test";
import { buildCommandCatalog, filterCommands } from "./command";

test("CommandPalette fuzzy-filters bilingual aliases (lit/slurm, zero dark commands) and executes then auto-closes", async () => {
  // Pure catalog alias filter checks
  const catalog = buildCommandCatalog({});
  expect(filterCommands(catalog, "lit").some((c) => c.id === "nav:literature")).toBe(true);
  expect(filterCommands(catalog, "文献").some((c) => c.id === "nav:literature")).toBe(true);
  expect(filterCommands(catalog, "slurm").some((c) => c.id === "ops:compute")).toBe(true);
  expect(filterCommands(catalog, "算力").some((c) => c.id === "ops:compute")).toBe(true);
  expect(filterCommands(catalog, "dark").length).toBe(0);
  expect(filterCommands(catalog, "暗色").length).toBe(0);
  expect(filterCommands(catalog, "200").some((c) => c.id === "bench:stress-200")).toBe(false);
  expect(filterCommands(catalog, "压测").some((c) => c.id === "bench:stress-200")).toBe(false);

  // Interactive headless CommandPalette test
  const app = await open("../../tests/harnesses/screens/ops/__harness__.tsx", { width: 960, height: 760, host: {} });

  await app.press("id:open-cmd-btn");
  await app.waitFor("id:command-palette-modal");
  await app.waitFor("id:command-palette-root");

  expect(app.texts().join("\n")).not.toContain("压测");
  await app.type("id:command-palette-root", "slurm");
  await app.press("查看算力主机与 Slurm 作业");
  expect(app.texts()).toContain("cmd-ops:compute");
  await app.waitFor("id:ops-compute-tab");
});
