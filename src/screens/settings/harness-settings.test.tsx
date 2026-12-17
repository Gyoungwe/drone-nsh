import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { PROTOCOL_VERSION } from "../../client/protocol.generated";
import {
  buildSaveOverridePayload,
  countModuleOverrides,
  HARNESS_MAX_CUSTOM_NOTE_CHARS,
  HARNESS_MAX_SUMMARY_CHARS,
  changedModules,
  HARNESS_PROMPT_MAX_CHARS,
  HARNESS_PROMPT_TITLE_MAX_CHARS,
  hasDraftValidationErrors,
  isDraftDirty,
  nextPromptFragmentId,
  validateEvaporationInput,
  validatePromptFragment,
} from "./harness-helpers";

const HARNESS = "../../../tests/harnesses/screens/settings/__harness_editor_harness__.tsx";

function createFakePipe() {
  let onLineCb: ((line: string) => void) | null = null;
  const sent: Record<string, unknown>[] = [];
  const transport: PipeTransport = {
    listen(onLine) {
      onLineCb = onLine;
    },
    write(text) {
      for (const line of text.split("\n").filter(Boolean)) {
        const frame = JSON.parse(line) as Record<string, unknown>;
        sent.push(frame);
        if (frame.type === "hello") {
          queueMicrotask(() =>
            onLineCb?.(
              JSON.stringify({
                type: "welcome",
                protocolVersion: PROTOCOL_VERSION,
                hostPid: 9001,
                currentSeq: 0,
              }),
            ),
          );
        } else if (frame.type === "invoke") {
          queueMicrotask(() =>
            onLineCb?.(
              JSON.stringify({
                type: "result",
                id: frame.id,
                ok: true,
                data: { method: frame.method, args: frame.args },
              }),
            ),
          );
        }
      }
    },
    close() {},
  };
  return { transport, sent };
}

