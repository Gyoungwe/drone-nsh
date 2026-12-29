import { View } from "nsh";
import { motionFadeAllowed, motionTransition } from "../motion";
import { palette } from "../theme";

export type ScrollFadeEdge = "none" | "bottom" | "both";
export type ScrollFadeSurfaceTone = "chrome" | "canvas" | "surface";

export const SCROLL_FADE_HEIGHT = { viewportBottom: 28, listBottom: 20, top: 14 } as const;
export const SCROLL_FADE_THRESHOLD = 4;
export const SCROLL_FADE_RIGHT_INSET = 6;

export interface ScrollFadeVisibility {
  readonly showTop: boolean;
  readonly showBottom: boolean;
}

export function computeScrollFadeVisibility(
  contentHeight: number,
  viewportHeight: number,
  offsetY: number,
  edgeFade: ScrollFadeEdge,
): ScrollFadeVisibility {
  if (edgeFade === "none" || viewportHeight <= 0 || contentHeight <= 0) {
    return { showTop: false, showBottom: false };
  }
  const maxOffset = contentHeight - viewportHeight;
  if (maxOffset <= SCROLL_FADE_THRESHOLD) {
    return { showTop: false, showBottom: false };
  }
  const safeOffset = Number.isFinite(offsetY) ? Math.min(maxOffset, Math.max(0, offsetY)) : 0;
  return {
    showTop: edgeFade === "both" && safeOffset > SCROLL_FADE_THRESHOLD,
    showBottom: maxOffset - safeOffset > SCROLL_FADE_THRESHOLD,
  };
}

function parseSurfaceColor(raw: string): { r: number; g: number; b: number; a: number } | null {
  const s = raw.trim();
  if (s.startsWith("#")) {
    const h = s.slice(1);
    const e = h.length === 3 ? `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}` : h;
    if (e.length !== 6 && e.length !== 8) return null;
    const r = Number.parseInt(e.slice(0, 2), 16), g = Number.parseInt(e.slice(2, 4), 16), b = Number.parseInt(e.slice(4, 6), 16);
    const a = e.length === 8 ? Number.parseInt(e.slice(6, 8), 16) / 255 : 1;
    return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null;
  }
  const m = s.match(/^(?:rgb|rgba)\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (!m) return null;
  const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]), a = m[4] !== undefined ? Number(m[4]) : 1;
  return [r, g, b, a].every(Number.isFinite) ? { r, g, b, a } : null;
}

const formatRgba = (r: number, g: number, b: number, a: number) => `${"rgb"}a(${r}, ${g}, ${b}, ${a})`;

/** Dynamically derives dual-theme top/bottom fade linear-gradient from active `palette()`. */
export function resolveScrollFadeGradient(edge: "top" | "bottom", surfaceTone: ScrollFadeSurfaceTone = "chrome"): string {
  const p = palette();
  const raw = surfaceTone === "canvas" ? p.canvas : surfaceTone === "surface" ? p.surface : p.chromeSurface;
  const parsed = parseSurfaceColor(raw);
  if (!parsed) {
    return edge === "top" ? `linear-gradient(180deg, ${raw} 0%, transparent 100%)` : `linear-gradient(180deg, transparent 0%, ${raw} 100%)`;
  }
  const solidAlpha = parsed.a < 1 ? Math.min(0.92, Number((parsed.a + 0.04).toFixed(2))) : 1;
  const clear = formatRgba(parsed.r, parsed.g, parsed.b, 0);
  const solid = formatRgba(parsed.r, parsed.g, parsed.b, solidAlpha);
  return edge === "top" ? `linear-gradient(180deg, ${solid} 0%, ${clear} 100%)` : `linear-gradient(180deg, ${clear} 0%, ${solid} 100%)`;
}

export interface ScrollFadeMaskProps {
  readonly edge: "top" | "bottom";
  readonly visible: boolean;
  readonly surfaceTone?: ScrollFadeSurfaceTone;
  readonly height?: number;
  readonly rightInset?: number;
  readonly testID?: string;
}

/** Zero-Canvas declarative top/bottom edge fade mask for scroll viewports (pointer-transparent). */
export function ScrollFadeMask(props: ScrollFadeMaskProps) {
  const h = () => props.height ?? (props.edge === "top" ? SCROLL_FADE_HEIGHT.top : SCROLL_FADE_HEIGHT.viewportBottom);
  return (
    <View
      testID={props.testID}
      accessibilityElementsHidden={true}
      style={{
        position: "absolute", left: 0, right: props.rightInset ?? SCROLL_FADE_RIGHT_INSET,
        ...(props.edge === "top" ? { top: 0 } : { bottom: 0 }),
        height: h(), pointerEvents: "none",
        backgroundImage: resolveScrollFadeGradient(props.edge, props.surfaceTone),
        opacity: props.visible ? 1 : 0,
        ...(motionFadeAllowed() ? motionTransition("opacity", "micro") : {}),
      }}
    />
  );
}
