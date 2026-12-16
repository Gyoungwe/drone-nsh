import type { DockAreaProps } from "nsh/base";
import type { ScreenPoint } from "./window-drop-geometry";

/**
 * Toolchain-neutral bridge for `DockArea.onPanelDropOutside` (longbridge/nsh#5653).
 *
 * Local nsh `0.9.0 (24aaed6)` typings lack the prop while CI / packaging (`ec27ee3`) ship it natively.
 * Spreading `{...dockAreaOutsideDropProps(handler)}` into `<DockArea>` type-checks on both without
 * `declare module` augmentation (which would clash with the native field on `ec27ee3`).
 */
export interface DockPanelOutsideDropEvent {
  readonly panel: string;
  /** Screen point of the drop; `null` where the platform does not report it (Linux). */
  readonly screenPoint: ScreenPoint | null;
}

export type DockPanelOutsideDropHandler = (event: DockPanelOutsideDropEvent) => void;

function normalizeOutsideDropEvent(raw: unknown): DockPanelOutsideDropEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const { panel, screenPoint } = raw as { panel?: unknown; screenPoint?: unknown };
  if (typeof panel !== "string" || !panel) return null;
  let point: ScreenPoint | null = null;
  if (screenPoint && typeof screenPoint === "object") {
    const { x, y } = screenPoint as { x?: unknown; y?: unknown };
    if (typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y)) point = { x, y };
  }
  return { panel, screenPoint: point };
}

/** `Partial<DockAreaProps>` carrying a validated `onPanelDropOutside` handler (malformed events are dropped). */
export function dockAreaOutsideDropProps(handler: DockPanelOutsideDropHandler): Partial<DockAreaProps> {
  const props: Record<string, unknown> = {
    onPanelDropOutside: (raw: unknown) => {
      const event = normalizeOutsideDropEvent(raw);
      if (event) handler(event);
    },
  };
  return props as Partial<DockAreaProps>;
}
