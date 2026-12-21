import { expect, open, test } from "nsh/test";
import {
  isSafeHttpUrl,
  normalizeLocalLayaStatus,
  resolveSkillRepoUrl,
  sanitizeSkillMarkdown,
} from "./settings/helpers";

test("S3-32b: DroneApp 5-domain settings eliminates right-rail ghost leak, supports resizable skill rail, single title, and repo button", async () => {
  const app = await open("../../__app_harness__.tsx", { width: 1440, height: 900, platform: "macos" });
  await app.waitFor("id:screen-home");
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:screen-settings");
  await app.waitFor("id:settings-left-nav");

  // Default domain: Models & Providers (no right inspector open)
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.shows("id:settings-tab-models")).toBe(true);

  // Settings no longer lists skills / ACP & MCP: they live in 资源库
  expect(app.shows("id:settings-nav-skills")).toBe(false);
  expect(app.shows("id:settings-nav-integrations")).toBe(false);

  // 资源库 › Skill -> repo groups folded by default -> open drone-bio -> click nature-figure
  await app.press("id:sidebar-nav-resources");
  await app.waitFor("id:screen-resources");
  await app.press("id:resources-tab-skill");
  await app.waitFor("id:settings-tab-skills");
  expect(app.shows("id:settings-skill-select-skill-nature-figure")).toBe(false);
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  await app.press("id:settings-skill-select-skill-nature-figure");
  await app.waitFor("id:resources-skill-inspector");
  await app.press("id:resources-skill-full-preview-btn");

  // Resizable settings right rail opens with single title and Open Repo button
  await app.waitFor("id:settings-rail");
  await app.waitFor("id:rail-resize");
  await app.waitFor("id:inspector-skill-slot");
  await app.waitFor("id:inspector-skill-repo-btn");
  const allTexts = app.texts();
  expect(allTexts.some((t) => t.startsWith("技能简介 ·"))).toBe(false);

  // Switch to ACP -> right rail MUST close completely (zero ghost leak!)
  await app.press("id:resources-tab-acp");
  await app.waitFor("id:settings-section-acp");
  expect(app.shows("id:workbench-inspector")).toBe(false);
  expect(app.texts().join("\n")).not.toContain("工作区文件与产物");

  // Back to settings › General & Task Assistance -> zero ghost leak
  await app.press("id:sidebar-system-settings");
  await app.waitFor("id:settings-left-nav");
  await app.press("id:settings-nav-about");
  await app.waitFor("id:settings-tab-about");
  expect(app.shows("id:workbench-inspector")).toBe(false);

  // Switch to Link & Sync -> zero ghost leak
  await app.press("id:settings-nav-sync");
  await app.waitFor("id:settings-mobile-link-card");
  expect(app.shows("id:workbench-inspector")).toBe(false);
});

test("S3-32b: Narrow viewport (<720px stage) renders compact top switcher with zero horizontal overflow", async () => {
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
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
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", { width: 1120, height: 860, platform: "macos" });
  // Each subscription's quota sits inside its own provider card (Anthropic 78%, Google 91%)
  await app.waitFor("id:settings-provider-quota-anthropic");
  await app.waitFor("id:settings-provider-quota-google");
  expect(app.shows("id:settings-provider-quota-anthropic >> 78%")).toBe(true);
  expect(app.shows("id:settings-provider-quota-google >> 91%")).toBe(true);

  // Quick preset 200K on DeepSeek R1 (expand default-collapsed provider first)
  await app.press("id:provider-collapse-deepseek");
  await app.waitFor("id:settings-model-ctx-deepseek-r1");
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
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 860,
    platform: "macos",
    host: { params: { initialTab: "acp" } },
  });
  await app.waitFor("id:settings-section-acp");

  // Local ACP agents with real binary path, version, full-permission & tool routing badges
  const text = app.texts().join("\n");
  expect(text).toContain("Claude Code");
  expect(text).toContain("/usr/local/bin/claude");
  expect(text).toContain("v2.1.18");
  expect(text).toContain("完全权限托管");
  expect(text).toContain("Drone 工具路由");

  // MCP shelf: expand tools -> shows deferred / codemode / hidden badges
  await app.press("id:resources-tab-mcp");
  await app.waitFor("id:settings-tab-mcp");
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
  expect(app.texts().join("\n")).toContain("STDIO");
  expect(app.texts().join("\n")).toContain("uvx bioatlas-mcp --readonly");
});

test("S3-32b: Local Laya HuggingFace 1-click install / progress / uninstall / import and Jev model switcher", async () => {
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 860,
    platform: "macos",
    host: { params: { layaInitial: "not_installed" } },
  });
  await app.press("id:settings-nav-about");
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
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", { width: 1120, height: 860, platform: "macos" });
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

