import { createMockFixtureDriver } from "../../../tests/mocks";
import { expect, open, test } from "nsh/test";
import { createDroneClient, RustPipeDriver, type PipeTransport } from "../../client";
import { formatBytesCompact } from "./SkillCatalogModal";

test("C1c-skill-catalog: mock-driver & RustPipeDriver align with browse/install/remove RPC contract", async () => {
  expect(formatBytesCompact(0)).toBe("0 B");
  expect(formatBytesCompact(512)).toBe("512 B");
  expect(formatBytesCompact(18_840)).toBe("18.4 KB");
  expect(formatBytesCompact(2 * 1024 * 1024)).toBe("2.00 MB");

  const mock = createMockFixtureDriver();

  // 1. Browse all 5 preset sources
  const kDense = await mock.settings.browseSkillCatalog!({ source: "k-dense-scientific" });
  expect(kDense.sources.length).toBe(5);
  expect(kDense.activeSource).toBe("k-dense-scientific");
  expect(kDense.items.some((i) => i.slug === "bulk-rnaseq" && i.hasScripts && i.license === "MIT")).toBe(true);

  const lifeSci = await mock.settings.browseSkillCatalog!({ source: "anthropic-life-sciences" });
  expect(lifeSci.items.some((i) => i.slug === "binder-gauntlet")).toBe(true);
  expect(lifeSci.items.some((i) => i.slug === "scientific-problem-selection")).toBe(true);

  const anthropic = await mock.settings.browseSkillCatalog!({ source: "anthropic-skills" });
  expect(anthropic.items.some((i) => i.slug === "docx")).toBe(true);

  const openai = await mock.settings.browseSkillCatalog!({ source: "openai-skills" });
  expect(openai.items.some((i) => i.slug === "data-analysis")).toBe(true);

  const piPkgs = await mock.settings.browseSkillCatalog!({ source: "pi-packages" });
  expect(piPkgs.items.some((i) => i.slug === "pi-research-pack")).toBe(true);

  // Keyword filter
  const filtered = await mock.settings.browseSkillCatalog!({ source: "k-dense-scientific", query: "anndata" });
  expect(filtered.items.map((i) => i.slug)).toEqual(["anndata"]);

  // 2. Preview with scriptsReview
  const preview = await mock.settings.installSkill!({
    source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
    slug: "bulk-rnaseq",
    scope: "global",
    previewOnly: true,
  });
  expect(preview.ok).toBe(true);
  expect(preview.previewOnly).toBe(true);
  expect(preview.blocked).toBe(false);
  expect(preview.hasScripts).toBe(true);
  expect(preview.requiresScriptApproval).toBe(true);
  expect(preview.scriptsReview[0]?.relativePath).toBe("scripts/deseq2.R");
  expect(preview.scriptsReview[0]?.previewLines.length).toBeGreaterThan(0);

  // Preview with skippedUnsupported
  const binderPreview = await mock.settings.installSkill!({
    source: "anthropics/life-sciences@binder-gauntlet",
    slug: "binder-gauntlet",
    previewOnly: true,
  });
  expect(binderPreview.skippedUnsupported).toEqual(["hooks"]);

  // Preview & install blocked for malicious sample
  const maliciousPreview = await mock.settings.installSkill!({
    source: "evil/repo@bidi-inject",
    previewOnly: true,
  });
  expect(maliciousPreview.ok).toBe(false);
  expect(maliciousPreview.blocked).toBe(true);
  expect(maliciousPreview.securityFindings.some((f) => f.severity === "block")).toBe(true);

  const maliciousInstall = await mock.settings.installSkill!({
    source: "evil/repo@bidi-inject",
    previewOnly: false,
  });
  expect(maliciousInstall.ok).toBe(false);
  expect(maliciousInstall.blocked).toBe(true);
  expect(maliciousInstall.installedSkill).toBeNull();

  // 3. Confirm install updates listSkills & browseSkillCatalog
  const installed = await mock.settings.installSkill!({
    source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
    slug: "bulk-rnaseq",
    scope: "global",
    previewOnly: false,
  });
  expect(installed.ok).toBe(true);
  expect(installed.installedSkill?.name).toBe("bulk-rnaseq");
  expect(installed.installedSkill?.source).toBe("user");

  const skillsAfterInstall = await mock.settings.listSkills();
  expect(skillsAfterInstall.some((s) => s.name === "bulk-rnaseq")).toBe(true);

  const browseAfterInstall = await mock.settings.browseSkillCatalog!({ source: "k-dense-scientific" });
  expect(browseAfterInstall.items.find((i) => i.slug === "bulk-rnaseq")?.installed).toBe(true);

  // 4. Remove non-builtin succeeds; builtin fails closed
  const removed = await mock.settings.removeSkill!({ id: installed.installedSkill!.id });
  expect(removed.ok).toBe(true);
  expect((await mock.settings.listSkills()).some((s) => s.name === "bulk-rnaseq")).toBe(false);

  let builtinError = "";
  try {
    await mock.settings.removeSkill!({ id: "skill-nature-figure" });
  } catch (err) {
    builtinError = err instanceof Error ? err.message : String(err);
  }
  expect(builtinError).toContain("不可卸载");

  // 5. RustPipeDriver wire frames match exact C1b host RPC method names & args
  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) {
      onLineFn = onLine;
    },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 42 })),
        );
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() =>
          onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })),
        );
      }
    },
    close() {},
  };

  const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fakePipe });
  await driver.connect();
  await driver.settings.browseSkillCatalog!({ source: "k-dense-scientific", query: "rna" });
  await driver.settings.installSkill!({
    source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
    slug: "bulk-rnaseq",
    scope: "project",
    projectCwd: "/Users/scientist/lab-project",
    previewOnly: true,
  });
  await driver.settings.removeSkill!({ id: "skill-bulk-rnaseq" });
  driver.disconnect();

  expect(sentFrames).toEqual([
    { method: "settings.browseSkillCatalog", args: [{ source: "k-dense-scientific", query: "rna" }] },
    {
      method: "settings.installSkill",
      args: [
        {
          source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
          slug: "bulk-rnaseq",
          scope: "project",
          projectCwd: "/Users/scientist/lab-project",
          previewOnly: true,
        },
      ],
    },
    { method: "settings.removeSkill", args: [{ id: "skill-bulk-rnaseq" }] },
  ]);
});

