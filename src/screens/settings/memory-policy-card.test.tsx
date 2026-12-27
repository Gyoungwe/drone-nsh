import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__memory_policy_card_harness__.tsx";

describe("Item #650 Wave 3-B: Settings MemoryPolicyCard", () => {
  test("renders both memory write policy modes and switches between auto_reversible and strict_approval", async () => {
    const app = await open(HARNESS, { width: 760, height: 480, platform: "macos" });

    await app.waitFor("id:memory-policy-card");
    await app.waitFor("id:memory-policy-option-auto_reversible");
    await app.waitFor("id:memory-policy-option-strict_approval");

    const initial = app.texts().join("\n");
    expect(initial).toContain("智能自动生效 + 随时撤销（默认推荐）");
    expect(initial).toContain("严格全部审批（兼容模式）");
    expect(initial).toContain("current:auto_reversible");

    // Switch to strict_approval
    await app.press("id:memory-policy-option-strict_approval");
    await app.waitUntil(() => app.texts().join("\n").includes("current:strict_approval"));
    expect(app.texts().join("\n")).toContain("mode:strict_approval");

    // Switch back to auto_reversible
    await app.press("id:memory-policy-option-auto_reversible");
    await app.waitUntil(() => app.texts().join("\n").includes("current:auto_reversible"));
    expect(app.texts().join("\n")).toContain("mode:strict_approval|mode:auto_reversible");
  });

  test("regression: controlled onChangeMode failure displays inline error banner without switching mode", async () => {
    const app = await open(HARNESS, { width: 760, height: 480, platform: "macos", host: { params: { failSave: true } } });
    await app.waitFor("id:memory-policy-option-strict_approval");
    await app.press("id:memory-policy-option-strict_approval");
    await app.waitFor("id:memory-policy-error");
    expect(app.texts("id:policy-harness-mode").join("")).toBe("current:auto_reversible");
  });
});
