import { platform, setColorScheme, setTheme, signal, Storage, type Theme, type ViewStyle } from "nsh";
import { hydrateMotionPreference } from "../motion/env";
import {
  applyAccentToPalette,
  droneAccentPaletteOverride,
  resetAccentAndDensityForTests,
  setDroneAccentPaletteOverride,
} from "./accent-palettes";
import { hydrateBotAvatarPrefs } from "./bot-avatar-prefs";
import {
  LIGHT_GLASS_PALETTE,
  RADIUS,
  WARM_ALABASTER_PALETTE,
  type SemanticPalette,
  type TerminalThemeTokens,
} from "./tokens";
import { buildMotionSurface, type MotionSurfaceKind } from "./motion-surface";
import {
  DEFAULT_DRONE_FONT_SIZE,
  hydrateFontSize,
  resetFontSizeForTests,
  type DroneFontSize,
} from "./typography";
export {
  DEFAULT_DRONE_FONT_SIZE,
  DRONE_FONT_SIZES,
  FONT_SIZE_STORAGE_KEY,
  droneFontSize,
  fontScale,
  isValidDroneFontSize,
  parseStoredFontSize,
  scaledFontSize,
  setDroneFontSize,
  stepDroneFontSize,
  type DroneFontSize,
} from "./typography";

export type DroneThemePreset = "light-glass" | "warm-alabaster";
export type SurfaceRole =
  | "chrome"
  | "floating"
  | "pill"
  | "stage"
  | "card"
  | "panel"
  | "floatingSolid"
  | "pillTrack";

export const THEME_PRESET_STORAGE_KEY = "drone.appearance.themePreset";

/** Parse OS major version safely (returns NaN when unavailable). */
export function parseOsMajorVersion(version: string | undefined): number {
  if (!version) return Number.NaN;
  const match = version.trim().match(/^(\d+)/);
  return match ? Number.parseInt(match[1]!, 10) : Number.NaN;
}

/** Whether the current OS supports native macOS 26+ Liquid Glass by default. */
export function isMacOsLiquidGlassSupported(
  os: string | undefined = platform?.os,
  version: string | undefined = platform?.version,
): boolean {
  if (os !== "macos") return false;
  const major = parseOsMajorVersion(version);
  return Number.isFinite(major) && major >= 26;
}

/** Resolve platform default theme preset: macOS 26+ -> light-glass; others -> warm-alabaster. */
export function resolveDefaultThemePreset(
  os?: string,
  version?: string,
): DroneThemePreset {
  return isMacOsLiquidGlassSupported(os, version) ? "light-glass" : "warm-alabaster";
}

export function isValidThemePreset(value: unknown): value is DroneThemePreset {
  return value === "light-glass" || value === "warm-alabaster";
}

export function getPaletteForPreset(preset: DroneThemePreset): SemanticPalette {
  const base = preset === "light-glass" ? LIGHT_GLASS_PALETTE : WARM_ALABASTER_PALETTE;
  return applyAccentToPalette(base, droneAccentPaletteOverride());
}

/** Reactive or explicit low-glare terminal palette matching the active theme. */
export function terminalTheme(preset: DroneThemePreset = activePreset()): TerminalThemeTokens {
  return getPaletteForPreset(preset).terminalTheme;
}

/** Build the NSH native `Theme` (`cssVars`) for the active Drone preset. */
export function buildDroneNshTheme(preset: DroneThemePreset = droneThemePreset()): Theme {
  const p = getPaletteForPreset(preset);
  const lightVars = {
    background: p.canvas,
    foreground: p.ink,
    card: p.surface,
    "card-foreground": p.ink,
    popover: p.popover,
    "popover-foreground": p.ink,
    primary: p.primary,
    "primary-foreground": p.primaryForeground,
    secondary: p.secondary,
    "secondary-foreground": p.secondaryForeground,
    muted: p.surfaceSubtle,
    "muted-foreground": p.inkMuted,
    accent: p.surfaceHover,
    "accent-foreground": p.ink,
    destructive: p.destructive,
    border: p.border,
    input: p.borderStrong,
    ring: p.primary,
    sidebar: p.chromeSurface,
    "sidebar-foreground": p.ink,
    "sidebar-border": p.border,
    "sidebar-accent": p.surfaceHover,
    "sidebar-accent-foreground": p.ink,
    "sidebar-primary": p.primary,
    "sidebar-primary-foreground": p.primaryForeground,
    "sidebar-ring": p.primary,
    "chart-1": p.chartSeries[0],
    "chart-2": p.chartSeries[1],
    "chart-3": p.chartSeries[2],
    "chart-4": p.chartSeries[3],
    "chart-5": p.chartSeries[4],
  };
  return {
    cssVars: {
      theme: {
        radius: `${RADIUS.control}px`,
      },
      light: lightVars,
      dark: lightVars,
    },
  };
}

