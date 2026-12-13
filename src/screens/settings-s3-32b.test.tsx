import { expect, open, test } from "nsh/test";
import {
  normalizeLocalLayaStatus,
  resolveSkillRepoUrl,
  sanitizeSkillMarkdown,
} from "./settings/helpers";

test("S3-32b: DroneApp 5-domain settings eliminates right-rail ghost leak, supports resizable skill rail, single title, and repo button", async () => {
  const app = await open("../../__app_harness__.tsx", { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-nav-settings");
  await app.waitFor("id:screen-settings");
  await app.waitFor("id:settings-left-nav");

  // Default domain: Models & Providers (no right inspector open)
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.shows("id:settings-tab-models")).toBe(true);

  // Switch to Skills & Extensions -> first repo auto-expanded -> click nature-figure
  await app.press("id:settings-nav-skills");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  await app.press("id:settings-skill-select-skill-nature-figure");

  // Resizable settings right rail opens with single title and Open Repo button
  await app.waitFor("id:settings-rail");
  await app.waitFor("id:rail-resize");
  await app.waitFor("id:inspector-skill-slot");
  await app.waitFor("id:inspector-skill-repo-btn");
  const allTexts = app.texts();
  expect(allTexts.some((t) => t.startsWith("技能简介 ·"))).toBe(false);

  // Switch to ACP & MCP -> right rail MUST close completely (zero ghost leak!)
  await app.press("id:settings-nav-integrations");
  await app.waitFor("id:settings-section-acp");
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("工作区文件与产物");

  // Switch to General & Task Assistance -> zero ghost leak
  await app.press("id:settings-nav-fastbrain");
  await app.waitFor("id:settings-tab-fastbrain");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // Switch to Link & Sync -> zero ghost leak
  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-mobile-link-card");
  expect(app.shows("id:workbench-inspector")).toBe(false);
});

test("S3-32b: Narrow viewport (<720px stage) renders compact top switcher with zero horizontal overflow", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", {
    width: 680,
    height: 760,
    platform: "macos",
    host: { params: { stageWidth: 640 } },
  });
  await app.waitFor("id:settings-compact-nav");
  expect(app.shows("id:settings-left-nav")).toBe(false);

  const navBox = app.layout("id:settings-compact-nav")!;
  const syncBtn = app.layout("id:settings-nav-sync")!;
  expect(syncBtn.x + syncBtn.width <= navBox.x + navBox.width + 2).toBe(true);

  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-mobile-link-card");
});

test("S3-32b: Provider logout with confirmation, context window 128K/200K/1M presets, and multi-subscription quota switch", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", { width: 1120, height: 860, platform: "macos" });
  await app.waitFor("id:settings-quota-strip");

  // Switch quota subscription from Anthropic (78%) to Google (91%)
  await app.press("id:settings-quota-switch-1");
  await app.waitUntil(() => app.texts().includes("91%"));

  // Quick preset 200K on DeepSeek R1
  await app.press("id:settings-model-ctx-deepseek-r1");
  await app.waitFor("id:settings-ctx-preset-200k");
  await app.press("id:settings-ctx-preset-200k");
  await app.press("id:settings-model-save-deepseek-r1");
  await app.waitFor("上下文 200K");

  // Sign out DeepSeek with confirmation modal (preserves CLI conversations)
  await app.press("id:settings-logout-deepseek");
  await app.waitFor("id:settings-logout-modal");
  await app.press("确认登出");
  await app.waitFor("id:settings-models-notice");
  expect(app.texts().join("\n")).toContain("本地 CLI 对话已保留");
  await app.waitFor("id:settings-auth-deepseek");
});

