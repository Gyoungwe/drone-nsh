import { describe, expect, open, test } from "nsh/test";

const HARNESS = "../../../tests/harnesses/screens/settings/__s3_32b_harness__.tsx";

describe("Settings full-width layout & single-layer cards (#544 round 5)", () => {
  test("nav rail sits flush on the left edge and content fills the rest of a wide window", async () => {
    const app = await open(HARNESS, {
      width: 1680,
      height: 900,
      platform: "macos",
      host: { params: { initialTab: "usage" } },
    });
    await app.waitFor("id:settings-left-nav");
    const screen = app.layout("id:screen-settings")!;
    const nav = app.layout("id:settings-left-nav")!;
    const column = app.layout("id:settings-content-column")!;

    // Rail is pinned to the pane's left edge (no centered dead space) at a fixed width.
    expect(Math.abs(nav.x - screen.x)).toBeLessThanOrEqual(1);
    expect(nav.width).toBe(220);
    // Canvas domains use the full remaining width (minus symmetric padding).
    expect(column.x).toBeGreaterThan(nav.x + nav.width);
    expect(column.width).toBeGreaterThan(1300);
    const rightGap = screen.x + screen.width - (column.x + column.width);
    const leftGap = column.x - (nav.x + nav.width);
    expect(Math.abs(rightGap - leftGap)).toBeLessThanOrEqual(2);
  });

  test("Appearance and About tabs wrap every block in one aligned card and cap the form column", async () => {
    for (const [tab, ids] of [
      ["appearance", ["id:settings-section-appearance", "id:settings-section-session"]],
      ["about", ["id:settings-updates-card", "id:settings-fastbrain-card"]],
    ] as const) {
      const app = await open(HARNESS, {
        width: 1680,
        height: 1000,
        platform: "macos",
        host: { params: { initialTab: tab } },
      });
      for (const id of ids) await app.waitFor(id);
      const column = app.layout("id:settings-content-column")!;
      expect(column.width).toBeLessThanOrEqual(1040);
      for (const id of ids) {
        const box = app.layout(id)!;
        expect(Math.abs(box.x - column.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(box.width - column.width)).toBeLessThanOrEqual(1);
      }
      if (tab === "about") {
        // Technical facts collapse to one muted meta line instead of tag pills.
        await app.waitFor("id:updates-meta-line");
        await app.waitFor("id:updates-install-method");
      }
    }
  });

  test("nested blocks inside cards are borderless insets (no card-in-card)", async () => {
    const app = await open(HARNESS, {
      width: 1680,
      height: 1000,
      platform: "macos",
      host: { params: { initialTab: "about", layaInitial: "ready" } },
    });
    await app.waitFor("id:settings-fastbrain-card");
    await app.waitFor("id:assistance-mode");
    await app.waitFor("id:settings-local-laya-panel");
    const panel = app.layout("id:settings-local-laya-panel")!;
    const card = app.layout("id:settings-fastbrain-card")!;
    expect(panel.x).toBeGreaterThan(card.x);
    expect(panel.x + panel.width).toBeLessThan(card.x + card.width);
  });
});
