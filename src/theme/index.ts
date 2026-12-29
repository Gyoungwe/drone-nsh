import { activeSemanticPalette } from "./presets";
import type { SemanticPalette } from "./tokens";

export * from "./accent-palettes";
export * from "./activity-colors";
export * from "./attachment-tones";
export * from "./bot-avatar-prefs";
export * from "./breakpoints";
export * from "./capsule-tones";
export * from "./editorial-markdown";
export * from "./focus";
export * from "./motion-surface";
export * from "./presets";
export * from "./project-swatch";
export * from "./reading";
export * from "./space";
export * from "./tokens";
export * from "./typography";

/** Reactive semantic palette accessor driven by `droneThemePreset()`. */
export function palette(): SemanticPalette {
  return activeSemanticPalette();
}
