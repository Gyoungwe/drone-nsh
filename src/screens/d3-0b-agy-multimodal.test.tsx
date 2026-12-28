import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../client";
import { classifyAttachmentKind } from "./conversation/files";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const readPrefixed = (texts: readonly string[], prefix: string): string =>
  texts.find((t) => t.startsWith(prefix))?.slice(prefix.length) ?? "";

test("D3-0b: Antigravity OAuth login & logout refresh both providers and models and auto-enable vision model", async () => {
  const app = await open("../../tests/harnesses/screens/__d3_0b_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "settings-agy" } },
  });

  // Antigravity starts disconnected with a primary Login button
  await app.waitFor("id:settings-provider-group-antigravity");
  await app.waitFor("id:settings-auth-antigravity");

  const providersBefore = readPrefixed(app.texts(), "providers:");
  const modelsBefore = readPrefixed(app.texts(), "models:");

  // Click Login on Antigravity -> refreshes BOTH listProviders() and listModels()
  await app.press("id:settings-auth-antigravity");
  await app.waitFor("id:settings-logout-antigravity");
  await app.waitFor("id:settings-provider-hint-antigravity");

  const afterLoginTexts = app.texts();
  expect(readPrefixed(afterLoginTexts, "auth:")).toBe("1");
  expect(readPrefixed(afterLoginTexts, "providers:")).not.toBe(providersBefore);
  expect(readPrefixed(afterLoginTexts, "models:")).not.toBe(modelsBefore);
  expect(afterLoginTexts.join("\n")).toContain("Antigravity OAuth");
  // Vision model capsule appears immediately after login
  await app.waitFor("id:settings-model-toggle-gemini-3.1-pro");

  const providersAfterLogin = readPrefixed(afterLoginTexts, "providers:");
  const modelsAfterLogin = readPrefixed(afterLoginTexts, "models:");

  // Click Sign out on Antigravity -> confirm -> refreshes BOTH listProviders() and listModels()
  await app.press("id:settings-logout-antigravity");
  await app.waitFor("id:settings-logout-modal");
  await app.press("确认登出");
  await app.waitFor("id:settings-auth-antigravity");

  const afterLogoutTexts = app.texts();
  expect(readPrefixed(afterLogoutTexts, "logout:")).toBe("1");
  expect(readPrefixed(afterLogoutTexts, "providers:")).not.toBe(providersAfterLogin);
  expect(readPrefixed(afterLogoutTexts, "models:")).not.toBe(modelsAfterLogin);
  expect(afterLogoutTexts.join("\n")).toContain("已登出 Antigravity");
});

test("D3-0b: real workspace.pickAttachment replaces demo data, supports cancel no-op and image-only submit passing attachments[]", async () => {
  const app = await open("../../tests/harnesses/screens/__d3_0b_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "conversation-multimodal", pickReturnsNullFirst: true } },
  });

  await app.waitFor("id:conversation-screen");
  await app.press("id:review-later");
  await wait(30);

  // 1st click returns null (user cancelled picker) -> silent no-op, no attachment chip, no error banner
  await app.press("id:composer-attach-btn");
  await wait(30);
  expect(readPrefixed(app.texts(), "pick:")).toBe("1");
  expect(app.shows("id:composer-attachments")).toBe(false);
  expect(app.shows("id:conv-error-banner")).toBe(false);

  // 2nd click returns real PNG screenshot -> 56x56 square image card appears with embedded remove button
  await app.press("id:composer-attach-btn");
  await app.waitFor("id:composer-attachments");
  await app.waitFor("id:attachment-chip-att-real-2");
  expect(app.shows("id:attachment-remove-att-real-2")).toBe(true);
  expect(Math.round(app.layout("id:attachment-chip-att-real-2")?.height ?? 0)).toBe(56);
  // Vision-capable Antigravity model (Gemini 3.1 Pro) -> NO vision warning banner & NO redundant thinking selector
  expect(app.shows("id:composer-vision-warning")).toBe(false);
  expect(app.shows("id:composer-thinking-select")).toBe(false);

  // Image-only send (ZERO text typed in conversation-input!) -> submits cleanly & forwards real attachments[]
  await app.press("id:composer-send-btn");
  await wait(80);
  expect(readPrefixed(app.texts(), "sent:")).toBe("/Users/researcher/Desktop/fig2b-umap-cluster.png");
  expect(app.shows("id:conv-error-banner")).toBe(false);
  expect(app.texts().join("\n")).toContain("已读取所附图片并完成视觉解析");
});

