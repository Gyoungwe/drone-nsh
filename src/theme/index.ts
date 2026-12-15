import { setColorScheme, setTheme } from "nsh";
import {
  buildDroneNshTheme,
  LIGHT_PALETTE,
  type SemanticPalette,
} from "./tokens";

export * from "./editorial-markdown";
export * from "./tokens";

let themeApplied = false;

/** Apply Drone's Quiet Paper Light theme tokens into NSH runtime and enforce light appearance. */
export function applyDroneTheme(): void {
  if (themeApplied) return;
  setTheme(buildDroneNshTheme());
  setColorScheme("light");
  themeApplied = true;
}

/** Quiet Paper Light semantic palette accessor. */
export function palette(): SemanticPalette {
  return LIGHT_PALETTE;
}
