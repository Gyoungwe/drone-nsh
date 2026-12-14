import { expect, open, test } from "nsh/test";

test("Running tasks & bots collapse into centered pill, expand on click, and hide once finished", async () => {
  const app = await open("../../tests/harnesses/screens/conversation/__tasks__.tsx", { width: 960, height: 640, host: {} });

  // Collapsed by default: centered pill shows 4 running (3 jobs + 1 running bot; completed items excluded)
  await app.waitFor("id:session-tasks-pill");
  expect(app.texts().join("")).toContain("4 个运行中");
  expect(app.shows("id:ops-job-row-direct-local")).toBe(false);
  expect(app.shows("id:ops-job-row-direct-done")).toBe(false);
  expect(app.shows("id:active-child-child-bot-done")).toBe(false);

  // Click pill -> expands unified tray with running bot + all 3 running job types
  await app.press("id:session-tasks-pill");
  await app.waitFor("id:active-child-child-bot-1");
  for (const id of ["direct-local", "direct-remote", "scheduler"]) {
    await app.waitFor("id:ops-job-row-" + id);
  }
  expect(app.shows("id:ops-job-row-direct-done")).toBe(false);
  expect(app.shows("id:ops-job-row-manual")).toBe(false);
  expect(app.shows("id:ops-job-row-other")).toBe(false);
  expect(app.texts().join("\n")).toContain("68%");

  // Click running bot -> opens child view callback
  await app.press("id:active-child-child-bot-1");
  await app.waitUntil(() => app.texts().join("").includes("child-bot-1"));

  // Expand local running task -> verify command, cwd, live output, copy, and isolated cancel
  await app.press("id:ops-job-log-btn-direct-local");
  await app.waitFor("id:ops-job-log-panel-direct-local");
  await app.waitUntil(() => app.texts().join("").includes("output:direct-local"));
  expect(app.texts().join("")).toContain("printf sample && sleep 10");
  expect(app.texts().join("")).toContain("/work/demo");
  await app.press("id:ops-job-copy-cmd-direct-local");
  await app.waitUntil(() => app.texts().join("").includes("已复制"));

  // Cancel local job -> disappears from running tray, count drops to 3, sibling remote stays running
  await app.press("id:ops-job-cancel-btn-direct-local");
  await app.waitUntil(() => !app.shows("id:ops-job-row-direct-local"));
  expect(app.texts().join("")).toContain("3 个运行中");
  expect(app.shows("id:ops-job-stream-direct-remote")).toBe(true);

  // Finish running bot -> disappears from running tray, count drops to 2
  await app.host.send("finish_bot", null);
  await app.waitUntil(() => !app.shows("id:active-child-child-bot-1"));
  expect(app.texts().join("")).toContain("2 个运行中");

  // Cancel remaining 2 jobs -> pill vanishes completely at 0 running
  for (const id of ["direct-remote", "scheduler"]) {
    await app.press("id:ops-job-log-btn-" + id);
    await app.waitFor("id:ops-job-cancel-btn-" + id);
    await app.press("id:ops-job-cancel-btn-" + id);
    await app.waitUntil(() => !app.shows("id:ops-job-row-" + id));
  }
  await app.waitUntil(() => !app.shows("id:session-tasks-pill"));

  // Completed direct task card loads tail page first and prepends earlier chunk without losing tail
  await app.press("id:ops-job-log-btn-direct-paged");
  await app.waitFor("id:ops-job-more-btn-direct-paged");
  expect(app.texts().join("\n")).toContain("TAIL_CHUNK");
  await app.press("id:ops-job-more-btn-direct-paged");
  await app.waitUntil(() => !app.shows("id:ops-job-more-btn-direct-paged"));
  const combined = app.texts().join("\n");
  expect(combined).toContain("HEAD_CHUNK");
  expect(combined).toContain("TAIL_CHUNK");
  expect(combined.indexOf("HEAD_CHUNK")).toBeLessThan(combined.indexOf("TAIL_CHUNK"));
});
