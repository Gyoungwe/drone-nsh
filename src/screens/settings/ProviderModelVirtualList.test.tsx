import { describe, expect, open, test } from "nsh/test";
import {
  shouldVirtualizeProviderModels,
  VIRTUAL_MODEL_LIST_THRESHOLD,
} from "./ProviderModelVirtualList";

describe("ProviderModelVirtualList & default-collapsed providers (Perf P2)", () => {
  test("switches to virtualized <List> strictly above threshold (30 models)", () => {
    expect(VIRTUAL_MODEL_LIST_THRESHOLD).toBe(30);
    expect(shouldVirtualizeProviderModels(0)).toBe(false);
    expect(shouldVirtualizeProviderModels(30)).toBe(false);
    expect(shouldVirtualizeProviderModels(31)).toBe(true);
    expect(shouldVirtualizeProviderModels(200)).toBe(true);
  });

  test("keeps 200-model provider collapsed by default and virtualizes when expanded", async () => {
    const app = await open(
      "../../../tests/harnesses/screens/settings/__provider_models_virtual_harness__.tsx",
      {
        width: 1080,
        height: 820,
        platform: "macos",
      },
    );

    await app.waitFor("id:settings-tab-providers");
    await app.waitFor("id:provider-collapse-openrouter");
    await app.waitFor("id:provider-collapse-anthropic");

    // Both providers MUST start collapsed by default (zero model capsules mounted initially)
    expect(app.shows("id:provider-models-list-openrouter")).toBe(false);
    expect(app.shows("id:provider-models-list-anthropic")).toBe(false);

    // Expand 200-model OpenRouter provider -> triggers virtualized <List>
    await app.press("id:provider-collapse-openrouter");
    await app.waitFor("id:provider-models-virtual-list-openrouter");
    await app.waitFor("id:settings-model-toggle-model-001");

    // Far-off model #200 must NOT be mounted at scroll offset 0
    expect(app.shows("id:settings-model-toggle-model-200")).toBe(false);

    // Toggling model checkbox and opening inline context editor work inside virtualized <List>
    await app.press("id:settings-model-toggle-model-001");
    await app.waitUntil(() => app.texts().join("\n").includes("toggles:1"));
    await app.press("id:settings-model-ctx-model-001");
    await app.waitFor("id:settings-model-editor-model-001");

    // Expand small Anthropic provider (2 models <= 30) -> renders inline without virtual <List>
    await app.press("id:provider-collapse-anthropic");
    await app.waitFor("id:provider-models-list-anthropic");
    expect(app.shows("id:provider-models-virtual-list-anthropic")).toBe(false);
    await app.waitFor("id:settings-model-toggle-claude-sonnet-4");
  });
});
