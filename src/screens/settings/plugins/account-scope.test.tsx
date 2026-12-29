import { expect, open, test } from "nsh/test";

const HARNESS = "../../../../tests/harnesses/screens/settings/__i694_account_scope_harness__.tsx";

test("#694 P0-C: global plugin connect defaults to scope=global and supports toggling to scope=project", async () => {
  const app = await open(HARNESS, { platform: "macos", width: 1280, height: 820 });
  await app.waitFor("id:index-literature");
  await app.press("id:index-literature");
  await app.waitFor("id:tab-accounts");
  await app.press("id:tab-accounts");
  await app.waitFor("id:add-OpenAlex");

  // 1) Open add form on global plugin -> defaults to "全部项目可用" (scope: "global")
  await app.press("id:add-OpenAlex");
  await app.waitFor("id:account-scope-OpenAlex");
  await app.type("id:account-label-OpenAlex", "新全局账号");
  await app.type("id:account-secret-OpenAlex", "oa-secret-value-never-shown");
  await app.press("id:account-save-OpenAlex");
  await app.waitUntil(() => !app.shows("id:account-secret-OpenAlex"));

  const firstCall = JSON.parse(app.texts("id:connect-log").join(""));
  expect(firstCall.provider).toBe("OpenAlex");
  expect(firstCall.scope).toBe("global");
  expect(firstCall.projectCwd).toBe(null);
  expect(app.texts().join(" ").includes("oa-secret-value-never-shown")).toBe(false);

  // 2) Toggle to "仅当前项目" -> passes explicit scope: "project" + projectCwd
  await app.press("id:add-NCBI");
  await app.waitFor("id:account-scope-project-NCBI");
  await app.press("id:account-scope-project-NCBI");
  await app.type("id:account-secret-NCBI", "ncbi-project-secret-999");
  await app.press("id:account-save-NCBI");
  await app.waitUntil(() => !app.shows("id:account-secret-NCBI"));

  const secondCall = JSON.parse(app.texts("id:connect-log").join(""));
  expect(secondCall.provider).toBe("NCBI");
  expect(secondCall.scope).toBe("project");
  expect(secondCall.projectCwd).toBe("/Users/researcher/Projects/水陆梯度昆虫基因组");
  expect(app.texts().join(" ").includes("ncbi-project-secret-999")).toBe(false);
});

test("#694 P0-C: legacy single-project grants show warm-amber tag and 1-click upgrade without key re-entry", async () => {
  const app = await open(HARNESS, { platform: "macos", width: 1280, height: 820 });
  await app.waitFor("id:index-literature");
  await app.press("id:index-literature");
  await app.waitFor("id:tab-accounts");
  await app.press("id:tab-accounts");
  await app.waitFor("id:upgrade-scope-OpenAlex");
  await app.waitFor("id:upgrade-scope-NCBI");

  const initialText = app.texts().join(" ");
  expect(initialText.includes("仅限其他项目（旌蛉文章）")).toBe(true);
  expect(initialText.includes("仅限当前项目")).toBe(true);
  expect(initialText.includes("设为全部项目可用")).toBe(true);

  // Click 1-click upgrade on OpenAlex -> calls accounts.switch(..., scope: "global") with zero key re-entry
  await app.press("id:upgrade-scope-OpenAlex");
  await app.waitUntil(() => !app.shows("id:upgrade-scope-OpenAlex"));

  const upgradeCall = JSON.parse(app.texts("id:switch-log").join(""));
  expect(upgradeCall.provider).toBe("OpenAlex");
  expect(upgradeCall.accountId).toBe("acc-oa-1");
  expect(upgradeCall.consumerId).toBe("builtin:literature");
  expect(upgradeCall.scope).toBe("global");
  expect(upgradeCall.projectCwd).toBe(null);
  expect(app.texts().join(" ").includes("仅限其他项目（旌蛉文章）")).toBe(false);
});

test("#694 P0-C: project-scoped plugin defaults connect form to scope=project", async () => {
  const app = await open(HARNESS, { platform: "macos", width: 1280, height: 820, host: { params: { packScope: "project" } } });
  await app.waitFor("id:index-literature");
  await app.press("id:index-literature");
  await app.waitFor("id:tab-accounts");
  await app.press("id:tab-accounts");
  await app.waitFor("id:add-OpenAlex");
  expect(app.shows("id:upgrade-scope-OpenAlex")).toBe(false);

  await app.press("id:add-OpenAlex");
  await app.waitFor("id:account-secret-OpenAlex");
  await app.type("id:account-secret-OpenAlex", "proj-only-key");
  await app.press("id:account-save-OpenAlex");
  await app.waitUntil(() => !app.shows("id:account-secret-OpenAlex"));

  const last = JSON.parse(app.texts("id:connect-log").join(""));
  expect(last.scope).toBe("project");
  expect(last.projectCwd).toBe("/Users/researcher/Projects/水陆梯度昆虫基因组");
});
