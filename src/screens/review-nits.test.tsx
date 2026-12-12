import { expect, open, test } from "nsh/test";
import { nodeExecutable } from "../client/rust-pipe-driver";
import { createDroneApp } from "../app/use-drone-app";
import { pickerPaths, importLimitMessage } from "./literature/LiteratureScreen";
import { settingsT } from "./settings/strings";
import { language } from "../i18n";

test("native macOS and Node platform names select the approved Homebrew binary", () => {
  for (const platform of ["macos", "darwin"]) expect(nodeExecutable(platform)).toBe("/opt/homebrew/bin/node");
  expect(nodeExecutable()).toBe("/usr/bin/node");
  expect(nodeExecutable("linux")).toBe("/usr/bin/node");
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
  const app = await open("./literature/__v2_harness__.tsx", {width:1280,height:820,platform:"macos"});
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
  const app = createDroneApp({kind:"mock"});
  const rev = app.squadronRevision();
  app.handleModelsChanged([]);
  expect(app.squadronRevision()).toBe(rev + 1);
  const screen = await open("./ops/__v2_harness__.tsx", {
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
  const app = await open("./knowledge/__harness__.tsx", {width:1280,height:820,platform:"macos"});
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
