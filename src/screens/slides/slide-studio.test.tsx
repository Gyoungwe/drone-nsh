import { describe, expect, open, test } from "nsh/test";
import { resolveInvokeTimeoutMs } from "../../client/rust-pipe-helpers";
import { createSlidesRpcApi, sanitizeSlideError } from "../../client/slides-client";
import type { DroneClient } from "../../client";
import { setLanguage } from "../../i18n";
import { formatSlideInstallError, st, type SlideStringKey } from "./slide-strings";
import { createSlideDeckState } from "./use-slide-deck-state";

const HARNESS = "../../../tests/harnesses/screens/slides/__slide_studio_harness__.tsx";

const FORBIDDEN_JARGON_RE = /\b(?:uv|venv|ast|nsh|nshm|stdio|node|rpc|sqlite|pi-fastbrain|flask)\b/i;

const ALL_SLIDE_KEYS: readonly SlideStringKey[] = [
  "studio.title", "studio.subtitle", "onboarding.pendingBanner",
  "onboarding.item1.title", "onboarding.item1.desc",
  "onboarding.item2.title", "onboarding.item2.desc",
  "onboarding.item3.title", "onboarding.item3.desc",
  "onboarding.installCta", "onboarding.retryCta", "onboarding.installing", "onboarding.retry",
  "onboarding.error.timeout", "onboarding.error.archive", "onboarding.error.integrity",
  "onboarding.error.network", "onboarding.error.unknown",
  "onboarding.phase.downloading", "onboarding.phase.extracting", "onboarding.phase.venv",
  "onboarding.phase.verifying", "onboarding.phase.ready", "onboarding.phase.error",
  "gallery.filter.all", "gallery.filter.project", "gallery.filter.standalone",
  "gallery.newDeck", "gallery.engineSettings", "gallery.emptyTitle", "gallery.emptyHint",
  "settings.title", "settings.checkUpdate", "settings.upgrade", "settings.templatesTitle",
  "settings.importTemplate", "settings.importTemplateInvalidExt",
  "newDeck.title", "newDeck.binding.project", "newDeck.binding.standalone",
  "newDeck.mode.quick", "newDeck.mode.guided", "newDeck.submit",
  "stage.back", "stage.view.svg", "stage.view.png", "stage.annotate",
  "stage.export", "stage.openPptx", "stage.notesSave", "entry.generateSlides",
];

