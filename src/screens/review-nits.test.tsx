import { mockAppConfig } from "../../tests/mocks";
import { expect, open, test } from "nsh/test";
import { RustPipeDriver } from "../client/rust-pipe-driver";
import { createDroneApp } from "../app/use-drone-app";
import type { MockDroneClient } from "../../tests/mocks";
import { pickerPaths, importLimitMessage } from "./literature/LiteratureScreen";
import { settingsT } from "./settings/strings";
import { language } from "../i18n";

test("the pipe factory receives no launch options", async () => {
  let count = -1;
  let hello = "";
  const config = {
    kind: "rust-pipe" as const, args: ["extra"], env: { EXTRA: "unused" },
    pipeFactory(...values: unknown[]) {
      count = values.length;
      return { listen() {}, write(line: string) { hello = line; }, close() {} };
    },
  };
  const driver = new RustPipeDriver(config);
  const pending = driver.connect().catch(() => {});
  driver.disconnect();
  await pending;
  expect(count).toBe(0);
  expect(JSON.parse(hello).type).toBe("hello");
  expect(hello.includes("extra")).toBe(false);
  expect(hello.includes("unused")).toBe(false);
});

test("project trust is actionable before a conversation exists and clears on denial", async () => {
  const app = createDroneApp(mockAppConfig());
  try {
    await Promise.resolve();
    const client = app.client() as MockDroneClient;
    const request = {
      requestId: "trust-1", sessionId: "", action: "project_trust",
      subject: "/project", risk: "high" as const,
    };
    client.emitDemoEvent({type:"permission_request", request:{...request, action:"tool", sessionId:"s1"}});
    expect(app.trustRequests().length).toBe(0);
    client.emitDemoEvent({type:"permission_request", request});
    expect(app.trustRequests()[0]?.subject).toBe("/project");
    await client.ops.approveAction(request.requestId, "deny");
    expect(app.trustRequests().length).toBe(0);
  } finally {
    app.dispose();
  }
});

test("picker accepts cancellation and absolute paths only", () => {
  expect(pickerPaths("[]")).toEqual([]);
  expect(pickerPaths('["/a.pdf"]')).toEqual(["/a.pdf"]);
  for (const json of ["null", "{}", '"path"', '[1]', '["/a", null]', '[""]', '["../foo"]', '["/a\\u0000"]']) {
    let rejected = false;
    try { pickerPaths(json); } catch { rejected = true; }
    expect(rejected).toBe(true);
  }
});

test("import keeps over-limit errors in the dialog and Escape closes it", async () => {
  const app = await open("../../tests/harnesses/screens/literature/__v2_harness__.tsx", {width:1280,height:820,platform:"macos"});
  await app.press("id:lit-import-open-btn");
  await app.dropFiles("id:lit-pick-pdf", Array.from({length:257}, (_,i) => "file:///papers/"+i+".pdf"));
  expect(app.texts().join(" ")).toContain("256 个 PDF");
  expect(app.accessibility("id:lit-import-error")?.role).toBe("alert");
  await app.type("id:lit-import-query-input", "/papers/a.pdf");
  await app.type("id:lit-import-category-input", "a".repeat(129));
  await app.press("id:lit-import-submit-btn");
  expect(app.texts().join(" ")).toContain("128 个字符");
  expect(importLimitMessage("IMPORT_BYTES_LIMIT", false)).toContain("256 MiB");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:lit-import-modal"));
});

test("model updates invalidate the mounted squadron without navigating", async () => {
  const app = createDroneApp(mockAppConfig());
  const rev = app.squadronRevision();
  app.handleModelsChanged([]);
  expect(app.squadronRevision()).toBe(rev + 1);
  const screen = await open("../../tests/harnesses/screens/ops/__v2_harness__.tsx", {
    width: 1280, height: 820, platform: "macos", host: { params: { modelService: "refresh" } },
  });
  await screen.waitFor("id:bot-model-select");
  expect(screen.shows("id:bot-model-note")).toBe(false);
  await screen.host.send("disable_model", null);
  await screen.waitFor("id:bot-model-note");
  expect(screen.texts().join(" ")).toContain("原先使用的模型已取消勾选");
});

test("provider action uses the current locale", () => {
  const old = language();
  try {
    language.set("en");
    expect(settingsT("providerApiKey")).toBe("API key");
    language.set("zh");
    expect(settingsT("providerApiKey")).toBe("设置密钥");
  } finally { language.set(old); }
});

test("dialog gives its close button focus and restores the opener on Escape", async () => {
  const app = await open("../../tests/harnesses/screens/knowledge/__harness__.tsx", {width:1280,height:820,platform:"macos"});
  await app.waitFor("id:knowledge-new-note-btn");
  await app.press("id:knowledge-new-note-btn");
  await app.waitFor("id:knowledge-create-note-modal");
  await app.wait(350);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows("id:knowledge-create-note-modal"));
  await app.wait(350);
  await app.keyboard.press("space");
  await app.wait(350);
  expect(app.shows("id:knowledge-create-note-modal")).toBe(true);
  await app.wait(350);
  await app.keyboard.press("space");
  await app.wait(350);
  expect(app.shows("id:knowledge-create-note-modal")).toBe(false);
});