test("C1c-skill-catalog UI: 5-source browse, scriptsReview preview, blocked disable, install & uninstall confirm", async () => {
  const app = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1440,
    height: 900,
    platform: "macos",
    host: { params: { initialTab: "skills" } },
  });

  await app.waitFor("id:settings-tab-skills");
  await app.waitFor("id:settings-skills-discover-btn");

  // Repo groups start folded; open one to reach its skills. Builtin skill has NO uninstall button
  expect(app.shows("id:settings-skill-select-skill-nature-figure")).toBe(false);
  await app.press("id:settings-repo-toggle-drone-bio/bio-skills");
  await app.waitFor("id:settings-skill-select-skill-nature-figure");
  expect(app.shows("id:settings-skill-remove-skill-nature-figure")).toBe(false);

  // Non-builtin skill (scvi-batch-qc) HAS uninstall button in the right inspector
  await app.press("id:settings-repo-toggle-Gyoungwe/drone-plugins");
  await app.waitFor("id:settings-skill-select-skill-drone-scvi-qc");
  await app.press("id:settings-skill-select-skill-drone-scvi-qc");
  await app.waitFor("id:settings-skill-remove-skill-drone-scvi-qc");

  // Open Discover Scientific Skills modal
  await app.press("id:settings-skills-discover-btn");
  await app.waitFor("id:skill-catalog-modal");
  await app.waitFor("id:skill-catalog-card-bulk-rnaseq");
  await app.waitFor("id:skill-catalog-scripts-badge-bulk-rnaseq");

  // Verify 5 sources + custom repo capsules
  expect(app.shows("id:skill-catalog-source-k-dense-scientific")).toBe(true);
  expect(app.shows("id:skill-catalog-source-anthropic-life-sciences")).toBe(true);
  expect(app.shows("id:skill-catalog-source-anthropic-skills")).toBe(true);
  expect(app.shows("id:skill-catalog-source-openai-skills")).toBe(true);
  expect(app.shows("id:skill-catalog-source-pi-packages")).toBe(true);
  expect(app.shows("id:skill-catalog-source-custom")).toBe(true);

  // Keyword filter in K-Dense
  await app.type("id:skill-catalog-search-input", "anndata");
  await app.waitFor("id:skill-catalog-card-anndata");
  expect(app.shows("id:skill-catalog-card-bulk-rnaseq")).toBe(false);
  await app.press("id:skill-catalog-search-clear");
  await app.waitFor("id:skill-catalog-card-bulk-rnaseq");

  // Switch to Anthropic Life Sciences -> preview binder-gauntlet (skippedUnsupported: hooks)
  await app.press("id:skill-catalog-source-anthropic-life-sciences");
  await app.waitFor("id:skill-catalog-card-binder-gauntlet");
  await app.press("id:skill-catalog-preview-btn-binder-gauntlet");
  await app.waitFor("id:skill-install-preview-step");
  await app.waitFor("id:skill-preview-skipped-unsupported");
  expect(app.texts().join("\n")).toContain("hooks");
  await app.press("id:skill-preview-back-btn");
  await app.waitFor("id:skill-catalog-browse-step");

  // Switch to Custom Repo -> test malicious sample blocked & confirm install disabled
  await app.press("id:skill-catalog-source-custom");
  await app.waitFor("id:skill-catalog-custom-panel");
  await app.type("id:skill-catalog-custom-input", "untrusted/demo@bidi-inject");
  await app.press("id:skill-catalog-custom-preview-btn");
  await app.waitFor("id:skill-preview-security-blocked");
  // Confirm install button MUST be disabled when security scan blocks installation
  let disabledPressErr = "";
  try {
    await app.press("id:skill-preview-confirm-install-btn");
  } catch (err) {
    disabledPressErr = err instanceof Error ? err.message : String(err);
  }
  expect(disabledPressErr).toContain("disabled");
  expect(app.shows("id:skill-preview-security-blocked")).toBe(true);
  await app.press("id:skill-preview-back-btn");

  // Switch back to K-Dense -> preview bulk-rnaseq (scripts/deseq2.R) -> confirm install
  await app.press("id:skill-catalog-source-k-dense-scientific");
  await app.waitFor("id:skill-catalog-card-bulk-rnaseq");
  await app.press("id:skill-catalog-preview-btn-bulk-rnaseq");
  await app.waitFor("id:skill-install-preview-step");
  await app.waitFor("id:skill-preview-sha");
  await app.waitFor("id:skill-preview-security-passed");
  await app.waitFor("id:skill-preview-scripts-review");
  await app.waitFor("id:skill-preview-script-file-scripts/deseq2.R");
  const previewText = app.texts().join("\n");
  expect(previewText).toContain("SHA 9f3c2a1b");
  expect(previewText).toContain("不豁免弹窗");
  expect(previewText).toContain("DESeqDataSetFromMatrix");

  // Confirm install -> updates listSkills & shows success notice
  await app.press("id:skill-preview-confirm-install-btn");
  await app.waitFor("id:settings-skills-notice");
  await app.waitFor("id:settings-skill-select-skill-bulk-rnaseq");
  await app.press("id:settings-skill-select-skill-bulk-rnaseq");
  await app.waitFor("id:settings-skill-remove-skill-bulk-rnaseq");

  // Uninstall non-builtin skill with secondary confirmation modal
  await app.press("id:settings-skill-select-skill-drone-scvi-qc");
  await app.waitFor("id:settings-skill-remove-skill-drone-scvi-qc");
  await app.press("id:settings-skill-remove-skill-drone-scvi-qc");
  await app.waitFor("id:settings-skill-remove-confirm-modal");
  await app.press("id:settings-skill-remove-confirm-btn");
  await app.waitFor("id:settings-skills-notice");
  expect(app.shows("id:settings-skill-select-skill-drone-scvi-qc")).toBe(false);
});