describe("Slide Studio S3 client, zero-jargon copy & onboarding/gallery", () => {
  test("all zh and en Slide Studio strings contain zero internal engineering jargon", () => {
    for (const lang of ["zh", "en"] as const) {
      setLanguage(lang);
      for (const key of ALL_SLIDE_KEYS) {
        const text = st(key, { name: "Demo", count: 3, index: 1 });
        expect(FORBIDDEN_JARGON_RE.test(text)).toBe(false);
      }
    }
    setLanguage("zh");
    const sanitized = sanitizeSlideError(new Error("uv venv failed in nsh stdio rpc flask"));
    expect(FORBIDDEN_JARGON_RE.test(sanitized)).toBe(false);
  });

  test("createSlidesRpcApi wraps all 15 RPC methods, validates inputs, and strips extra/proto keys", async () => {
    const calls: Array<{ method: string; args: unknown[] }> = [];
    const api = createSlidesRpcApi(async (method, args) => {
      calls.push({ method, args });
      return {} as never;
    });
    await api.getRuntimeStatus();
    await api.installRuntime();
    await api.upgradeRuntime();
    await api.listTemplates();
    await api.importTemplate();
    await api.listDecks();
    const polluted = Object.assign({ title: "Demo", bindingMode: "standalone" as const, extraEvil: "drop-me" }, JSON.parse('{"__proto__":{"polluted":true}}'));
    await api.createDeck(polluted);
    await api.updateDeck({ deckId: "d1", title: "Demo 2" });
    await api.getDeckSnapshot({ deckId: "d1", watch: true });
    await api.unwatchDeck({ deckId: "d1" });
    await api.readSlidePreview({ deckId: "d1", index: 1 });
    await api.readSlideThumbnail({ deckId: "d1", index: 1 });
    await api.saveSlideNote({ deckId: "d1", index: 1, content: "hi" });
    await api.openPptx({ deckId: "d1" });
    await api.buildActionPrompt({ deckId: "d1", action: "export_pptx" });
    expect(calls.length).toBe(15);
    const createPayload = calls[6]!.args[0] as Record<string, unknown>;
    expect(Object.prototype.hasOwnProperty.call(createPayload, "extraEvil")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(createPayload, "__proto__")).toBe(false);
    expect(() => api.createDeck({ title: "  ", bindingMode: "standalone" })).toThrow();
    expect(() => api.readSlidePreview({ deckId: "d1", index: 0 })).toThrow();
  });

  test("State A onboarding installs cleanly, handles error retry, and carries PendingSlideDraft", async () => {
    const failApp = await open(HARNESS, {
      width: 1180,
      height: 760,
      host: { params: { mode: "onboarding-fail", language: "zh" } },
    });
    await failApp.waitFor("id:slide-onboarding-card");
    expect(FORBIDDEN_JARGON_RE.test(failApp.texts().join("\n"))).toBe(false);
    await failApp.press("id:slide-onboarding-install-btn");
    await failApp.waitFor("id:slide-onboarding-error");
    const errTexts = failApp.texts().join("\n");
    expect(errTexts).toContain("安装耗时较长或连接超时，请检查网络后重试");
    expect(errTexts).not.toMatch(/timeout|network/i);
    expect(errTexts).toContain("重新安装演示引擎");
    expect(errTexts).not.toContain("一键安装演示引擎");
    await failApp.press("id:slide-onboarding-install-btn");
    await failApp.waitFor("id:slide-deck-gallery");

    const draftApp = await open(HARNESS, {
      width: 1180,
      height: 760,
      host: { params: { mode: "onboarding-draft", language: "zh" } },
    });
    await draftApp.waitFor("id:slide-onboarding-pending-banner");
    await draftApp.press("id:slide-onboarding-install-btn");
    await draftApp.waitFor("id:slide-new-deck-modal");
  });

  test("State B gallery filters decks, upgrades engine, and creates deck with research assets", async () => {
    const app = await open(HARNESS, {
      width: 1280,
      height: 820,
      host: { params: { mode: "gallery", language: "zh" } },
    });
    await app.waitFor("id:slide-deck-card-deck-proj");
    await app.waitFor("id:slide-deck-card-deck-solo");

    await app.press("id:slide-gallery-filter-standalone");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("青年基金答辩");
    expect(app.texts().join("\n")).not.toContain("单细胞中期汇报");

    // P2-5: reveal in folder uses workspace.revealInFolder on deckDir (works even without .pptx)
    await app.press("id:slide-deck-reveal-deck-solo");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("reveal:/tmp/slides/grant-defense");

    await app.press("id:slide-engine-settings-btn");
    await app.waitFor("id:slide-engine-upgrade-btn");
    await app.press("id:slide-engine-upgrade-btn");
    await app.wait(40);
    expect(app.texts().join("\n")).toContain("upgraded:1");
    await app.press("id:slide-engine-settings-modal-close");

    // P1-3: open modal, fill & pick project file, cancel, reopen -> state resets cleanly;
    // switching to standalone purges project_file assets.
    await app.press("id:slide-new-deck-btn");
    await app.waitFor("id:slide-new-title-input");
    await app.type("id:slide-new-title-input", "临时旧标题");
    await app.waitFor("id:slide-asset-pick-/tmp/proj-scrna/volcano.png");
    await app.press("id:slide-asset-pick-/tmp/proj-scrna/volcano.png");
    await app.press("取消");
    await app.wait(30);

    await app.press("id:slide-new-deck-btn");
    await app.waitFor("id:slide-new-title-input");
    expect(app.texts().join("\n")).not.toContain("临时旧标题");
    await app.type("id:slide-new-title-input", "独立答辩");
    await app.waitFor("id:slide-asset-pick-/tmp/proj-scrna/volcano.png");
    await app.press("id:slide-asset-pick-/tmp/proj-scrna/volcano.png");
    await app.press("独立演示空间");
    await app.wait(30);
    await app.press("开始创作");
    await app.waitFor("id:slide-studio-workbench");
    expect(app.texts().join("\n")).toContain("created-deck:standalone:独立答辩:0");
  });

  test("S5 cross-module entry points from ProjectDetailPane and Conversation tab bar open Slide Studio", async () => {
    const app = await open(HARNESS, {
      width: 1180,
      height: 760,
      host: { params: { mode: "entries", language: "zh" } },
    });
    await app.waitFor("id:project-generate-slides-btn");
    await app.press("id:project-generate-slides-btn");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("slides");
    expect(app.texts().join("\n")).toContain("单细胞转录组课题");

    await app.press("id:dock-tabbar-generate-slides");
    await app.wait(30);
    expect(app.texts().join("\n")).toContain("sess-active-1");
  });

  test("Item #638: resolveInvokeTimeoutMs allocates extended timeouts for slides RPCs", () => {
    expect(resolveInvokeTimeoutMs("slides.installRuntime")).toBe(480_000);
    expect(resolveInvokeTimeoutMs("slides.upgradeRuntime")).toBe(480_000);
    expect(resolveInvokeTimeoutMs("slides.createDeck")).toBe(125_000);
    expect(resolveInvokeTimeoutMs("slides.importTemplate")).toBe(125_000);
    expect(resolveInvokeTimeoutMs("slides.listDecks")).toBe(30_000);
  });

  test("Item #638: formatSlideInstallError maps backend errors to friendly zh copy without raw English leakage", () => {
    setLanguage("zh");
    expect(formatSlideInstallError("Pipe invoke timeout: slides.installRuntime")).toBe("安装耗时较长或连接超时，请检查网络后重试");
    expect(formatSlideInstallError("Archive exceeds max file count (1024)")).toBe("演示引擎安装包校验未通过，请稍后重试");
    expect(formatSlideInstallError("attribution integrity mismatch")).toBe("组件完整性校验未通过，已安全中止安装");
    expect(formatSlideInstallError("getaddrinfo ENOTFOUND github.com")).toBe("网络连接异常，无法获取演示引擎组件，请检查网络或代理后重试");
    expect(formatSlideInstallError("ENOENT: internal stack trace at /tmp/foo")).toBe("安装未能完成，请稍后重试");
    setLanguage("en");
    expect(formatSlideInstallError("Pipe invoke timeout: slides.installRuntime")).toContain("timed out");
    setLanguage("zh");
  });

  test("Item #638: importTemplate picks .pptx file, ignores cancel silently, rejects non-.pptx, and passes sourcePath", async () => {
    setLanguage("zh");
    const importCalls: Array<{ sourcePath?: string } | undefined> = [];
    let nextPicked: { path: string; name: string } | null = null;
    const mockClient = {
      driverKind: "mock",
      events: { subscribe: () => () => {} },
      workspace: { pickAttachment: async () => nextPicked },
      slides: {
        importTemplate: async (input?: { sourcePath?: string }) => {
          importCalls.push(input);
          return { id: "tpl-picked", name: "lab-master.pptx", relativePath: "lab-master.pptx", sizeBytes: 12_345, updatedAt: 1 };
        },
      },
    } as unknown as DroneClient;

    const state = createSlideDeckState({ client: () => mockClient, active: () => false });

    // 1. Cancelled picker -> silent no-op, no error, no RPC call
    nextPicked = null;
    expect(await state.importTemplate()).toBeNull();
    expect(importCalls.length).toBe(0);
    expect(state.error()).toBeNull();

    // 2. Non-.pptx file -> friendly error, no RPC call
    nextPicked = { path: "/tmp/notes.pdf", name: "notes.pdf" };
    expect(await state.importTemplate()).toBeNull();
    expect(importCalls.length).toBe(0);
    expect(state.error()).toBe("请选择 .pptx 格式的母版模板文件");

    // 3. Valid .pptx file -> passes sourcePath and updates templates
    nextPicked = { path: "/tmp/lab-master.pptx", name: "lab-master.pptx" };
    const imported = await state.importTemplate();
    expect(imported?.id).toBe("tpl-picked");
    expect(importCalls).toEqual([{ sourcePath: "/tmp/lab-master.pptx" }]);
    expect(state.error()).toBeNull();
    expect(state.templates().map((t) => t.id)).toEqual(["tpl-picked"]);
  });
});