test("D3-0b: pure-text model with image attachment displays vision switch banner and handles backend VISION_UNSUPPORTED", async () => {
  const app = await open("../../tests/harnesses/screens/__d3_0b_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { mode: "conversation-vision-hint" } },
  });

  await app.waitFor("id:conversation-screen");
  await app.press("id:review-later");
  await wait(30);

  // DeepSeek R1 (supportsVision: false, non-Antigravity) -> vision warning banner AND thinking selector visible
  await app.waitFor("id:composer-vision-warning");
  expect(app.shows("id:composer-thinking-select")).toBe(true);
  const warningText = app.texts().join("\n");
  expect(warningText).toContain("当前模型不支持图片识别");
  expect(warningText).toContain("Antigravity Gemini / Claude / GPT-5");

  // Sending anyway hits backend VISION_UNSUPPORTED -> shows clear Chinese hint & preserves image attachment
  await app.press("id:composer-send-btn");
  await app.waitFor("id:conv-error-banner");
  expect(app.texts().join("\n")).toContain("当前模型不支持图片识别");
  expect(app.shows("id:attachment-chip-att-umap-png")).toBe(true);
});

test("D3-0b: classifyAttachmentKind and RustPipeDriver JSON-RPC bindings forward OAuth, pickAttachment, and sessions.send attachments[]", async () => {
  expect(classifyAttachmentKind("panel.PNG")).toBe("image");
  expect(classifyAttachmentKind("figure.webp")).toBe("image");
  expect(classifyAttachmentKind("markers.tsv")).toBe("table");
  expect(classifyAttachmentKind("run_scvi.py")).toBe("code");
  expect(classifyAttachmentKind("notes.pdf")).toBe("file");

  const sentFrames: Array<{ type: string; id?: string; method?: string; args?: unknown[] }> = [];
  let emitLine: ((line: string) => void) | null = null;

  const pipe: PipeTransport = {
    listen(onLine) {
      emitLine = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim()) as { type: string; id?: string; method?: string; args?: unknown[] };
      sentFrames.push(frame);
      if (frame.type === "hello") {
        emitLine?.(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 4242 }));
      } else if (frame.type === "invoke" && frame.id) {
        emitLine?.(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true, messageId: "m-1" } }));
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => pipe });
  await driver.connect();

  await driver.settings.authorizeProvider!("antigravity", "oauth");
  await driver.settings.logoutProvider!("antigravity");
  await driver.workspace.pickAttachment!();
  await driver.workspace.pickAttachment!("/tmp/preselected.docx");
  await driver.sessions.send("s-1", "请分析所附图片", ["/tmp/fig.png"], { modelRef: "antigravity/gemini-3.1-pro" });
  await driver.sessions.send("s-1", "纯文本提问", [], { modelRef: "antigravity/gemini-3.1-pro" });

  const invokes = sentFrames.filter((f) => f.type === "invoke");
  expect(invokes.map((f) => f.method)).toEqual([
    "settings.authorizeProvider",
    "settings.logoutProvider",
    "workspace.pickAttachment",
    "workspace.pickAttachment",
    "sessions.send",
    "sessions.send",
  ]);
  expect(invokes[0]!.args).toEqual(["antigravity", "oauth"]);
  expect(invokes[1]!.args).toEqual(["antigravity"]);
  expect(invokes[2]!.args).toEqual([]);
  expect(invokes[3]!.args).toEqual(["/tmp/preselected.docx"]);
  expect(invokes[4]!.args).toEqual([
    "s-1",
    "请分析所附图片",
    ["/tmp/fig.png"],
    { modelRef: "antigravity/gemini-3.1-pro" },
  ]);
  expect(invokes[5]!.args).toEqual([
    "s-1",
    "纯文本提问",
    [],
    { modelRef: "antigravity/gemini-3.1-pro" },
  ]);

  driver.disconnect();
});
