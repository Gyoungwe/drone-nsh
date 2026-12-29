import { createMockFixtureDriver } from "../../../tests/mocks";
import { expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { formatBytesCompact } from "./SkillCatalogModal";

const REALRPC_HARNESS = "../../../tests/harnesses/screens/plugin-hub-realrpc.harness.tsx";

test("C1c-skill-catalog: mock-driver & RustPipeDriver align with 7 champion sources + fallback + update RPC contract", async () => {
  expect(formatBytesCompact(0)).toBe("0 B");
  expect(formatBytesCompact(512)).toBe("512 B");
  expect(formatBytesCompact(18_840)).toBe("18.4 KB");
  expect(formatBytesCompact(2 * 1024 * 1024)).toBe("2.00 MB");

  const mock = createMockFixtureDriver();

  // 1. Browse 7 primary MIT/Apache-2.0 champion sources + 1 fallback (skills-sh)
  const kDense = await mock.settings.browseSkillCatalog!({ source: "k-dense-scientific" });
  expect(kDense.sources.length).toBe(8);
  expect(kDense.sources.filter((s) => s.tier !== "fallback").length).toBe(7);
  expect(kDense.activeSource).toBe("k-dense-scientific");
  expect(kDense.items.some((i) => i.slug === "bulk-rnaseq" && i.hasScripts && i.license === "MIT")).toBe(true);

  const bionemo = await mock.settings.browseSkillCatalog!({ source: "nvidia-bionemo" });
  expect(bionemo.items.some((i) => i.slug === "binder-gauntlet")).toBe(true);

  const writer = await mock.settings.browseSkillCatalog!({ source: "k-dense-writer" });
  expect(writer.items.some((i) => i.slug === "docx")).toBe(true);

  const gptomics = await mock.settings.browseSkillCatalog!({ source: "gptomics-bioskills" });
  expect(gptomics.items.some((i) => i.slug === "variant-calling")).toBe(true);

  const filtered = await mock.settings.browseSkillCatalog!({ source: "k-dense-scientific", query: "anndata" });
  expect(filtered.items.map((i) => i.slug)).toEqual(["anndata"]);

  // 2. Preview with scriptsReview & skippedUnsupported & malicious block
  const preview = await mock.settings.installSkill!({
    source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
    slug: "bulk-rnaseq",
    scope: "global",
    previewOnly: true,
  });
  expect(preview.ok).toBe(true);
  expect(preview.hasScripts).toBe(true);
  expect(preview.scriptsReview[0]?.relativePath).toBe("scripts/deseq2.R");

  const binderPreview = await mock.settings.installSkill!({
    source: "NVIDIA-BioNeMo/bionemo-agent-toolkit@binder-gauntlet",
    slug: "binder-gauntlet",
    previewOnly: true,
  });
  expect(binderPreview.skippedUnsupported).toEqual(["hooks"]);

  const maliciousPreview = await mock.settings.installSkill!({
    source: "evil/repo@bidi-inject",
    previewOnly: true,
  });
  expect(maliciousPreview.ok).toBe(false);
  expect(maliciousPreview.blocked).toBe(true);

  // 3. Confirm install updates listSkills & remove non-builtin succeeds
  const installed = await mock.settings.installSkill!({
    source: "K-Dense-AI/scientific-agent-skills@bulk-rnaseq",
    slug: "bulk-rnaseq",
    scope: "global",
    previewOnly: false,
  });
  expect(installed.ok).toBe(true);
  expect((await mock.settings.listSkills()).some((s) => s.name === "bulk-rnaseq")).toBe(true);

  const removed = await mock.settings.removeSkill!({ id: installed.installedSkill!.id });
  expect(removed.ok).toBe(true);

  let builtinError = "";
  try {
    await mock.settings.removeSkill!({ id: "skill-nature-figure" });
  } catch (err) {
    builtinError = err instanceof Error ? err.message : String(err);
  }
  expect(builtinError).toContain("不可卸载");

  // 4. RustPipeDriver wire frames
  const sentFrames: Array<{ method?: string; args?: unknown[] }> = [];
  let onLineFn!: (line: string) => void;
  const fakePipe: PipeTransport = {
    listen(onLine) { onLineFn = onLine; },
    write(text) {
      const frame = JSON.parse(text.trim());
      if (frame.type === "hello") {
        queueMicrotask(() => onLineFn(JSON.stringify({ type: "welcome", protocolVersion: 1, currentSeq: 0, hostPid: 42 })));
      } else if (frame.type === "invoke") {
        sentFrames.push({ method: frame.method, args: frame.args });
        queueMicrotask(() => onLineFn(JSON.stringify({ type: "result", id: frame.id, ok: true, data: { ok: true } })));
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

  expect(sentFrames.map((f) => f.method)).toEqual([
    "settings.browseSkillCatalog",
    "settings.installSkill",
    "settings.removeSkill",
  ]);
});

test("C1c-skill-catalog UI: Discovery 7 champion source cards, MIT snapshot badge, custom import & slim Skill page update preview", async () => {
  // 1. Discovery -> Skill Sources renders 7 champion cards + footer custom/skills.sh actions
  const hubApp = await open(REALRPC_HARNESS, {
    width: 1280,
    height: 800,
    platform: "macos",
    host: { params: { initialDiscoverySection: "skills" } },
  });

  await hubApp.waitFor("id:skill-source-card-grid");
  for (const id of [
    "k-dense-scientific",
    "deepmind-science-skills",
    "gptomics-bioskills",
    "nvidia-bionemo",
    "posit-skills",
    "ai-research-skills",
    "k-dense-writer",
  ]) {
    expect(hubApp.shows(`id:skill-source-card-${id}`)).toBe(true);
  }
  expect(hubApp.shows("id:skill-source-archived-gptomics-bioskills")).toBe(true);
  expect(hubApp.shows("id:skill-source-import-custom-btn")).toBe(true);
  expect(hubApp.shows("id:skill-source-search-global-btn")).toBe(true);

  // Clicking NVIDIA BioNeMo card opens SkillCatalogModal pre-selected to nvidia-bionemo
  await hubApp.press("id:skill-source-open-nvidia-bionemo");
  await hubApp.waitFor("id:skill-catalog-modal");
  await hubApp.waitFor("id:skill-catalog-card-binder-gauntlet");

  // 2. Slim Skill local shelf: checks updates via skills.checkUpdates -> opens SkillUpdatePreviewModal
  const shelfApp = await open("../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx", {
    width: 1280,
    height: 860,
    platform: "macos",
    host: { params: { initialTab: "skills" } },
  });

  await shelfApp.waitFor("id:settings-tab-skills");
  await shelfApp.waitFor("id:resources-skill-go-discovery");
  await shelfApp.press("id:settings-skills-check-updates-btn");
  await shelfApp.waitFor("id:settings-skills-notice");
  await shelfApp.waitFor("id:settings-skills-update-all-btn");

  await shelfApp.press("id:settings-skills-update-all-btn");
  await shelfApp.waitFor("id:skill-update-preview-modal");
  const modalText = shelfApp.texts("id:skill-update-preview-modal").join("\n");
  expect(modalText).toContain("7c9e2b4a → 9f3d1c8b");
  await shelfApp.press("id:skill-update-preview-confirm-btn");
  await shelfApp.waitUntil(() => !shelfApp.shows("id:skill-update-preview-modal"));
  await shelfApp.waitFor("id:settings-skills-notice");
});