test("S3-32b: ACP detection, MCP native modal (HTTPS & stdio + real error surfacing), and structured tool exposures", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", { width: 1120, height: 860, platform: "macos" });
  await app.press("id:settings-nav-integrations");
  await app.waitFor("id:settings-section-acp");

  // Local ACP agents with real binary path, version, full-permission & tool routing badges
  const text = app.texts().join("\n");
  expect(text).toContain("Claude Code");
  expect(text).toContain("/usr/local/bin/claude");
  expect(text).toContain("v2.1.18");
  expect(text).toContain("完全权限托管");
  expect(text).toContain("Drone 工具路由");

  // Expand MCP tools -> shows deferred / codemode / hidden badges
  await app.press("id:settings-mcp-tools-int-mcp-pubmed");
  await app.waitFor("id:settings-mcp-tools-list-int-mcp-pubmed");
  const toolsText = app.texts().join("\n");
  expect(toolsText).toContain("按需调用 (deferred)");
  expect(toolsText).toContain("代码模式 (codemode)");
  expect(toolsText).toContain("已隐藏 (hidden)");

  // Add MCP via native EditorialModal: invalid HTTPS URL surfaces real backend error
  await app.press("id:settings-mcp-add-btn");
  await app.waitFor("id:settings-mcp-modal");
  await app.type("id:settings-mcp-name-input", "BioAtlas MCP");
  await app.type("id:settings-mcp-url-input", "http://insecure.local");
  await app.press("保存");
  await app.waitFor("id:settings-mcp-modal-error");
  expect(app.texts().join("\n")).toContain("https://");

  // Switch to stdio transport and save cleanly
  await app.press("id:settings-mcp-transport-seg >> stdio");
  await app.type("id:settings-mcp-command-input", "uvx");
  await app.type("id:settings-mcp-args-input", "bioatlas-mcp --readonly");
  await app.press("保存");
  await app.waitUntil(() => !app.shows("id:settings-mcp-modal"));
  expect(app.texts().join("\n")).toContain("BioAtlas MCP");
  expect(app.texts().join("\n")).toContain("stdio · uvx bioatlas-mcp --readonly");
});

test("S3-32b: Local Laya HuggingFace 1-click install / progress / uninstall / import and Jev model switcher", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 860,
    platform: "macos",
    host: { params: { layaInitial: "not_installed" } },
  });
  await app.press("id:settings-nav-fastbrain");
  await app.waitFor("id:settings-local-laya-panel");
  await app.waitFor("id:laya-install-btn");

  // 1-click install from HuggingFace -> progresses to ready via local_laya_progress
  await app.press("id:laya-install-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("本地模型已就绪"));
  await app.waitFor("id:laya-uninstall-btn");

  // Test local Laya connection
  await app.press("id:fastbrain-test-btn");
  await app.waitFor("id:fastbrain-test-result");
  expect(app.texts().join("\n")).toContain("12 ms");

  // Uninstall -> returns to not_installed -> import local folder -> ready
  await app.press("id:laya-uninstall-btn");
  await app.waitFor("id:laya-import-btn");
  await app.press("id:laya-import-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("本地模型已就绪"));

  // Switch to Jev mode -> set key -> Jev model selector & test connection
  await app.press("id:assistance-mode >> Jev 密钥");
  await app.waitFor("id:assistance-key");
  await app.type("id:assistance-key", "jev-demo-key-2026");
  await app.submit("id:assistance-key");
  await app.waitFor("id:fastbrain-jev-model-select");
  await app.press("id:fastbrain-jev-model-select");
  await app.press("jev-reason-v1");
  await app.waitUntil(() => app.texts().includes("jev-reason-v1"));
  await app.press("id:fastbrain-test-btn");
  await app.waitFor("id:fastbrain-test-result");
  expect(app.texts().join("\n")).toContain("jev-reason-v1");
});

