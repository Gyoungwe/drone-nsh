import { expect, test } from "nsh/test";
import { ACCENT_SOFT, capsuleTone, capsuleTones } from "./capsule-tones";
import { getPaletteForPreset } from "./presets";

test("session capsules: sand at rest, deeper on hover, accent-soft with an accent frame when selected, per preset", () => {
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    const p = getPaletteForPreset(preset);
    const t = capsuleTones(preset);
    expect(t.rest.background).toBe(p.surfaceSubtle);
    expect(t.rest.border).toBe(p.border);
    expect(t.hover.background).toBe(p.surfaceHover);
    expect(t.hover.border).toBe(p.borderStrong);
    expect(t.selected.background).toBe(ACCENT_SOFT[preset]);
    expect(t.selected.border).toBe(p.primary);
    expect(t.selected.dot).toBe(p.primary);
    expect(t.selected.background).not.toBe(p.canvas);
  }
  expect(ACCENT_SOFT["warm-alabaster"]).not.toBe(ACCENT_SOFT["light-glass"]);
  expect(capsuleTone(true, true)).toEqual(capsuleTones().selected);
  expect(capsuleTone(false, true)).toEqual(capsuleTones().hover);
  expect(capsuleTone(false, false)).toEqual(capsuleTones().rest);
});
