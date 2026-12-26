/**
 * Pure mirror helpers for the continuous PDF WebView runtime (scroll rAF+timer fallback,
 * numeric frame zoom geometry, and vw -> --drone-frame-w font-size rewrite).
 */

export const VW_FONT_SIZE_RE = /font-size:\s*([0-9.]+)vw/gi;
export const VW_FONT_SIZE_REPLACEMENT = "font-size:calc($1 * var(--drone-frame-w, 820px) / 100)";

export function rewriteTextLayerVwToFrameVar(html: string): string {
  return String(html || "").replace(VW_FONT_SIZE_RE, VW_FONT_SIZE_REPLACEMENT);
}

export interface FrameZoomStyle {
  readonly width: string;
  readonly minWidth: string;
  readonly maxWidth: string;
  readonly targetPx: number;
}

export function computeFrameZoomStyles(zoom: string): FrameZoomStyle | null {
  if (zoom === "fit") {
    return { width: "100%", minWidth: "0", maxWidth: "820px", targetPx: 0 };
  }
  const n = Number(zoom);
  if (!Number.isFinite(n) || n < 0.5 || n > 2) return null;
  const targetPx = Math.round(820 * n);
  const px = `${targetPx}px`;
  return { width: px, minWidth: px, maxWidth: "none", targetPx };
}

export function resolveFrameWidthVar(clientWidth: number, zoomTargetPx: number): string {
  const w = clientWidth || zoomTargetPx || 820;
  return `${w}px`;
}

export interface ScrollFallbackThrottleOptions {
  readonly requestAnimationFrame?: (cb: () => void) => number;
  readonly cancelAnimationFrame?: (id: number) => void;
  readonly delayMs?: number;
  readonly onFlush: () => void;
}

export function createScrollFallbackThrottle(options: ScrollFallbackThrottleOptions) {
  let rafId = 0;
  let timerId: ReturnType<typeof setTimeout> | 0 = 0;
  const delayMs = options.delayMs ?? 80;

  const flush = () => {
    if (rafId && options.cancelAnimationFrame) options.cancelAnimationFrame(rafId);
    if (timerId) clearTimeout(timerId);
    rafId = 0;
    timerId = 0;
    options.onFlush();
  };

  return {
    trigger: () => {
      if (rafId || timerId) return;
      if (options.requestAnimationFrame) rafId = options.requestAnimationFrame(flush);
      timerId = setTimeout(flush, delayMs);
    },
    isPending: () => Boolean(rafId || timerId),
    cancel: () => {
      if (rafId && options.cancelAnimationFrame) options.cancelAnimationFrame(rafId);
      if (timerId) clearTimeout(timerId);
      rafId = 0;
      timerId = 0;
    },
  };
}

export interface RecycledPageSlot {
  readonly page: number;
  hydrated: boolean;
  content: "skeleton" | "mounted";
}

export function createContinuousPageRecycler(totalPages: number, keepRadius = 3) {
  const slots = new Map<number, RecycledPageSlot>();
  for (let p = 1; p <= totalPages; p++) {
    slots.set(p, { page: p, hydrated: false, content: "skeleton" });
  }
  const recycleDistant = (center: number) => {
    for (const slot of slots.values()) {
      if (Math.abs(slot.page - center) <= keepRadius || !slot.hydrated) continue;
      slot.hydrated = false;
      slot.content = "skeleton";
    }
  };
  return {
    mountPage: (page: number) => {
      const slot = slots.get(page);
      if (!slot) return;
      slot.hydrated = true;
      slot.content = "mounted";
    },
    scrollToPage: (page: number) => {
      if (!slots.has(page)) return;
      recycleDistant(page);
    },
    getPage: (page: number): RecycledPageSlot | undefined => slots.get(page),
  };
}
