import type { DockAreaProps } from "nsh/base";
import type { ScreenPoint } from "./window-drop-geometry";

/**
 * Typed bridge for `DockArea.onPanelDropOutside` (longbridge/nsh#5653): spread
 * `{...dockAreaOutsideDropProps(handler)}` into `<DockArea>`. Native events are normalized
 * defensively (finite screen point, non-empty panel id) before they reach window routing.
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

/** `onPanelDropOutside` for `<DockArea>`, forwarding only well-formed events (malformed ones are dropped). */
export function dockAreaOutsideDropProps(handler: DockPanelOutsideDropHandler): Pick<DockAreaProps, "onPanelDropOutside"> {
  return {
    onPanelDropOutside: (raw: unknown) => {
      const event = normalizeOutsideDropEvent(raw);
      if (event) handler(event);
    },
  };
}
