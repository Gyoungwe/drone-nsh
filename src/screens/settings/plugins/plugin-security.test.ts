import { expect, test } from "nsh/test";
import type { PluginPreviewResult } from "../../../client/protocol.generated";
import { mockHubData } from "../../../../tests/fixtures/plugins/demo-hub-data";
import { createImportModalController, createSkillDocController } from "./plugin-modal-controllers";
import {
  formatSafeDriftDiff,
  MAX_SKILL_DOC_CHARS,
  parseSafeHttpsUrl,
  sanitizePluginError,
  sanitizeSkillDocText,
  validateGithubPluginSource,
  validateLocalPluginDir,
  validateSubPackagePath,
} from "./plugin-security";
import { copy } from "./strings-plugins";
import { usePluginHubState } from "./use-plugin-hub-state";

test("parseSafeHttpsUrl strictly enforces canonical https: URLs and rejects unsafe schemes", () => {
  expect(parseSafeHttpsUrl("https://account.ncbi.nlm.nih.gov/settings/")).toBe("https://account.ncbi.nlm.nih.gov/settings/");
  expect(parseSafeHttpsUrl("  https://example.org/oauth?code=1  ")).toBe("https://example.org/oauth?code=1");
  expect(parseSafeHttpsUrl("http://example.org/oauth")).toBe(null);
  expect(parseSafeHttpsUrl("javascript:alert(1)")).toBe(null);
  expect(parseSafeHttpsUrl("file:///etc/passwd")).toBe(null);
  expect(parseSafeHttpsUrl("data:text/html,<script>alert(1)</script>")).toBe(null);
  expect(parseSafeHttpsUrl("//evil.example/oauth")).toBe(null);
  expect(parseSafeHttpsUrl("https://")).toBe(null);
  expect(parseSafeHttpsUrl("https://user:pass@example.org/oauth")).toBe(null);
  expect(parseSafeHttpsUrl("https://example.org/\x00evil")).toBe(null);
  expect(parseSafeHttpsUrl("https://example.org/a b")).toBe(null);
});

test("validateGithubPluginSource normalizes owner/repo to HTTPS GitHub URL and rejects URL/flag/scheme injection", () => {
  expect(validateGithubPluginSource("google-deepmind/science-skills")).toBe("https://github.com/google-deepmind/science-skills");
  expect(validateGithubPluginSource("google-deepmind/science-skills.git")).toBe("https://github.com/google-deepmind/science-skills");
  expect(validateGithubPluginSource("https://GITHUB.COM/Owner/Repo.GIT")).toBe("https://github.com/Owner/Repo");
  expect(validateGithubPluginSource("https://github.com/google-deepmind/science-skills")).toBe("https://github.com/google-deepmind/science-skills");
  expect(validateGithubPluginSource("https://github.com/google-deepmind/science-skills.git")).toBe("https://github.com/google-deepmind/science-skills");
  expect(validateGithubPluginSource("http://github.com/google-deepmind/science-skills")).toBe(null);
  expect(validateGithubPluginSource("https://github.com/owner//repo")).toBe(null);
  expect(validateGithubPluginSource("https://github.com/owner/repo///")).toBe(null);
  expect(validateGithubPluginSource("https://github.com/owner/a/../repo")).toBe(null);
  expect(validateGithubPluginSource("owner/-repo")).toBe(null);
  expect(validateGithubPluginSource("owner@evil/repo")).toBe(null);
  expect(validateGithubPluginSource("javascript:alert(1)")).toBe(null);
  expect(validateGithubPluginSource("file:///tmp/repo")).toBe(null);
  expect(validateGithubPluginSource("https://evil.example/a/b")).toBe(null);
  expect(validateGithubPluginSource("https://github.com/a/b?evil=1")).toBe(null);
  expect(validateGithubPluginSource("https://github.com/a/b#frag")).toBe(null);
  expect(validateGithubPluginSource("https://user@github.com/a/b")).toBe(null);
  expect(validateGithubPluginSource("-c core.sshCommand=evil")).toBe(null);
  expect(validateGithubPluginSource("owner/repo\n--upload-pack=evil")).toBe(null);
  expect(validateGithubPluginSource("owner/..")).toBe(null);
});

