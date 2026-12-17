import { expect, open, test } from "nsh/test";
import type { SkillCatalogEntry } from "../../client";
import { skillOrigin } from "./SkillRepoUpdateBar";

const HARNESS = "../../../tests/harnesses/screens/settings/__skill_row_harness__.tsx";
const entry = (patch: Partial<SkillCatalogEntry>): SkillCatalogEntry => ({
  id: "x", repo: "local", name: "x", version: "1", summaryZh: "", summaryEn: "", detailMarkdown: "", ...patch,
});

test("skillOrigin separates built-in, shared external and Drone-managed skills", () => {
  expect(skillOrigin(entry({ source: "builtin", removable: false }), false)).toBe("builtin");
  expect(skillOrigin(entry({ source: "auto", removable: false }), false)).toBe("shared");
  expect(skillOrigin(entry({ source: "user", removable: true }), true)).toBe("managed");
  // Removable but the client cannot uninstall: not labelled as shared.
  expect(skillOrigin(entry({ source: "user", removable: true }), false)).toBe("managed");
});

test("skill rows drop usage chips; shared rows get a quiet tag + hint, no fake disable", async () => {
  const app = await open(HARNESS, { width: 680, height: 400 });
  await app.waitFor("id:row-show-me");
  const text = app.texts().join("\n");
  expect(text).not.toContain("7 次");
  expect(text).not.toContain("未用");
  expect(app.shows("id:settings-skill-usage-bulk-rnaseq")).toBe(false);

  expect(app.shows("id:settings-skill-remove-bulk-rnaseq")).toBe(true);
  expect(app.shows("id:settings-skill-shared-show-me")).toBe(true);
  expect(text).toContain("由多个工具共享，请在源目录管理");
  expect(app.shows("id:settings-skill-remove-show-me")).toBe(false);
  expect(app.shows("id:settings-skill-builtin-core-plan")).toBe(true);
  expect(app.shows("id:settings-skill-shared-core-plan")).toBe(false);
  expect(app.shows("id:settings-skill-remove-core-plan")).toBe(false);
});
