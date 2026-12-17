import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { PROTOCOL_VERSION } from "../../client/protocol.generated";
import {
  buildSaveOverridePayload,
  countModuleOverrides,
  HARNESS_MAX_CUSTOM_NOTE_CHARS,
  HARNESS_MAX_SUMMARY_CHARS,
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
  });

  test("renders three-pane workbench, edits all 4 modules, saves, displays Diff/provenance/clamped, and rolls back history", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { initialTab: "rules", projectTrusted: true } },
    });

    await app.waitFor("id:harness-scope-bar");
    await app.waitFor("id:harness-pipeline-canvas");
    await app.waitFor("id:harness-scope-flow");
    await app.waitFor("id:harness-editor-pane");
    expect(app.shows("id:harness-effective-pane")).toBe(false);

    const initialText = app.texts().join("\n");
    expect(initialText).toContain("安全红线锁定说明");
    expect(initialText).toContain("sha256-v1a");
    expect(initialText).toContain("1 条规则 · 1 启用");
    expect(initialText).toContain("处已夹紧");

    // Output node expands the full effective view (diffs, provenance, history)
    await app.press("id:harness-node-effective");
    await app.waitFor("id:harness-effective-pane");
    expect(app.texts().join("\n")).toContain("evaporation.budgetTokens");
    expect(app.texts().join("\n")).toContain("已夹紧");
    await app.press("id:harness-mod-promptFragments");
    await app.waitFor("id:harness-editor-pane");

    // 1. Prompt fragments: add a fragment, edit fields, verify char count, and save
    await app.press("id:harness-fragment-add");
    await app.waitFor("id:harness-fragment-card-1");
    await app.type("id:harness-fragment-title-1", "实验可重复性");
    await app.type("id:harness-fragment-content-1", "固定随机种子并记录环境版本");
    await app.type("id:harness-save-summary", "新增可重复性约束");
    await app.press("id:harness-save-btn");
    await app.waitFor("id:harness-feedback-banner");
    expect(app.texts().join("\n")).toContain("已保存本层覆盖");

    // 2. Domain aliases: switch module, add keyword to builtin domain, save
    await app.press("id:harness-mod-domainAliases");
    await app.waitFor("id:harness-alias-domain-bioinformatics");
    await app.type("id:harness-alias-input-bioinformatics", "spatial-omics");
    await app.press("id:harness-alias-add-bioinformatics");
    await app.waitFor("id:harness-alias-tag-bioinformatics-spatial-omics");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("1 个领域 · 1 个关键词") && !app.shows("id:harness-dirty-badge"));
    await app.press("id:harness-node-effective");
    await app.waitUntil(() => app.texts().join("\n").includes("domainAliases.bioinformatics"));

    // 3. Delivery style: switch module, select concise & en, toggle evidence, add note, save
    await app.press("id:harness-mod-deliveryStyle");
    await app.waitFor("id:harness-style-verbosity");
    await app.press("id:harness-verbosity-concise");
    await app.press("id:harness-lang-en");
    await app.press("id:harness-style-evidence");
    await app.type("id:harness-style-note", "优先给出 p 值与效应量");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => app.texts().join("\n").includes("简洁 · 英文") && !app.shows("id:harness-dirty-badge"));
    await app.press("id:harness-node-effective");
    await app.waitUntil(() => app.texts().join("\n").includes("deliveryStyle.language"));

    // 4. Evaporation bounds: out-of-range shows inline warning, valid value saves
    await app.press("id:harness-mod-evaporation");
    await app.waitFor("id:harness-evap-input-budgetTokens");
    await app.clear("id:harness-evap-input-budgetTokens");
    await app.type("id:harness-evap-input-budgetTokens", "999999");
    await app.waitFor("id:harness-evap-err-budgetTokens");
    expect(app.texts().join("\n")).toContain("数值超出安全范围");

    await app.clear("id:harness-evap-input-budgetTokens");
    await app.type("id:harness-evap-input-budgetTokens", "56000");
    await app.press("id:harness-save-btn");
    await app.waitUntil(() => !app.shows("id:harness-dirty-badge"));
    await app.press("id:harness-node-effective");
    await app.waitUntil(() => app.texts().join("\n").includes("56000"));
    await app.press("id:harness-mod-evaporation");
    await app.waitFor("id:harness-reset-module-btn");

    // 5. Inline two-step module reset
    await app.press("id:harness-reset-module-btn");
    await app.waitFor("id:harness-reset-module-confirm");
    await app.press("id:harness-reset-module-confirm");
    await app.waitUntil(() => app.texts().join("\n").includes("已重置当前模块覆盖"));

    // 6. Rollback to .history/ snapshot hist-001 (from the effective output node)
    await app.press("id:harness-node-effective");
    await app.press("id:harness-rollback-btn-hist-001");
    await app.waitFor("id:harness-rollback-confirm-hist-001");
    await app.press("id:harness-rollback-confirm-hist-001");
    await app.waitUntil(() => app.texts().join("\n").includes("已回滚到所选历史快照"));

    // 7. Inline two-step full layer reset
    await app.press("id:harness-reset-all-btn");
    await app.waitFor("id:harness-reset-all-confirm");
    await app.press("id:harness-reset-all-confirm");
    await app.waitUntil(() => app.texts().join("\n").includes("已恢复本层全部默认配置"));
  });

  test("locks project layer when untrusted and shows tampered seal warning with reseal/reset actions", async () => {
    const app = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: {
        params: {
          projectTrusted: false,
          globalSeal: "tampered",
          projectSeal: "skipped",
        },
      },
    });

    await app.waitFor("id:harness-project-lock-badge");
    await app.waitFor("id:harness-tampered-banner");

    const text = app.texts().join("\n");
    expect(text).toContain("项目未信任 · 自动跳过项目层");
    expect(text).toContain("检测到防篡改印章异常");
    expect(app.shows("id:harness-tampered-reseal-btn")).toBe(true);
    expect(app.shows("id:harness-tampered-reset-btn")).toBe(true);

    // Reseal clears tampered alert on global layer
    await app.press("id:harness-tampered-reseal-btn");
    await app.waitUntil(() => !app.shows("id:harness-tampered-banner"));
    expect(app.texts().join("\n")).toContain("已以当前编辑重新签封并保存");

    // Switching to project scope shows read-only hint and hides add button
    await app.press("id:harness-scope-project");
    await app.waitFor("id:harness-readonly-hint");
    expect(app.shows("id:harness-fragment-add")).toBe(false);
  });

  test("prevents stale activeProjectCwd race, blocks untrusted project rollback, syncs dirty state across scopes, and surfaces other-scope tampered seal", async () => {
    // 1. Project switch race: slow Project A response must not overwrite fast Project B
    const raceApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: {
        params: {
          projectTrusted: true,
          slowFirstProjectMs: 250,
          enableSwitchControls: true,
        },
      },
    });
    await raceApp.waitFor("id:harness-test-switch-project-b");
    await raceApp.press("id:harness-test-switch-project-b");
    await raceApp.waitUntil(() => raceApp.texts().join("\n").includes("sha256-pro"));
    // Wait past slowFirstProjectMs to prove stale Project A response does not clobber Project B
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(raceApp.texts().join("\n")).toContain("sha256-pro");

    // 2. Dirty badge & summaryNote reset when switching scope
    await raceApp.type("id:harness-save-summary", "临时未保存备注");
    await raceApp.waitFor("id:harness-dirty-badge");
    await raceApp.press("id:harness-scope-project");
    await raceApp.waitUntil(() => !raceApp.shows("id:harness-dirty-badge"));
    expect(raceApp.texts().join("\n")).toContain("24 / 4000");

    // 3. Other-scope tampered seal surfaces banner on global scope and allows jumping to project scope
    const tamperApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: {
        params: {
          projectTrusted: true,
          globalSeal: "ok",
          projectSeal: "tampered",
        },
      },
    });
    await tamperApp.waitFor("id:harness-other-scope-tampered-banner");
    await tamperApp.press("id:harness-switch-tampered-scope-btn");
    await tamperApp.waitFor("id:harness-tampered-banner");
    expect(tamperApp.shows("id:harness-tampered-reseal-btn")).toBe(true);

    // 4. Untrusted project history rollback button stays locked
    const lockedApp = await open(HARNESS, {
      width: 1180,
      height: 820,
      host: {
        params: {
          projectTrusted: false,
          includeProjectHistory: true,
        },
      },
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
