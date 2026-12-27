import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../tests/harnesses/app/__dock_session_memory_wiring_harness__.tsx";

describe("Item #650 Stage 2A P0-1: DockSessionPanel memoryWiring", () => {
  test("createDockPanelRenderer passes memoryTurnBindings to DockSessionPanel and renders 28px micro-pill and K3 jump bar", async () => {
    const app = await open(HARNESS, { width: 1080, height: 760, platform: "macos" });
    await app.waitFor("id:dock-session-memory-wiring-harness");
    await app.waitFor("id:dock-conversation-sess-dock-1");
    await app.waitFor("id:memory-pill-single");
    expect(app.texts("id:memory-pill-single").join(" ")).toContain("Dock 主路径自动记住偏好");
    await app.waitFor("id:turn-k3-review-jump-bar");
    expect(app.texts("id:turn-k3-review-jump-bar").join(" ")).toContain("1");
  });
});
