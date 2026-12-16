import type { ViewStyle } from "nsh";
import { LIGHT_GLASS_PALETTE, WARM_ALABASTER_PALETTE, type SemanticPalette } from "./tokens";

/**
 * Glass-stillness rule (Item 509): any surface that moves, scales, follows
 * the pointer or slides in must NOT sample its backdrop. This builder makes an
 * opaque, filter-free material from an explicit allow-list of semantic color
 * properties — never by spreading `surfaceProps()` and overriding — so no
 * backdrop filter, glass effect or glass tint can leak through.
 *
 * Public reactive wrappers (`motionSurface`, `floatingSolid`, `pillTrack`)
 * live in `presets.ts`, next to the active-preset signal.
 */
export type MotionSurfaceKind = "floating" | "pill" | "card" | "chip";

/** The only style keys a motion surface may carry. */
export const MOTION_SURFACE_KEYS: readonly string[] = Object.freeze(["backgroundColor", "borderColor"]);

function pick(style: Record<string, string>): ViewStyle {
  const out: Record<string, string> = {};
  for (const key of MOTION_SURFACE_KEYS) {
    const v = style[key];
    if (typeof v === "string") out[key] = v;
  }
  return out as ViewStyle;
}

/** Pure builder: solid material of `kind` for a preset (`"light-glass"` or matte). */
export function buildMotionSurface(kind: MotionSurfaceKind, lightGlass: boolean): ViewStyle {
  const p: SemanticPalette = lightGlass ? LIGHT_GLASS_PALETTE : WARM_ALABASTER_PALETTE;
  switch (kind) {
    case "floating":
      return pick({ backgroundColor: p.popover, borderColor: lightGlass ? p.border : p.borderStrong });
    case "pill":
      return pick({ backgroundColor: p.popover, borderColor: p.border });
    case "card":
      return pick({ backgroundColor: p.stageCard, borderColor: p.border });
    case "chip":
      return pick({ backgroundColor: p.surfaceSubtle, borderColor: p.border });
  }
}