test("S3-32b: Mobile Link pairing code rotation, device revocation, readonly toggle, and WebDAV credentials/test/sync", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", { width: 1120, height: 860, platform: "macos" });
  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-mobile-link-card");

  const initialCode = app.texts().find((t) => /^\d{3}-\d{3}$/.test(t));
  expect(initialCode).toBe("482-917");

  // Rotate pairing code
  await app.press("id:settings-mobile-rotate-btn");
  await app.waitUntil(() => !app.texts().includes("482-917"));

  // Switch access mode to readonly
  await app.press("id:settings-mobile-access-mode >> 只读模式");

  // Revoke paired device
  await app.waitFor("id:settings-mobile-device-dev-ipad-lab");
  await app.press("id:settings-mobile-revoke-dev-ipad-lab");
  await app.waitUntil(() => !app.shows("id:settings-mobile-device-dev-ipad-lab"));

  // WebDAV credentials + test + sync now
  await app.clear("id:settings-webdav-username-input");
  await app.type("id:settings-webdav-username-input", "lab-sync");
  await app.type("id:settings-webdav-password-input", "secret-pass");
  await app.press("id:settings-webdav-save-btn");
  await app.waitFor("id:settings-webdav-saved-banner");
  await app.press("id:settings-webdav-test-btn");
  await app.waitFor("id:settings-webdav-sync-banner");
  expect(app.texts().join("\n")).toContain("68 ms");
  await app.press("id:settings-webdav-sync-btn");
  await app.waitUntil(() => app.texts().join("\n").includes("双向同步完成"));
});

test("S3-32b: LiteratureReaderView strictly filters out disabled models and never falls back to them", async () => {
  const app = await open("./settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 820,
    platform: "macos",
    host: { params: { mode: "lit-disabled-models" } },
  });
  await app.waitFor("id:lit-translate-model-empty");
  expect(app.shows("id:lit-translate-model-select")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("DeepSeek R1");
});

test("S3-32b security & host-contract alignment: sanitizeSkillMarkdown, resolveSkillRepoUrl, and normalizeLocalLayaStatus", () => {
  const dirty = [
    "# Skill",
    "<script>alert(1)</script><img src=x onerror=alert(2)>",
    "[Safe](https://example.org/docs)",
    "[XSS](javascript:alert(1))",
    "[Local](file:///etc/passwd)",
    "[Data](data:text/html,boom)",
    "<javascript:alert(3)>",
    "```html\n<div>preserved code block</div>\n```",
  ].join("\n");
  const clean = sanitizeSkillMarkdown(dirty);
  expect(clean).toContain("[Safe](https://example.org/docs)");
  expect(clean).toContain("XSS");
  expect(clean).toContain("Local");
  expect(clean).toContain("<div>preserved code block</div>");
  expect(clean).not.toContain("<script");
  expect(clean).not.toContain("onerror");
  expect(clean).not.toContain("javascript:");
  expect(clean).not.toContain("file:///");
  expect(clean).not.toContain("data:text/html");

  expect(resolveSkillRepoUrl("Gyoungwe/drone-plugins")).toBe("https://github.com/Gyoungwe/drone-plugins");
  expect(resolveSkillRepoUrl("https://github.com/Gyoungwe/drone-plugins")).toBe(
    "https://github.com/Gyoungwe/drone-plugins",
  );
  expect(resolveSkillRepoUrl("javascript:alert(1)")).toBe(null);
  expect(resolveSkillRepoUrl("file:///etc/passwd")).toBe(null);
  expect(resolveSkillRepoUrl("https://user:pass@evil.example/repo")).toBe(null);

  const downloading = normalizeLocalLayaStatus({
    installed: false,
    runtimeReady: false,
    platformSupported: true,
    modelId: "drone-laya-zh-en-v1",
    modelSource: "builtin-hf",
    modelDir: null,
    diskBytes: 0,
    state: "installing",
    progress: { stage: "downloading-model", downloadedBytes: 256, totalBytes: 1024, file: "laya.gguf" },
  });
  expect(downloading).toMatchObject({
    installed: false,
    state: "downloading",
    fileName: "laya.gguf",
    percent: 25,
    downloadedBytes: 256,
    totalBytes: 1024,
  });

  const ready = normalizeLocalLayaStatus({
    installed: true,
    runtimeReady: true,
    platformSupported: true,
    modelId: "drone-laya-zh-en-v1",
    modelSource: "custom-local",
    modelDir: "/Users/lab/models/laya",
    diskBytes: 1024,
    state: "ready-idle",
  });
  expect(ready).toMatchObject({
    installed: true,
    state: "ready",
    dir: "/Users/lab/models/laya",
  });
});
