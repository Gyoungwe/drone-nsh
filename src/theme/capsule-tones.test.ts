import { expect, test } from "nsh/test";
import {
  ACCENT_SOFT,
  buildInsectIconUri,
  capsuleTone,
  capsuleTones,
  contrastRatio,
  INSECT_BODY_MIN_CONTRAST,
  insectTone,
  mixHex,
} from "./capsule-tones";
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

test("insect member tones derive from each preset's tokens and stay legible on canvas and surface", () => {
  expect(mixHex("#000000", "#FFFFFF", 0.5)).toBe("#808080");
  expect(Math.round(contrastRatio("#000000", "#FFFFFF") * 100)).toBe(2100);
  const ids = ["scheduler", "@coordinator", "hic-scaffold", "busco-qc", "verifier", "bee", "downloader", "mantis", "x"];
  for (const preset of ["warm-alabaster", "light-glass"] as const) {
    const p = getPaletteForPreset(preset);
    expect(insectTone("scheduler", preset).body).toBe(p.primary);
    expect(insectTone("@Coordinator ", preset)).toEqual(insectTone("coordinator", preset));
    for (const id of ids) {
      const tone = insectTone(id, preset);
      expect(contrastRatio(tone.body, p.canvas)).toBeGreaterThanOrEqual(INSECT_BODY_MIN_CONTRAST);
      expect(contrastRatio(tone.body, tone.wing)).toBeGreaterThanOrEqual(3);
      const uri = decodeURIComponent(buildInsectIconUri(id, preset));
      expect(uri).toContain(`fill='${tone.wing}'`);
      expect(uri).toContain(`fill='${tone.body}'`);
    }
  }
  // Each preset tints its own glyphs; the cache never hands one preset's icon to the other.
  expect(buildInsectIconUri("scheduler", "warm-alabaster")).not.toBe(buildInsectIconUri("scheduler", "light-glass"));
  expect(buildInsectIconUri("hic-scaffold", "light-glass")).toBe(buildInsectIconUri("@hic-scaffold", "light-glass"));
});