test("validateSubPackagePath and validateLocalPluginDir reject traversal, null bytes, control chars, and URI schemes", () => {
  expect(validateSubPackagePath("")).toEqual({ ok: true, value: undefined });
  expect(validateSubPackagePath("plugins/scientific-literature")).toEqual({ ok: true, value: "plugins/scientific-literature" });
  expect(validateSubPackagePath("../etc/passwd")).toEqual({ ok: false });
  expect(validateSubPackagePath("/etc/passwd")).toEqual({ ok: false });
  expect(validateSubPackagePath("a\\b")).toEqual({ ok: false });
  expect(validateSubPackagePath("-flag")).toEqual({ ok: false });
  expect(validateSubPackagePath("bad\x00seg")).toEqual({ ok: false });

  expect(validateLocalPluginDir("/Users/alice/plugins/literature")).toBe("/Users/alice/plugins/literature");
  expect(validateLocalPluginDir("~/plugins/literature")).toBe("~/plugins/literature");
  expect(validateLocalPluginDir("C:\\plugins\\literature")).toBe("C:\\plugins\\literature");
  expect(validateLocalPluginDir("")).toBe(null);
  expect(validateLocalPluginDir("/tmp/a\x00b")).toBe(null);
  expect(validateLocalPluginDir("/tmp/a\nb")).toBe(null);
  expect(validateLocalPluginDir("/tmp/../etc/passwd")).toBe(null);
  expect(validateLocalPluginDir("file:///Users/alice/plugins")).toBe(null);
  expect(validateLocalPluginDir("javascript:alert(1)")).toBe(null);
  expect(validateLocalPluginDir("-flag")).toBe(null);
});

test("sanitizePluginError strips stack frames, ANSI/control chars, and secrets", () => {
  const err = new Error("\x1b[31mAuth failed for sk-supersecret12345 token=abc999\x00\n    at internal.ts:42:5");
  const clean = sanitizePluginError(err, "Fallback", ["my-raw-secret-99"]);
  expect(clean.includes("sk-supersecret12345")).toBe(false);
  expect(clean.includes("abc999")).toBe(false);
  expect(clean.includes("internal.ts")).toBe(false);
  expect(clean.includes("\x1b")).toBe(false);
  expect(clean.includes("\x00")).toBe(false);

  const echoed = sanitizePluginError(new Error("Rejected key my-raw-secret-99"), "Fallback", ["my-raw-secret-99"]);
  expect(echoed).toBe("Rejected key [REDACTED]");
});

test("formatSafeDriftDiff tolerates missing/partial fields and sanitizeSkillDocText enforces plain text bounds", () => {
  const partial = { addedDomains: ["api.new.org\x1b[31m"], removedDomains: undefined } as never;
  expect(formatSafeDriftDiff(partial, { addedDomains: "新增域名", removedDomains: "移除域名" })).toBe("新增域名: api.new.org");
  expect(formatSafeDriftDiff(null, { addedDomains: "新增域名", removedDomains: "移除域名" })).toBe("");

  expect(sanitizeSkillDocText("   \n\t  ")).toEqual({ text: "", truncated: false });
  const cleanDoc = sanitizeSkillDocText("# Title\r\n\x1b[32mBody\x00");
  expect(cleanDoc).toEqual({ text: "# Title\nBody", truncated: false });
  const hugeDoc = sanitizeSkillDocText("x".repeat(MAX_SKILL_DOC_CHARS + 500));
  expect(hugeDoc.truncated).toBe(true);
  expect(hugeDoc.text.length).toBeLessThan(MAX_SKILL_DOC_CHARS + 32);
});

test("account label placeholder copy is tightened to prevent truncation in 200-212pt inputs", () => {
  expect(copy("accountLabelPlaceholder")).toBe("账号标签（如课题组）");
});

test("ImportPluginModal controller enforces double-submit locks, clears stale digest on edit, and discards late preview responses", async () => {
  let previewCalls = 0;
  let installCalls = 0;
  let resolvePreview1!: (res: PluginPreviewResult) => void;
  let resolveInstall1!: (res: { readonly installId: string; readonly pluginKey: string }) => void;
  const makePreview = (digest: string): PluginPreviewResult => ({
    previewDigest: digest,
    sourceKind: "github",
    sourceKey: "google-deepmind/science-skills",
    pluginKey: "github:science-skills",
    name: ["科研包", "Science Pack"],
    version: "1.0.0",
    license: "Apache-2.0",
    blocked: false,
    domains: ["eutils.ncbi.nlm.nih.gov"],
    executableFiles: [],
    writePermissions: [],
    risks: [],
    prompts: [],
    commands: [],
    skillIds: ["pubmed_database"],
    mcpServerIds: [],
    viewIds: [],
  });

  const base = mockHubData();
  let curProject = "/proj/a";
  const hub = usePluginHubState("discover", {
    ...base,
    previewImport: () => {
      previewCalls++;
      if (previewCalls === 1) return new Promise((r) => { resolvePreview1 = r; });
      return Promise.resolve(makePreview("digest-fresh"));
    },
    installImport: () => {
      installCalls++;
      return new Promise((r) => { resolveInstall1 = r; });
    },
  }, { activeProjectKey: () => curProject });

  hub.menu.set("add");
  hub.importMode.set("github");

  const ctrl = createImportModalController(hub, {
    invalidGithubSource: () => "invalid-gh",
    invalidSubPackage: () => "invalid-sub",
    invalidLocalPath: () => "invalid-local",
    importUnavailable: () => "unavail",
    previewStaleError: () => "stale",
    previewFailed: () => "preview-fail",
    installFailed: () => "install-fail",
  });

  // 1) Concurrent double-click on preview only sends 1 RPC; editing source mid-flight discards late response.
  ctrl.setSource("https://github.com/google-deepmind/science-skills");
  const p1 = ctrl.fetchPreview();
  const p2 = ctrl.fetchPreview();
  expect(previewCalls).toBe(1);
  ctrl.setSource("google-deepmind/other-repo");
  resolvePreview1(makePreview("digest-stale"));
  await Promise.all([p1, p2]);
  expect(ctrl.preview()).toBe(null);

  // 2) Fresh preview binds digest; switching project makes confirmInstall reject stale digest.
  await ctrl.fetchPreview();
  expect(ctrl.preview()?.previewDigest).toBe("digest-fresh");
  curProject = "/proj/b";
  await ctrl.confirmInstall();
  expect(installCalls).toBe(0);
  expect(ctrl.preview()).toBe(null);
  expect(ctrl.errMsg()).toBe("stale");

  // 3) Concurrent double-click on install only sends 1 RPC even if resetForm is called mid-flight.
  await ctrl.fetchPreview();
  const i1 = ctrl.confirmInstall();
  ctrl.resetForm();
  const i2 = ctrl.confirmInstall();
  expect(installCalls).toBe(1);
  resolveInstall1({ installId: "inst-1", pluginKey: "literature" });
  await Promise.all([i1, i2]);
  expect(ctrl.busy()).toBe(null);
});