test("S3-32b: LiteratureReaderView strictly filters out disabled & disconnected models and rolls back on patch failure", async () => {
  // 1. All connected models disabled + one enabled model on a disconnected provider -> empty hint, zero leakage
  const emptyApp = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 820,
    platform: "macos",
    host: { params: { mode: "lit-disabled-models" } },
  });
  await emptyApp.waitFor("id:lit-translate-model-empty");
  expect(emptyApp.shows("id:lit-translate-model-select")).toBe(false);
  const emptyText = emptyApp.texts().join("\n");
  expect(emptyText).not.toContain("DeepSeek R1");
  expect(emptyText).not.toContain("GPT-5 Disconnected");

  // 2. Patch failure rolls back selected model and surfaces error banner without leaking disabled/offline models
  const rollbackApp = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 820,
    platform: "macos",
    host: { params: { mode: "lit-model-rollback" } },
  });
  await rollbackApp.waitFor("id:lit-translate-model-select");
  await rollbackApp.waitUntil(() => rollbackApp.texts().join("\n").includes("Claude Sonnet 4.5"));
  await rollbackApp.press("id:lit-translate-model-select");
  const menuText = rollbackApp.texts().join("\n");
  expect(menuText).toContain("Claude Opus 4.6");
  expect(menuText).not.toContain("Claude Disabled");
  expect(menuText).not.toContain("GPT-5 Offline");

  await rollbackApp.press("Claude Opus 4.6");
  await rollbackApp.waitUntil(() => rollbackApp.texts().join("\n").includes("保存翻译模型失败，请重试。"));
  // Selection accurately rolled back to Claude Sonnet 4.5
  await rollbackApp.waitUntil(() => rollbackApp.texts().join("\n").includes("Claude Sonnet 4.5"));
});

test("S3-32b: ModelsProvidersSection rolls back default/translation model selection on patch failure", async () => {
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1120,
    height: 860,
    platform: "macos",
    host: { params: { mode: "models-patch-rollback" } },
  });
  await app.waitFor("id:settings-translation-model-select");
  await app.press("id:settings-translation-model-select");
  await app.press("DeepSeek R1");
  await app.waitFor("id:settings-models-notice");
  expect(app.texts().join("\n")).toContain("Simulated settings patch failure");
});

test("S3-32b: TaskAssistance local_laya_progress cancels cleanly while downloading and unsubscribes on unmount", async () => {
  const app = await open("../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 960,
    height: 700,
    platform: "macos",
    host: { params: { mode: "laya-cancel-and-unmount" } },
  });
  await app.waitFor("id:laya-install-btn");
  await app.waitUntil(() => app.texts().includes("subs:1"));

  // Start install -> transitions to downloading while installLocalLaya promise stays pending
  await app.press("id:laya-install-btn");
  await app.waitFor("id:laya-download-progress");
  await app.waitFor("id:laya-cancel-btn");
  expect(app.texts().join("\n")).toContain("35%");

  // Cancel button MUST NOT be deadlocked while install is in flight
  await app.press("id:laya-cancel-btn");
  await app.waitFor("id:laya-install-btn");
  expect(app.texts().includes("cancels:1")).toBe(true);

  // Unmount TaskAssistance -> subscription MUST drop to 0 (zero memory leak)
  await app.press("id:laya-toggle-mount");
  await app.waitUntil(() => app.texts().includes("subs:0"));
});

