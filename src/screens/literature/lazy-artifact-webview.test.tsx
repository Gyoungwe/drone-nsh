import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/literature/__lazy_webview_inline_harness__.tsx";

describe("LazyArtifactWebView inline SVG ready state & picker activation", () => {
  test("inline HTML/SVG settles to ready without onLoad and preserves ready across unrelated re-renders", async () => {
    const app = await open(HARNESS, {
      width: 960,
      height: 640,
      platform: "macos",
    });

    await app.waitFor("id:inline-svg-webview");
    await app.waitFor("id:lazy-webview-status");

    // Settles from loading -> ready automatically for inline HTML/SVG
    await app.waitUntil(() => {
      const txt = app.texts().join("\n");
      return txt.includes("就绪") || txt.includes("Ready");
    }, { timeout: 1500 });

    // Unrelated signal updates producing the same pdfHtml string MUST NOT reset loadState to loading
    await app.press("id:harness-bump-tick");
    await app.wait(30);
    const afterBump = app.texts().join("\n");
    expect(afterBump).toContain("bump:1");
    expect(afterBump.includes("就绪") || afterBump.includes("Ready")).toBe(true);

    // Toggling elementPickerActive and updating extraBridgeJs succeed cleanly while ready,
    // and onReady fires strictly once per pdfHtml lifecycle (P2-2 idempotency)
    await app.press("id:harness-toggle-picker");
    await app.press("id:harness-bump-bridge");
    await app.wait(30);
    const finalText = app.texts().join("\n");
    expect(finalText).toContain("picker:on");
    expect(finalText).toContain("bridge:2");
    expect(finalText).toContain("ready:1");
  });
});
