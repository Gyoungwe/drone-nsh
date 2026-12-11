import { colorScheme, computed, setColorScheme, setTheme, signal } from "nsh";
import {
  buildDroneNshTheme,
  DARK_PALETTE,
  LIGHT_PALETTE,
  type SemanticPalette,
} from "./tokens";

export * from "./tokens";

export type ThemeMode = "light" | "dark" | "system";

const themeModeSignal = signal<ThemeMode>("system");

let themeApplied = false;

/** Apply Drone's Quiet Monochrome v2 theme tokens into NSH runtime once. */
export function applyDroneTheme(): void {
  if (themeApplied) return;
  setTheme(buildDroneNshTheme());
  themeApplied = true;
}

/** Reactive current theme mode preference ("light" | "dark" | "system"). */
export const themeMode = themeModeSignal;

/** Resolved active color scheme ("light" | "dark"), reactive to both user override and OS scheme. */
export const resolvedColorScheme = computed<"light" | "dark">(() => {
  const mode = themeModeSignal();
  return mode === "system" ? colorScheme() : mode;
});

/** Reactive Quiet Monochrome v2 semantic palette for the active color scheme. */
export const palette = computed<SemanticPalette>(() =>
  resolvedColorScheme() === "dark" ? DARK_PALETTE : LIGHT_PALETTE,
);

/** Switch theme mode and synchronize NSH native appearance (`colorScheme`, `dark:` classes, alerts). */
export function setThemeMode(mode: ThemeMode): void {
  applyDroneTheme();
  themeModeSignal.set(mode);
  setColorScheme(mode);
}

/** Cycle between light and dark directly (useful for quick toolbar toggle). */
export function toggleThemeMode(): void {
  setThemeMode(resolvedColorScheme() === "dark" ? "light" : "dark");
}
