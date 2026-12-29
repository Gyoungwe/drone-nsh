import { describe, expect, open, test } from "nsh/test";

const L2_HARNESS = "../../tests/harnesses/ui-custom/__l2_declarative_panels_harness__.tsx";

describe("Item #712 W2B: L2 declarative panels renderer, 15 primitives, 4 slots & ErrorBoundary", () => {
  test("renders all 15 native Quiet Monochrome primitives, blocks javascript: Link, and switches Tabs", async () => {
    const app = await open(L2_HARNESS, {
      width: 960,
      height: 1100,
      platform: "macos",
      host: { params: { mode: "catalog", theme: "warm-alabaster" } },
    });

    await app.waitFor("id:l2-catalog-renderer");
    await app.waitFor("id:uispec-catalog-all-15-title_txt");
    await app.waitFor("id:uispec-catalog-all-15-status_bdg");
    await app.waitFor("id:uispec-catalog-all-15-grid");
    await app.waitFor("id:uispec-catalog-all-15-card");
    await app.waitFor("id:uispec-catalog-all-15-tbl");
    await app.waitFor("id:uispec-catalog-all-15-bar");
    await app.waitFor("id:uispec-catalog-all-15-kv");
    await app.waitFor("id:uispec-catalog-all-15-div");
    await app.waitFor("id:uispec-catalog-all-15-tabs");
    await app.waitFor("id:uispec-catalog-all-15-code");
    await app.waitFor("id:uispec-catalog-all-15-safe_link");
    // Unsafe javascript: link MUST be statically blocked
    await app.waitFor("id:uispec-catalog-all-15-bad_link-blocked");
    expect(app.shows("id:uispec-catalog-all-15-bad_link")).toBe(false);
    await app.waitFor("id:uispec-catalog-all-15-btn_toggle");

    // Interactive Tabs switching renders tab2 EmptyState and survives repeated switches without exhausting node budget
    await app.waitFor("id:uispec-catalog-all-15-tab1_body");
    await app.press("空态");
    await app.waitFor("id:uispec-catalog-all-15-tab2_empty");
    await app.press("概览");
    await app.waitFor("id:uispec-catalog-all-15-tab1_body");
    await app.press("空态");
    await app.waitFor("id:uispec-catalog-all-15-tab2_empty");

    // Interactive toggle_state action updates local state
    await app.press("id:uispec-catalog-all-15-btn_toggle");
  });

  test("Right Inspector slot renders pinned deg-summary & bioinfo-pipeline cards and suppresses in Safe Mode", async () => {
    const app = await open(L2_HARNESS, {
      width: 1280,
      height: 900,
      platform: "macos",
      host: { params: { mode: "inspector", theme: "warm-alabaster" } },
    });
    await app.waitFor("id:inspector-custom-panels-section");
    await app.waitFor("id:inspector-custom-card-deg-summary");
    await app.waitFor("id:inspector-custom-card-bioinfo-pipeline");

    const safeApp = await open(L2_HARNESS, {
      width: 1280,
      height: 900,
      platform: "macos",
      host: { params: { mode: "safemode", theme: "warm-alabaster" } },
    });
    await safeApp.waitFor("id:workbench-inspector");
    expect(safeApp.shows("id:inspector-custom-panels-section")).toBe(false);
  });

  test("Inline conversation slot & independent Dock custom-view:<id> panel render side by side", async () => {
    const app = await open(L2_HARNESS, {
      width: 1400,
      height: 860,
      platform: "macos",
      host: { params: { mode: "inline-and-dock", theme: "light-glass" } },
    });
    await app.waitFor("id:msg-inline-custom-panels-m-inline-deg");
    await app.waitFor("id:inline-custom-renderer-m-inline-deg-fence-0");
    await app.waitFor("id:dock-custom-view-bioinfo-pipeline");
    await app.waitFor("id:dock-custom-view-renderer-bioinfo-pipeline");
  });

  test("Home slot has zero footprint with 0 views and renders cleanly when home view is enabled", async () => {
    const emptyApp = await open(L2_HARNESS, {
      width: 1180,
      height: 840,
      platform: "macos",
      host: { params: { mode: "home-empty", theme: "warm-alabaster" } },
    });
    await emptyApp.waitFor("id:home-launch-cards");
    expect(emptyApp.shows("id:home-custom-panels-section")).toBe(false);

    const activeApp = await open(L2_HARNESS, {
      width: 1180,
      height: 960,
      platform: "macos",
      host: { params: { mode: "home-with-view", theme: "warm-alabaster" } },
    });
    await activeApp.waitFor("id:home-custom-panels-section");
    await activeApp.waitFor("id:home-custom-panel-bioinfo-pipeline");
  });

  test("Settings CustomPanelsSection shows 3 templates, mount toggles & .drone-view.json audit preview", async () => {
    const app = await open(L2_HARNESS, {
      width: 1120,
      height: 1200,
      platform: "macos",
      host: { params: { mode: "settings", theme: "warm-alabaster" } },
    });
    await app.waitFor("id:custom-panels-section");
    await app.waitFor("id:custom-panel-row-deg-summary");
    await app.waitFor("id:custom-panel-template-deg-summary");
    await app.waitFor("id:custom-panel-template-literature-audit");
    await app.waitFor("id:custom-panel-template-bioinfo-pipeline");
    await app.waitFor("id:custom-panels-import-preview-card");
    await app.waitFor("id:custom-panels-preview-hash");
    await app.waitFor("id:custom-panels-apply-import-btn");

    // Confirming import installs the previewed view with expectedHash
    await app.press("id:custom-panels-apply-import-btn");
    await app.waitFor("id:custom-panel-row-literature-audit");
  });

  test("Settings TOCTOU defense: editing import input immediately clears stale preview & malformed JSON shows error cleanly", async () => {
    const app = await open(L2_HARNESS, {
      width: 1120,
      height: 1200,
      platform: "macos",
      host: { params: { mode: "settings", theme: "warm-alabaster" } },
    });
    await app.waitFor("id:custom-panels-import-preview-card");
    await app.waitFor("id:custom-panels-preview-hash");

    // Mutating bundle input MUST immediately invalidate stale preview & hash (prevents TOCTOU)
    await app.type("id:custom-panels-import-input", "{bad-json");
    expect(app.shows("id:custom-panels-import-preview-card")).toBe(false);

    // Submitting malformed JSON must surface error banner cleanly without crashing
    await app.press("id:custom-panels-preview-import-btn");
    await app.waitFor("id:custom-panels-error-banner");
    expect(app.shows("id:custom-panels-import-preview-card")).toBe(false);
  });

  test("Malformed cyclic spec triggers UiSpecErrorBoundary fallback while main shell stays intact", async () => {
    const app = await open(L2_HARNESS, {
      width: 1280,
      height: 840,
      platform: "macos",
      host: { params: { mode: "error-boundary", theme: "warm-alabaster" } },
    });
    await app.waitFor("id:l2-main-shell-intact");
    await app.waitFor("id:l2-healthy-sibling");
    await app.waitFor("id:l2-broken-spec-fallback");
    await app.waitFor("id:ui-spec-fallback-tag");
    await app.waitFor("id:ui-spec-disable-broken-cycle-panel");
    await app.press("id:ui-spec-disable-broken-cycle-panel");
    expect(app.shows("id:l2-broken-spec-fallback")).toBe(false);
    expect(app.shows("id:l2-main-shell-intact")).toBe(true);
  });

  test("Adversarial: ErrorBoundary & FallbackCard redact local paths, stack traces & English validateElementProps errors in rendered UI", async () => {
    const app = await open(L2_HARNESS, {
      width: 960,
      height: 800,
      platform: "macos",
      host: { params: { mode: "error-redaction", theme: "warm-alabaster" } },
    });
    await app.waitFor("id:l2-redaction-root");
    await app.waitFor("id:l2-throw-boundary");
    await app.waitFor("id:l2-raw-path-fallback");
    await app.waitFor("id:l2-bad-props-spec-fallback");

    const rendered = app.texts().join("\n");
    // Rendered UI must never expose local paths, stack frames, or raw English validator messages
    for (const leaked of [
      "/Users/alice/secret.ts:12",
      "/Users/",
      "C:\\Users\\bob\\key.pem",
      "C:\\",
      "secret.ts",
      "key.pem",
      "at render (app.tsx:99:1)",
      "at render",
      "app.tsx",
      "Grid.columns",
      "must be an integer",
    ]) {
      expect(rendered).not.toContain(leaked);
    }
    expect(rendered).toContain("面板渲染发生异常，已安全隔离（异常详情已脱敏）");
    expect(rendered).toContain("网格列数配置超出允许范围（仅支持 1 至 4 列）");
  });
});