const activePreset = signal<DroneThemePreset>(resolveDefaultThemePreset());
const paletteOverride = signal<SemanticPalette | null>(null);
let themeBootstrapped = false;
let userHasChosenPreset = false;

/** Reactive accessor for the active Drone theme preset. */
export function droneThemePreset(): DroneThemePreset {
  return activePreset();
}

/** Reactive semantic palette accessor driven by `droneThemePreset()`. */
export function activeSemanticPalette(): SemanticPalette {
  return paletteOverride() ?? getPaletteForPreset(activePreset());
}

/** Override the active semantic palette in harnesses/tests (e.g. true dark mode verification). */
export function setPaletteOverrideForTests(override: SemanticPalette | null): void {
  paletteOverride.set(override);
}

/**
 * Switch the active theme preset with 0-restart instant reactivity:
 * updates the signal, applies NSH runtime `setTheme(...)`, and persists to `Storage`.
 */
export function setDroneThemePreset(
  preset: DroneThemePreset,
  options?: { persist?: boolean },
): void {
  userHasChosenPreset = true;
  activePreset.set(preset);
  try {
    setTheme(buildDroneNshTheme(preset));
    setColorScheme("light");
  } catch {
    // Allow pure unit-test environments without native theme runtime
  }
  if (options?.persist !== false) {
    try {
      void Storage.setItem(THEME_PRESET_STORAGE_KEY, preset).catch(() => {});
    } catch {
      // Ignore storage failures in restricted test environments
    }
  }
}

/** Initialize theme runtime and hydrate persisted user preference asynchronously. */
export function applyDroneTheme(): void {
  if (!themeBootstrapped) {
    themeBootstrapped = true;
    try {
      setTheme(buildDroneNshTheme(activePreset()));
      setColorScheme("light");
    } catch {
      // Safe fallback when invoked outside native runtime
    }
    try {
      void Storage.getItem(THEME_PRESET_STORAGE_KEY)
        .then((saved) => {
          if (userHasChosenPreset) return;
          if (isValidThemePreset(saved) && saved !== activePreset()) {
            activePreset.set(saved);
            try {
              setTheme(buildDroneNshTheme(saved));
              setColorScheme("light");
            } catch {
              // Ignore in headless unit tests
            }
          }
        })
        .catch(() => {});
      hydrateFontSize();
      hydrateMotionPreference();
      hydrateBotAvatarPrefs();
    } catch {
      // Ignore storage unavailability
    }
  }
}

/** Apply botanical accent palette live (0-restart) and sync NSH native theme CSS vars. */
export function applyDroneAccentPalette(
  accent: import("../client/protocol.generated").UiAccentPalette | null,
): void {
  setDroneAccentPaletteOverride(accent);
  try {
    setTheme(buildDroneNshTheme(activePreset()));
    setColorScheme("light");
  } catch {
    // Allow pure unit-test environments without native theme runtime
  }
}

/** Reset internal bootstrap state for deterministic unit tests. */
export function resetThemeStateForTests(
  preset?: DroneThemePreset,
  fontSize: DroneFontSize = DEFAULT_DRONE_FONT_SIZE,
): void {
  themeBootstrapped = false;
  userHasChosenPreset = false;
  paletteOverride.set(null);
  resetAccentAndDensityForTests();
  activePreset.set(preset ?? resolveDefaultThemePreset());
  resetFontSizeForTests(fontSize);
}

