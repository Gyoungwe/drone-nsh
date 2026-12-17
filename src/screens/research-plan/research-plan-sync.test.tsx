import { expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__research_plan_sync_harness__.tsx";

const text = (app: { texts(): string[] }) => app.texts().join("\n");

test("shared research plan sync: one subscription, project/client isolation, zero leak on last unmount", async () => {
  const app = await open(HARNESS, { width: 800, height: 600, platform: "macos" });
  await app.waitUntil(() => text(app).includes("pill:c1-a1|"));
  await app.press("id:toggle-panel");
  await app.waitUntil(() => text(app).includes("panel:c1-a1|"));
  expect(text(app)).toContain("c1:1:1");

  await app.press("id:emit-a-plan");
  await app.waitUntil(() => text(app).includes("pill:live-a,c1-a1|"));

  await app.press("id:project-b");
  await app.waitUntil(() => text(app).includes("pill:c1-b1|") && text(app).includes("panel:c1-b1|"));
  await app.press("id:emit-a-plan");
  await app.wait(50);
  expect(text(app)).not.toContain("live-a");
  expect(text(app)).toContain("c1:2:1");

  await app.press("id:swap-client");
  await app.waitUntil(() => text(app).includes("pill:c2-b1|"));
  expect(text(app)).toContain("c1:2:0 c2:1:1");

  await app.press("id:toggle-pill");
  await app.press("id:toggle-panel");
  await app.wait(50);
  expect(text(app)).toContain("c1:2:0 c2:1:0");
  app.dispose();
});

test("shared research plan sync: failure retries with backoff, reconnect resets it, unmount cancels the timer", async () => {
  const app = await open(HARNESS, { width: 800, height: 600, platform: "macos" });
  await app.waitUntil(() => text(app).includes("c1:1:1"));
  await app.press("id:toggle-pill");
  await app.wait(30);
  expect(text(app)).toContain("c1:1:0");

  await app.press("id:fail-3");
  await app.press("id:toggle-pill");
  await app.waitUntil(() => text(app).includes("err:boom") && text(app).includes("c1:2:1"));
  // A reconnect must restart the backoff at its base delay (2s), not the grown one (4s).
  await app.press("id:emit-connected");
  await app.waitUntil(() => text(app).includes("c1:3:1"));
  await app.waitUntil(() => text(app).includes("c1:4:1"), { timeout: 3000 });

  // Unmounting the last consumer while a retry is pending leaves no timer behind.
  await app.press("id:toggle-pill");
  await app.wait(4500);
  expect(text(app)).toContain("c1:4:0");

  await app.press("id:fail-1");
  await app.press("id:toggle-pill");
  await app.waitUntil(() => text(app).includes("pill:c1-a1|err:"), { timeout: 3500 });
  expect(text(app)).toContain("c1:6:1");
  app.dispose();
});

test("shared research plan sync: a failing focused plan never starves other consumers", async () => {
  const app = await open(HARNESS, { width: 800, height: 600, platform: "macos" });
  await app.press("id:focus-missing");
  await app.press("id:toggle-pill");
  await app.wait(30);
  await app.press("id:toggle-panel");
  await app.press("id:toggle-pill");
  await app.waitUntil(() => text(app).includes("pill:c1-a1|err:plan not found"));
  expect(text(app)).toContain("panel:c1-a1|err:plan not found");
  app.dispose();
});