test("ImportPluginModal controller blocks SCIENCE_SKILLS_OFFLINE preview and refuses install without sticking busy", async () => {
  let installCalls = 0;
  const base = mockHubData();
  const hub = usePluginHubState("discover", {
    ...base,
    previewImport: async () => ({
      previewDigest: "dig-off",
      sourceKind: "github",
      sourceKey: "google-deepmind/science-skills",
      pluginKey: "github:science-skills",
      name: ["科研包", "Science Pack"],
      version: "1.0.0",
      license: "Apache-2.0",
      blocked: false,
      domains: [],
      executableFiles: [],
      writePermissions: [],
      risks: [{ severity: "warn", code: "SCIENCE_SKILLS_OFFLINE", message: "offline" }],
      prompts: [],
      commands: [],
      skillIds: [],
      mcpServerIds: [],
      viewIds: [],
    }),
    installImport: async () => {
      installCalls++;
      return { installId: "x", pluginKey: "y" };
    },
  }, { activeProjectKey: () => "/proj/a" });

  hub.menu.set("add");
  hub.importMode.set("github");
  const ctrl = createImportModalController(hub, {
    invalidGithubSource: () => "invalid-gh",
    invalidSubPackage: () => "invalid-sub",
    invalidLocalPath: () => "invalid-local",
    importUnavailable: () => "unavail",
    previewStaleError: () => "stale",
    previewFailed: () => "preview-fail",
    installFailed: () => "install-fail",
    offlineBlocked: () => "offline-blocked",
  });
  ctrl.setSource("google-deepmind/science-skills");
  await ctrl.fetchPreview();
  expect(ctrl.preview()?.blocked).toBe(true);
  expect(ctrl.errMsg()).toBe("offline-blocked");
  await ctrl.confirmInstall();
  expect(installCalls).toBe(0);
  expect(ctrl.busy()).toBe(null);
});

test("SKILL.md modal controller discards late out-of-order responses after switching skill or closing", async () => {
  let resolveA!: (v: string | null) => void;
  let resolveB!: (v: string | null) => void;
  let packId = "literature";
  let onSkillsTab = true;
  const ctrl = createSkillDocController({
    getPackId: () => packId,
    isSkillsTab: () => onSkillsTab,
    readSkillDoc: (_pack, skill) => new Promise((r) => {
      if (skill === "skill-a") resolveA = r;
      else resolveB = r;
    }),
    emptyLabel: () => "empty",
    errorLabel: () => "error",
  });

  const pA = ctrl.open("skill-a");
  const pB = ctrl.open("skill-b");
  resolveB("# Skill B\x1b[31m");
  await pB;
  expect(ctrl.modal()?.skillId).toBe("skill-b");
  expect(ctrl.modal()?.content).toBe("# Skill B");

  // Late response for skill-a must NOT overwrite skill-b.
  resolveA("# Stale Skill A");
  await pA;
  expect(ctrl.modal()?.skillId).toBe("skill-b");
  expect(ctrl.modal()?.content).toBe("# Skill B");

  // Closing modal discards any in-flight load and prevents resurrection.
  const pA2 = ctrl.open("skill-a");
  ctrl.close();
  expect(ctrl.modal()).toBe(null);
  resolveA("# Revived?");
  await pA2;
  expect(ctrl.modal()).toBe(null);

  // Switching pack/tab also discards late response.
  const pB2 = ctrl.open("skill-b");
  packId = "genomics";
  onSkillsTab = false;
  resolveB("# Wrong pack");
  await pB2;
  expect(ctrl.modal()?.loading).toBe(true);
});
