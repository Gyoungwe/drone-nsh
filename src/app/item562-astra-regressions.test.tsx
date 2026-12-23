import { expect, open, test } from "nsh/test";

const HARNESS = "../../tests/harnesses/app/__i562_regressions__.tsx";

test("empty activeCwd fails closed in Dock session scope & ComputeTab, and global scope resets on project switch", async () => {
  const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos" });

  // Initially activeCwd is "" -> scoped Dock session list returns [] and ComputeTab defaults to empty (no j-a / j-b)
  expect(app.shows("id:dock-scoped-session-s-a")).toBe(false);
  expect(app.shows("id:dock-scoped-session-s-b")).toBe(false);
  expect(app.shows("id:ops-job-row-j-a")).toBe(false);
  expect(app.shows("id:ops-job-row-j-b")).toBe(false);

  // User explicitly clicks "全部" -> sees global jobs
  await app.press("id:ops-jobs-scope-all");
  await app.waitFor("id:ops-job-row-j-a");
  expect(app.shows("id:ops-job-row-j-b")).toBe(true);

  // Switching to Project A revokes manual global choice -> shows only Project A job & session
  await app.press("id:set-cwd-a");
  await app.waitFor("id:dock-scoped-session-s-a");
  expect(app.shows("id:dock-scoped-session-s-b")).toBe(false);
  expect(app.shows("id:ops-job-row-j-a")).toBe(true);
  expect(app.shows("id:ops-job-row-j-b")).toBe(false);

  // Switching back to empty cwd fails closed again (never falls back to "all")
  await app.press("id:set-cwd-empty");
  await app.waitUntil(() => !app.shows("id:ops-job-row-j-a"));
  expect(app.shows("id:dock-scoped-session-s-a")).toBe(false);
  expect(app.shows("id:ops-job-row-j-b")).toBe(false);
});

test("DirectTask prepareDirect binds sessionId/projectDir and discards stale in-flight draft on project switch", async () => {
  const app = await open(HARNESS, { width: 1200, height: 900, platform: "macos" });
  await app.press("id:set-cwd-a");
  await app.waitFor("id:ops-direct-task-topbar-btn");
  await app.press("id:ops-direct-task-topbar-btn");
  await app.waitFor("id:direct-task-root-input");
  await app.type("id:direct-task-root-input", "/remote/root");
  await app.type("id:direct-task-cmd-input", "echo hello");
  await app.press("检查并审批");

  await app.waitUntil(() => app.texts().join("\n").includes("/research/proj-a"));
  const prepText = app.texts().join("\n");
  expect(prepText).toContain('"sessionId":"s-a"');
  expect(prepText).toContain('"projectDir":"/research/proj-a"');

  // Switch project while prepareDirect is still in flight, then let it resolve -> stale draft must be discarded!
  await app.host.send("set_cwd", "/research/proj-b");
  await app.waitUntil(() => !app.shows("id:direct-task-root-input"));
  await app.host.send("resolve_prep", null);
  await app.waitUntil(() => app.texts().join("\n").includes('"direct-stale"'));
  expect(app.shows("id:direct-task-root-input")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("允许一次");
});