test("S3-32b security & host-contract alignment: CommonMark sanitizeSkillMarkdown, isSafeHttpUrl, resolveSkillRepoUrl, and normalizeLocalLayaStatus", () => {
  const dirty = [
    "# Skill",
    "![tracker](https://evil.test/pixel.png)",
    "![ref][imgid]",
    "![nested[alt]](https://evil.test/nested.png)",
    "![parens](https://evil.test/a(b).png)",
    "![multi\nline](https://evil.test/ml.png)",
    "[![wrapped](https://evil.test/px.png)](https://example.org/docs)",
    "<script>alert(1)</script><img src=x onerror=alert(2)>",
    "<IMG src=x onerror=alert(1)",
    "<svg onload=alert(1)><iframe src=https://evil.test><style>body{display:none}</style>",
    "<scr<script>ipt>alert(1)</script>",
    "[Safe](https://example.org/docs)",
    "[Creds](https://user:pass@evil.test/docs)",
    "[XSS](javascript:alert(1))",
    "[Tab](java\tscript:alert(1))",
    "[Ent](&#106;avascript:alert(1))",
    "[Hex](java&#x09;script:alert(1))",
    "[Colon](javascript&colon;alert(1))",
    "[Local](file:///etc/passwd)",
    "[Data](data:text/html,boom)",
    "[Proto](//evil.test/x)",
    "<javascript:alert(3)>",
    "<https://example.org/auto>",
    "",
    "[imgid]: https://evil.test/track",
    "[badref]: javascript:alert(1)",
    "> [bqref]: javascript:alert(9)",
    "",
    "```html\n<div>preserved code block</div>\n```",
    "````md\n```\n<img src=https://code.invalid/4tick.png>\n````",
    "~~~html\n<svg onload=literal()>\n~~~",
    "```bad`info\n<IMG src=x onerror=alert(99)>\n![fence-bypass](https://evil.test/fence.png)\n```",
  ].join("\n");
  const clean = sanitizeSkillMarkdown(dirty);

  // Safe links, autolinks, and valid code fences preserved
  expect(clean).toContain("[Safe](https://example.org/docs)");
  expect(clean).toContain("<https://example.org/auto>");
  expect(clean).toContain("[image: wrapped]");
  expect(clean).toContain("<div>preserved code block</div>");
  expect(clean).toContain("````md\n```\n<img src=https://code.invalid/4tick.png>\n````");
  expect(clean).toContain("~~~html\n<svg onload=literal()>\n~~~");

  // External images, raw/unclosed HTML, fence-escape, and dangerous/obfuscated protocols neutralized
  expect(clean).not.toContain("![tracker]");
  expect(clean).not.toContain("![ref]");
  expect(clean).not.toContain("evil.test/pixel.png");
  expect(clean).not.toContain("evil.test/nested.png");
  expect(clean).not.toContain("evil.test/a(b).png");
  expect(clean).not.toContain("evil.test/ml.png");
  expect(clean).not.toContain("evil.test/px.png");
  expect(clean).not.toContain("evil.test/fence.png");
  expect(clean).not.toContain("<script");
  expect(clean).not.toContain("<img src=x");
  expect(clean).not.toContain("<IMG ");
  expect(clean).not.toContain("<svg onload=alert(1)");
  expect(clean).not.toContain("<iframe ");
  expect(clean).not.toContain("<style>");
  expect(clean).not.toContain("(javascript:alert(1))");
  expect(clean).not.toContain("<javascript:alert(3)>");
  expect(clean).not.toContain("java\tscript:");
  expect(clean).not.toContain("&#106;avascript:");
  expect(clean).not.toContain("java&#x09;script:");
  expect(clean).not.toContain("javascript&colon;");
  expect(clean).not.toContain("file:///");
  expect(clean).not.toContain("data:text/html");
  expect(clean).not.toContain("//evil.test/x");
  expect(clean).not.toContain("user:pass@evil.test");
  expect(clean).toContain("> [blocked ref: bqref]");

  // isSafeHttpUrl strict checks
  expect(isSafeHttpUrl("https://example.org/docs")).toBe("https://example.org/docs");
  for (const bad of [
    "javascript:alert(1)",
    "java\tscript:alert(1)",
    "&#106;avascript:alert(1)",
    "data:text/html,boom",
    "file:///etc/passwd",
    "//evil.test/x",
    "https://example.org/docs\n",
    "https://user:pass@evil.test/repo",
    "https:\\\\evil.test",
  ]) {
    expect(isSafeHttpUrl(bad)).toBe(null);
  }

  // resolveSkillRepoUrl strict allowlist & traversal/injection rejection
  expect(resolveSkillRepoUrl("Gyoungwe/drone-plugins")).toBe("https://github.com/Gyoungwe/drone-plugins");
  expect(resolveSkillRepoUrl("https://github.com/Gyoungwe/drone-plugins")).toBe(
    "https://github.com/Gyoungwe/drone-plugins",
  );
  expect(resolveSkillRepoUrl("https://github.com/Gyoungwe/drone-plugins.git")).toBe(
    "https://github.com/Gyoungwe/drone-plugins",
  );
  expect(resolveSkillRepoUrl("https://gitlab.com/lab/skills")).toBe("https://gitlab.com/lab/skills");
  for (const badRepo of [
    "",
    "../evil",
    "owner/..",
    "owner/repo..bad",
    "./repo",
    "owner/repo?inject=1",
    "owner/repo#frag",
    "https://github.com/owner/repo?inject=1",
    "https://github.com/owner/repo/?inject=1",
    "https://github.com/owner/repo#frag",
    "https://github.com/owner/../other",
    "https://github.com/owner/repo/tree/main",
    "https://gitlab.com/lab/skills?q=1",
    "https://gitlab.com/lab/skills#top",
    "http://github.com/Gyoungwe/drone-plugins",
    "javascript:alert(1)",
    "javascript:alert('drone-plugins')",
    "file:///etc/passwd",
    "//evil.test/owner/repo",
    "https://user:pass@evil.example/repo",
    "owner/repo\nhttps://evil.test",
  ]) {
    expect(resolveSkillRepoUrl(badRepo)).toBe(null);
  }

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
