import { describe, expect, open, test } from "nsh/test";
import { RustPipeDriver, type PipeTransport } from "../../client";
import { PROTOCOL_VERSION } from "../../client/protocol.generated";
import {
  buildSaveOverridePayload,
  countModuleOverrides,
  HARNESS_PROMPT_MAX_CHARS,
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
    expect(validateEvaporationInput("budgetTokens", "999999", bounds)).toBe("range");
    expect(validateEvaporationInput("budgetTokens", "64000", bounds)).toBe(null);

    const payload = buildSaveOverridePayload(
      { deliveryStyle: { verbosity: "concise" } },
      { budgetTokens: "64000" },
      bounds,
    );
    expect(payload.evaporation?.budgetTokens).toBe(64000);
    expect(countModuleOverrides(payload, { budgetTokens: "64000" }, "evaporation")).toBe(1);
  });

  test("renders three-pane workbench, edits all 4 modules, saves, displays Diff/provenance/clamped, and rolls back history", async () => {
    const app = await open(HARNESS, {
      width: 1200,
      height: 860,
      host: { params: { initialTab: "rules", projectTrusted: true } },
    });

    await app.waitFor("id:harness-scope-bar");
    await app.waitFor("id:harness-module-pane");
    await app.waitFor("id:harness-editor-pane");
    await app.waitFor("id:harness-effective-pane");

    const initialText = app.texts().join("\n");
    expect(initialText).toContain("安全红线锁定说明");
    expect(initialText).toContain("sha256-v1a");
    expect(initialText).toContain("已夹紧");
    expect(initialText).toContain("evaporation.budgetTokens");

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
    await app.waitUntil(() => app.texts().join("\n").includes("domainAliases.bioinformatics"));

    // 3. Delivery style: switch module, select concise & en, toggle evidence, add note, save
    await app.press("id:harness-mod-deliveryStyle");
    await app.waitFor("id:harness-style-verbosity");
    await app.press("id:harness-verbosity-concise");
    await app.press("id:harness-lang-en");
    await app.press("id:harness-style-evidence");
    await app.type("id:harness-style-note", "优先给出 p 值与效应量");
    await app.press("id:harness-save-btn");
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
    await app.waitUntil(() => app.texts().join("\n").includes("56000"));

    // 5. Inline two-step module reset
    await app.press("id:harness-reset-module-btn");
    await app.waitFor("id:harness-reset-module-confirm");
    await app.press("id:harness-reset-module-confirm");
    await app.waitUntil(() => app.texts().join("\n").includes("已重置当前模块覆盖"));

    // 6. Rollback to .history/ snapshot hist-001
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
});