describe("Item #390: Customizable Harness three-pane visual editor", () => {
  test("RustPipeDriver wires harnessConfig get/save/reset/rollback RPC methods", async () => {
    const fake = createFakePipe();
    const driver = new RustPipeDriver({ kind: "rust-pipe", pipeFactory: () => fake.transport });
    await driver.connect();

    await driver.harnessConfig.get({ projectCwd: "/lab/p1" });
    await driver.harnessConfig.save({ scope: "global", override: { deliveryStyle: { verbosity: "concise" } }, summary: "concise" });
    await driver.harnessConfig.reset({ scope: "global", section: "deliveryStyle" });
    await driver.harnessConfig.rollback({ scope: "global", historyId: "hist-001" });

    const invokes = fake.sent.filter((f) => f.type === "invoke");
    expect(invokes.map((f) => f.method)).toEqual([
      "harnessConfig.get",
      "harnessConfig.save",
      "harnessConfig.reset",
      "harnessConfig.rollback",
    ]);
    driver.disconnect();
  });

  test("harness-helpers validates prompt fragment length/uniqueness and evaporation bounds", () => {
    const bounds = {
      snipThreshold: { min: 1000, max: 16000 },
      pruneThreshold: { min: 2000, max: 32000 },
      summarizeThreshold: { min: 4000, max: 64000 },
      protectedHeadLines: { min: 5, max: 200 },
      protectedTailLines: { min: 10, max: 200 },
      budgetTokens: { min: 8000, max: 128000 },
      protectedTokens: { min: 1000, max: 32000 },
    };

    const dup = [
      { id: "r1", title: "A", content: "ok", enabled: true },
      { id: "r1", title: "B", content: "ok", enabled: true },
    ];
    expect(validatePromptFragment(dup[0]!, dup)).toBe("duplicate");
    expect(
      validatePromptFragment(
        { id: "long", title: "L", content: "a".repeat(HARNESS_PROMPT_MAX_CHARS + 1), enabled: true },
        [],
      ),
    ).toBe("tooLong");

    expect(validateEvaporationInput("budgetTokens", "abc", bounds)).toBe("nan");
    expect(validateEvaporationInput("budgetTokens", "64000.5", bounds)).toBe("nan");
    expect(validateEvaporationInput("budgetTokens", "999999", bounds)).toBe("range");
    expect(validateEvaporationInput("budgetTokens", "64000", bounds)).toBe(null);

    expect(
      validatePromptFragment({ id: "-bad-id", title: "T", content: "ok", enabled: true }, []),
    ).toBe("invalidId");
    expect(
      validatePromptFragment(
        { id: "ok-id", title: "t".repeat(HARNESS_PROMPT_TITLE_MAX_CHARS + 1), content: "ok", enabled: true },
        [],
      ),
    ).toBe("titleTooLong");
    expect(
      nextPromptFragmentId([{ id: "rule-2", title: "B", content: "ok", enabled: true }]),
    ).toBe("rule-3");

    expect(
      hasDraftValidationErrors(
        { deliveryStyle: { customNote: "x".repeat(HARNESS_MAX_CUSTOM_NOTE_CHARS + 1) } },
        {},
        bounds,
      ),
    ).toBe(true);
    expect(
      hasDraftValidationErrors({}, {}, bounds, "s".repeat(HARNESS_MAX_SUMMARY_CHARS + 1)),
    ).toBe(true);

    const payload = buildSaveOverridePayload(
      { deliveryStyle: { verbosity: "concise", customNote: "   " } },
      { budgetTokens: "64000", pruneThreshold: "2500.5" },
      bounds,
    );
    expect(payload.deliveryStyle).toEqual({ verbosity: "concise" });
    expect(payload.evaporation).toEqual({ budgetTokens: 64000 });
    expect(countModuleOverrides(payload, { budgetTokens: "64000" }, "evaporation")).toBe(1);

    const snap = {
      effectiveHash: "h1",
      builtin: {
        promptFragments: [],
        domainAliases: {},
        deliveryStyle: { verbosity: "balanced" as const, language: "auto" as const, includeEvidenceSummary: true, customNote: "" },
        evaporation: { snipThreshold: 40, pruneThreshold: 60, summarizeThreshold: 80, protectedHeadLines: 20, protectedTailLines: 40, budgetTokens: 32000, protectedTokens: 4000 },
      },
      globalOverride: { deliveryStyle: { verbosity: "concise" as const } },
      projectOverride: {},
      effective: {
        promptFragments: [],
        domainAliases: {},
        deliveryStyle: { verbosity: "concise" as const, language: "auto" as const, includeEvidenceSummary: true, customNote: "" },
        evaporation: { snipThreshold: 40, pruneThreshold: 60, summarizeThreshold: 80, protectedHeadLines: 20, protectedTailLines: 40, budgetTokens: 32000, protectedTokens: 4000 },
      },
      provenance: {},
      diffs: [],
      projectTrusted: true,
      projectCwd: "/lab/p1",
      sealStatus: { global: "ok" as const, project: "ok" as const },
      validationWarnings: [],
      builtinDomainIds: ["bioinformatics"],
      evaporationBounds: bounds,
      history: [],
    };
    expect(isDraftDirty(snap, "global", { deliveryStyle: { verbosity: "concise" } }, {}, "")).toBe(false);
    expect(isDraftDirty(snap, "global", { deliveryStyle: { verbosity: "detailed" } }, {}, "")).toBe(true);
    expect(isDraftDirty(snap, "global", { deliveryStyle: { verbosity: "concise" } }, {}, "note")).toBe(true);
    expect(changedModules(snap, "global", { deliveryStyle: { verbosity: "detailed" } }, { budgetTokens: "64000" })).toEqual([
      "deliveryStyle",
      "evaporation",
    ]);
    expect(changedModules(snap, "global", { deliveryStyle: { verbosity: "concise" } }, {})).toEqual([]);
  });

  test("one-screen pipeline + workbench: edits all 4 stages, saves from the card header, shows the overview and rolls back", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { initialTab: "rules", projectTrusted: true } },
    });

    await app.waitFor("id:harness-scope-bar");
    await app.waitFor("id:harness-pipeline-canvas");
    await app.waitFor("id:harness-editor-pane");
    await app.waitFor("id:harness-builtin-rules");
    expect(app.shows("id:harness-effective-pane")).toBe(false);
    expect(app.shows("id:harness-save-summary")).toBe(false);

    const initialText = app.texts().join("\n");
    expect(initialText).toContain("① 科研规则");
    expect(initialText).toContain("1 条已自定义");
    expect(initialText).toContain("3 个内置领域");
    expect(initialText).toContain("48k 预算");
    expect(initialText).toContain("🔒 安全红线 (5)");
    for (const noise of ["sha256", "签封校验正常", "系统提示追加", "领域路由别名", "有界蒸发参数", "全局基底", "已夹紧"]) {
      expect(initialText).not.toContain(noise);
    }
    // Only customized stages carry the warm dot.
    expect(app.shows("id:harness-node-dot-promptFragments")).toBe(true);
    expect(app.shows("id:harness-node-dot-deliveryStyle")).toBe(false);

    // Overview: human labels, source, clamp note in plain words.
    await app.press("id:harness-node-effective");
    await app.waitFor("id:harness-effective-pane");
    const overview = app.texts().join("\n");
    expect(overview).toContain("长文压缩 · 单次对话上下文预算");
    expect(overview).toContain("1 项已自动限位至安全范围");
    expect(overview).toContain("来自全局默认");
    expect(overview).not.toContain("evaporation.budgetTokens");

    // 1. Research rules: add a rule; the header save bar appears; save; revert works too.
    await app.press("id:harness-mod-promptFragments");
    await app.press("id:harness-fragment-add");
    await app.waitFor("id:harness-fragment-card-1");
    await app.waitFor("id:harness-dirty-badge");
    await app.press("id:harness-revert-btn");
    await app.waitUntil(() => !app.shows("id:harness-fragment-card-1") && !app.shows("id:harness-dirty-badge"));
    await app.press("id:harness-fragment-add");
    await app.type("id:harness-fragment-title-1", "实验可重复性");
    await app.type("id:harness-fragment-content-1", "固定随机种子并记录环境版本");
    await app.press("id:harness-save-btn");
    await app.waitFor("id:harness-feedback-banner");
    expect(app.texts().join("\n")).toContain("已保存，新设置立即生效");
    await app.waitUntil(() => app.texts().join("\n").includes("2 条已自定义"));

    // 2. Domain routing lanes: built-in keywords visible, add a custom keyword, save.
    await app.press("id:harness-mod-domainAliases");
    await app.waitFor("id:harness-alias-domain-statistics");
    expect(app.shows("id:harness-alias-builtin-bioinformatics-DESeq2")).toBe(true);
    expect(app.texts().join("\n")).toContain("统计分析");
    await app.type("id:harness-alias-input-bioinformatics", "spatial-omics");
    await app.press("id:harness-alias-add-bioinformatics");
    await app.waitFor("id:harness-alias-tag-bioinformatics-spatial-omics");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("+1 自定义") && !app.shows("id:harness-dirty-badge"));

    // 3. Reply style rows.
    await app.press("id:harness-mod-deliveryStyle");
    await app.waitFor("id:harness-style-verbosity");
    expect(app.shows("id:harness-style-row-verbosity-customized")).toBe(false);
    await app.press("id:harness-verbosity-concise");
    await app.waitFor("id:harness-style-row-verbosity-customized");
    await app.press("id:harness-lang-en");
    await app.press("id:harness-style-evidence");
    await app.type("id:harness-style-note", "优先给出 p 值与效应量");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("简明 · English") && !app.shows("id:harness-dirty-badge"));

    // 4. Long-context compression: out-of-range warning, valid value saves.
    await app.press("id:harness-mod-evaporation");
    await app.waitFor("id:harness-evap-input-budgetTokens");
    expect(app.texts().join("\n")).toContain("默认 32,000 · 范围 8,000–128,000");
    await app.clear("id:harness-evap-input-budgetTokens");
    await app.type("id:harness-evap-input-budgetTokens", "999999");
    await app.waitFor("id:harness-evap-err-budgetTokens");
    await app.clear("id:harness-evap-input-budgetTokens");
    await app.type("id:harness-evap-input-budgetTokens", "56000");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("56k 预算") && !app.shows("id:harness-dirty-badge"));

    // 5. Two-step stage reset from the card header.
    await app.press("id:harness-reset-module-btn");
    await app.press("id:harness-reset-module-confirm");
    await app.waitUntil(() => app.texts().join("\n").includes("已重置本项"));

    // 6. Safety lines view.
    await app.press("id:harness-node-redlines");
    await app.waitFor("id:harness-redline-bio");
    expect(app.texts().join("\n")).toContain("高危操作强制审查");

    // 7. History rollback and full clear from the overview; saves carry an automatic note.
    await app.press("id:harness-node-effective");
    await app.waitUntil(() => app.texts().join("\n").includes("更新科研规则"));
    await app.press("id:harness-rollback-btn-hist-001");
    await app.press("id:harness-rollback-confirm-hist-001");
    await app.waitUntil(() => app.texts().join("\n").includes("已恢复到所选版本"));
    await app.press("id:harness-reset-all-btn");
    await app.press("id:harness-reset-all-confirm");
    await app.waitUntil(() => app.texts().join("\n").includes("已清空本范围全部自定义"));
  });

  test("untrusted project is read-only with an inline trust action; tampered seal shows reseal/reset", async () => {
    const app = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: { params: { projectTrusted: false, globalSeal: "tampered", projectSeal: "skipped" } },
    });

    await app.waitFor("id:harness-tampered-banner");
    expect(app.texts().join("\n")).toContain("检测到配置文件被外部改动");
    await app.press("id:harness-tampered-reseal-btn");
    await app.waitUntil(() => !app.shows("id:harness-tampered-banner"));
    expect(app.texts().join("\n")).toContain("已用当前内容重新保存");

    await app.press("id:harness-scope-project");
    await app.waitFor("id:harness-readonly-hint");
    expect(app.texts().join("\n")).toContain("当前项目尚未信任");
    expect(app.shows("id:harness-fragment-add")).toBe(false);

    await app.press("id:harness-trust-project-btn");
    await app.waitUntil(() => !app.shows("id:harness-readonly-hint"));
    expect(app.texts().join("\n")).toContain("已信任当前项目");
    expect(app.shows("id:harness-fragment-add")).toBe(true);
  });

  test("prevents stale activeProjectCwd race, blocks untrusted project rollback, resets dirty state across scopes, and surfaces other-scope tampered seal", async () => {
    const raceApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: { params: { projectTrusted: true, slowFirstProjectMs: 250, enableSwitchControls: true } },
    });
    await raceApp.waitFor("id:harness-test-switch-project-b");
    await raceApp.press("id:harness-test-switch-project-b");
    await raceApp.waitFor("id:harness-node-effective");
    await raceApp.press("id:harness-node-effective");
    await raceApp.waitUntil(() => raceApp.texts().join("\n").includes("Project B Rule"));
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(raceApp.texts().join("\n")).toContain("Project B Rule");

    await raceApp.press("id:harness-mod-promptFragments");
    await raceApp.press("id:harness-fragment-add");
    await raceApp.waitFor("id:harness-dirty-badge");
    await raceApp.press("id:harness-scope-project");
    await raceApp.waitUntil(() => !raceApp.shows("id:harness-dirty-badge"));
    expect(raceApp.texts().join("\n")).toContain("Project B Rule");

    const tamperApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: { params: { projectTrusted: true, globalSeal: "ok", projectSeal: "tampered" } },
    });
    await tamperApp.waitFor("id:harness-other-scope-tampered-banner");
    await tamperApp.press("id:harness-switch-tampered-scope-btn");
    await tamperApp.waitFor("id:harness-tampered-banner");
    expect(tamperApp.shows("id:harness-tampered-reseal-btn")).toBe(true);

    const lockedApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: { params: { projectTrusted: false, includeProjectHistory: true } },
    });
    await lockedApp.waitFor("id:harness-node-effective");
    await lockedApp.press("id:harness-node-effective");
    await lockedApp.waitFor("id:harness-rollback-btn-proj-hist-001");
    let rejected = false;
    try {
      await lockedApp.press("id:harness-rollback-btn-proj-hist-001");
    } catch (err) {
      rejected = String(err).includes("disabled");
    }
    expect(rejected).toBe(true);
    expect(lockedApp.shows("id:harness-rollback-confirm-proj-hist-001")).toBe(false);
  });
});