/** Outer shell backdrop style (soft atmospheric gradient in light-glass, warm linen in warm-alabaster). */
export function shellBackdropStyle(preset: DroneThemePreset = activePreset()): ViewStyle {
  const override = paletteOverride();
  if (!override && preset === "light-glass") {
    return {
      backgroundColor: LIGHT_GLASS_PALETTE.shellBackdrop,
      backgroundImage: LIGHT_GLASS_PALETTE.shellBackdropGradient,
    };
  }
  return {
    backgroundColor: (override ?? WARM_ALABASTER_PALETTE).shellBackdrop,
  };
}

/**
 * Unified material helper for shell chrome, interactive pills, floating overlays,
 * reading stage, and secondary cards.
 *
 * Redline: `stage` intentionally NEVER uses transparent Liquid Glass so long-form
 * reading, PDF annotation, and code review remain crisp and low-glare.
 */
export function surfaceProps(
  role: SurfaceRole,
  preset: DroneThemePreset = activePreset(),
): ViewStyle {
  if (role === "floatingSolid") return buildMotionSurface("floating", preset === "light-glass");
  if (role === "pillTrack") {
    // One static glass track: same material as `pill` minus `interactive`
    // (no pointer-driven glass swelling); it must never move.
    const pill = surfaceProps("pill", preset);
    return preset === "light-glass" ? { ...pill, glassEffect: "regular" } : pill;
  }
  const override = paletteOverride();
  if (!override && preset === "light-glass") {
    switch (role) {
      case "chrome":
        return {
          backgroundColor: LIGHT_GLASS_PALETTE.chromeSurface,
          glassEffect: "regular",
          glassTintColor: "rgba(250, 248, 243, 0.44)",
          backdropFilter: "blur(20px)",
          borderColor: "rgba(255, 255, 255, 0.68)",
        };
      case "floating":
        return {
          backgroundColor: LIGHT_GLASS_PALETTE.popover,
          glassEffect: "regular",
          glassTintColor: "rgba(251, 250, 247, 0.80)",
          backdropFilter: "blur(22px)",
          borderColor: LIGHT_GLASS_PALETTE.border,
        };
      case "pill":
        return {
          backgroundColor: "rgba(250, 248, 243, 0.92)",
          glassEffect: "regular interactive",
          glassTintColor: "rgba(252, 250, 246, 0.56)",
          backdropFilter: "blur(18px)",
          borderColor: LIGHT_GLASS_PALETTE.border,
        };
      case "stage":
      case "panel":
        return {
          backgroundColor: LIGHT_GLASS_PALETTE.stageCard,
          borderColor: LIGHT_GLASS_PALETTE.border,
        };
      case "card":
        return {
          backgroundColor: LIGHT_GLASS_PALETTE.surface,
          borderColor: LIGHT_GLASS_PALETTE.border,
        };
    }
  }

  // warm-alabaster (or harness palette override): pure matte surfaces (zero glassEffect)
  const p = override ?? WARM_ALABASTER_PALETTE;
  switch (role) {
    case "chrome":
      return { backgroundColor: p.chromeSurface, borderColor: p.border };
    case "floating":
      return { backgroundColor: p.popover, borderColor: p.borderStrong };
    case "pill":
      return { backgroundColor: p.surfaceSubtle, borderColor: p.border };
    case "stage":
    case "panel":
      return { backgroundColor: p.stageCard, borderColor: p.border };
    case "card":
      return { backgroundColor: p.surface, borderColor: p.border };
  }
}

/** Filter-free solid material for anything that moves (allow-listed colors only). */
export function motionSurface(
  kind: MotionSurfaceKind = "floating",
  preset: DroneThemePreset = activePreset(),
): ViewStyle {
  return buildMotionSurface(kind, preset === "light-glass");
}

/** `surfaceProps("floatingSolid")`: opaque twin of `floating` for toasts, tooltips, sheets. */
export function floatingSolid(preset: DroneThemePreset = activePreset()): ViewStyle {
  return surfaceProps("floatingSolid", preset);
}

/** `surfaceProps("pillTrack")`: the single static glass rail under a sliding solid pill. */
export function pillTrack(preset: DroneThemePreset = activePreset()): ViewStyle {
  return surfaceProps("pillTrack", preset);
}

/** Unified floating panel card shell shared by sidebar, dock groups, and right inspector. */
export function panelCardStyle(preset: DroneThemePreset = activePreset()): ViewStyle {
  return {
    ...surfaceProps("panel", preset),
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    overflow: "hidden",
  };
}
