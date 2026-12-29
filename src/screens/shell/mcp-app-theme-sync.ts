import type { McpAppThemeMode } from "../../client";
import { accentSoft, droneThemePreset, palette, type DroneThemePreset } from "../../theme";

const ALLOWED_VAR_RE = /^--(?:agys|canvas|drone)-[a-z0-9-]+$/i;
const SAFE_VALUE_RE = /^[#a-zA-Z0-9(),.%\s/_-]{1,120}$/;
const UNSAFE_VALUE_RE = /(?:url\s*\(|expression\s*\(|javascript:|data:|@import|<|>|;|\{|\})/i;

export interface McpAppThemeTokens {
  readonly mode: McpAppThemeMode;
  readonly preset: "warm-alabaster" | "soft-light-glass";
  readonly canvas: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly ink: string;
  readonly inkMuted: string;
  readonly border: string;
  readonly primary: string;
  readonly accentSoft: string;
}

export interface McpAppThemeSyncMessage {
  readonly type: "sidecar:theme";
  readonly preset: "warm-alabaster" | "soft-light-glass";
  readonly theme: McpAppThemeTokens;
  readonly variables: Readonly<Record<string, string>>;
}

/** Maps Drone's active preset (`warm-alabaster` | `light-glass`) to MCP App `McpAppThemeMode`. */
export function resolveMcpAppThemeMode(preset: DroneThemePreset = droneThemePreset()): McpAppThemeMode {
  return preset === "light-glass" ? "glass" : "warm";
}

function sanitizeVars(raw: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const [key, val] of Object.entries(raw)) {
    if (!ALLOWED_VAR_RE.test(key)) continue;
    const trimmed = val.trim();
    if (!trimmed || !SAFE_VALUE_RE.test(trimmed) || UNSAFE_VALUE_RE.test(trimmed)) continue;
    out[key] = trimmed;
  }
  return out;
}

/** Builds allowlisted Warm Alabaster / Soft Light Glass CSS variables for MCP App sandboxes. */
export function buildMcpAppThemeVariables(mode: McpAppThemeMode = resolveMcpAppThemeMode()): Readonly<Record<string, string>> {
  const p = palette();
  const soft = accentSoft(mode === "glass" ? "light-glass" : "warm-alabaster");
  return sanitizeVars({
    "--canvas-bg": p.canvas,
    "--canvas-surface": p.surface,
    "--canvas-ink": p.ink,
    "--canvas-muted": p.inkMuted,
    "--canvas-border": p.border,
    "--agys-primary": p.primary,
    "--agys-primary-soft": soft,
    "--agys-accent": p.primary,
    "--agys-danger": p.destructive,
    "--agys-warning": p.warn,
    "--agys-radius-panel": "14px",
    "--agys-radius-control": "8px",
    "--drone-canvas": p.canvas,
    "--drone-surface": p.surface,
    "--drone-surface-subtle": p.surfaceSubtle,
    "--drone-ink": p.ink,
    "--drone-ink-muted": p.inkMuted,
    "--drone-border": p.border,
    "--drone-primary": p.primary,
    "--drone-accent": p.primary,
    "--drone-theme-mode": mode,
  });
}

/** Builds the structured `sidecar:theme` postMessage payload synced to an MCP App WebView. */
export function buildMcpAppThemePayload(mode: McpAppThemeMode = resolveMcpAppThemeMode()): McpAppThemeSyncMessage {
  const p = palette();
  const preset = mode === "glass" ? "soft-light-glass" : "warm-alabaster";
  const soft = accentSoft(mode === "glass" ? "light-glass" : "warm-alabaster");
  return {
    type: "sidecar:theme",
    preset,
    theme: {
      mode,
      preset,
      canvas: p.canvas,
      surface: p.surface,
      surfaceSubtle: p.surfaceSubtle,
      ink: p.ink,
      inkMuted: p.inkMuted,
      border: p.border,
      primary: p.primary,
      accentSoft: soft,
    },
    variables: buildMcpAppThemeVariables(mode),
  };
}

/** Builds the theme context block injected into MCP App `ui/initialize` hostContext. */
export function buildMcpAppInitializeThemeContext(mode: McpAppThemeMode = resolveMcpAppThemeMode()): {
  readonly theme: "warm-alabaster" | "soft-light-glass";
  readonly styles: { readonly variables: Readonly<Record<string, string>> };
} {
  return {
    theme: mode === "glass" ? "soft-light-glass" : "warm-alabaster",
    styles: { variables: buildMcpAppThemeVariables(mode) },
  };
}

/** Pushes current Drone Quiet Monochrome theme tokens to a live MCP App WebView via `postMessage`. */
export function syncMcpAppThemeToWebView(
  postMessage: ((data: string) => void) | undefined,
  mode: McpAppThemeMode = resolveMcpAppThemeMode(),
): boolean {
  if (!postMessage) return false;
  postMessage(JSON.stringify(buildMcpAppThemePayload(mode)));
  return true;
}
