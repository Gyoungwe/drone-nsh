import { cleanup, effect, ScreenTransition, shadersAvailable, signal, View, type JSX } from "nsh";
import {
  createCadenceGate,
  createSpringMotion,
  DURATION,
  motionAllowed,
  RevealCard,
  springTo,
} from "../../motion";
import {
  droneThemePreset,
  getPaletteForPreset,
  type DroneThemePreset,
} from "../../theme";
import { NAV_ROUTES, type ShellRoute } from "./nav-routes";

export const RAIL_BUTTON_SIZE = 34;
export const RAIL_BUTTON_GAP = 4;
export const RAIL_INDICATOR_HEIGHT = 18;

export const RAIL_ROUTE_IDS = NAV_ROUTES.map((r) => r.id) as readonly (typeof NAV_ROUTES)[number]["id"][];

export type RailRouteId = (typeof RAIL_ROUTE_IDS)[number];

/**
 * Pure vertical Y offset for the 52px `SidebarIconRail` active bar indicator.
 * Derived directly from `NAV_ROUTES` so all rail items stay aligned with zero drift.
 */
export function computeRailIndicatorY(
  route: ShellRoute,
  routeIds: readonly string[] = RAIL_ROUTE_IDS,
): number | null {
  const index = routeIds.indexOf(route);
  if (index < 0) return null;
  const stride = RAIL_BUTTON_SIZE + RAIL_BUTTON_GAP;
  const centerInset = Math.round((RAIL_BUTTON_SIZE - RAIL_INDICATOR_HEIGHT) / 2);
  return index * stride + centerInset;
}

/**
 * Pure value selector for `<ScreenTransition>` theme crossfade:
 * returns a constant `"static"` when `reduceMotion` is active or shaders are unavailable
 * so `<ScreenTransition>` performs a 0ms direct switch.
 */
export function resolveThemeTransitionValue(
  preset: DroneThemePreset,
  allowed: boolean,
  hasShaders: boolean,
): string {
  if (!allowed || !hasShaders) return "static";
  return preset;
}

export interface ThemeCrossfadeVeilState {
  readonly active: boolean;
  readonly generation: number;
  readonly backdropColor: string | null;
}

export interface ThemeCrossfadeController {
  readonly current: () => ThemeCrossfadeVeilState;
  readonly onPresetChange: (next: DroneThemePreset, allowed: boolean) => ThemeCrossfadeVeilState;
  readonly onFadeComplete: (generation: number) => ThemeCrossfadeVeilState;
}

/**
 * Pure state machine for the software fallback theme crossfade veil.
 * Guarantees:
 * - Initial mount never flashes a veil.
 * - `allowed === false` (`reduceMotion`) clears immediately (0ms direct switch).
 * - Rapid consecutive switches supersede prior generations with zero stuck veil.
 */
export function createThemeCrossfadeController(
  initialPreset: DroneThemePreset,
): ThemeCrossfadeController {
  let lastPreset: DroneThemePreset = initialPreset;
  let state: ThemeCrossfadeVeilState = {
    active: false,
    generation: 0,
    backdropColor: null,
  };

  return {
    current: () => state,
    onPresetChange(next: DroneThemePreset, allowed: boolean): ThemeCrossfadeVeilState {
      if (next === lastPreset) {
        if (!allowed && state.active) {
          state = { active: false, generation: state.generation + 1, backdropColor: null };
        }
        return state;
      }
      const previous = lastPreset;
      lastPreset = next;
      const nextGen = state.generation + 1;
      if (!allowed) {
        state = { active: false, generation: nextGen, backdropColor: null };
        return state;
      }
      state = {
        active: true,
        generation: nextGen,
        backdropColor: getPaletteForPreset(previous).shellBackdrop,
      };
      return state;
    },
    onFadeComplete(generation: number): ThemeCrossfadeVeilState {
      if (generation !== state.generation) return state;
      state = { active: false, generation, backdropColor: null };
      return state;
    },
  };
}

export interface ShellPanelRevealProps {
  /** Which side of the workbench the panel anchors to (`left` sidebar/rail or `right` inspector). */
  readonly side: "left" | "right";
  readonly testID?: string;
  readonly children: JSX.Element;
}

/**
 * Lightweight GPU-only content reveal for sidebar / icon-rail / inspector toggles.
 * Never animates `ResizablePanelGroup` or `DockArea` layout (avoids #2066 reflow drops).
 * Rapid toggles within 90ms cadence gate or `reduceMotion` land instantaneously.
 */
export function ShellPanelReveal(props: ShellPanelRevealProps) {
  const cadence = createCadenceGate(90);
  const distance = props.side === "left" ? -4 : 4;
  const skipMotion = !motionAllowed() || cadence();

  if (skipMotion) {
    return (
      <View
        testID={props.testID}
        style={{ flex: 1, minWidth: 0, minHeight: 0 }}
      >
        {props.children}
      </View>
    );
  }

  return (
    <RevealCard
      testID={props.testID}
      show={true}
      axis="x"
      distance={distance}
      style={{ flex: 1, minWidth: 0, minHeight: 0 }}
    >
      {props.children}
    </RevealCard>
  );
}

/**
 * Safe dual-theme crossfade layer mounted inside `WorkbenchShell`:
 * - Uses native GPU snapshot `<ScreenTransition fallback="fade">` when shaders are available
 *   (zero per-frame blur recomputation).
 * - Falls back to a non-interactive (`pointerEvents: "none"`) solid backdrop crossfade veil
 *   when shaders are unavailable.
 * - Under `reduceMotion()`, switches directly in 0ms with no veil or shader pass.
 */
export function ShellThemeCrossfade() {
  const controller = createThemeCrossfadeController(droneThemePreset());
  const veil = signal<ThemeCrossfadeVeilState>(controller.current());
  const veilMotion = createSpringMotion({ opacity: 0 });
  let disposed = false;

  effect(() => {
    const preset = droneThemePreset();
    const allowed = motionAllowed();
    const hasShaders = shadersAvailable();
    const next = controller.onPresetChange(preset, allowed && !hasShaders);
    veil.set(next);
    if (!next.active) {
      void springTo(veilMotion, { opacity: 0 }, "snap", { instant: true });
      return;
    }
    const gen = next.generation;
    void springTo(veilMotion, { opacity: 0.36 }, "snap", { instant: true }).then(({ finished }) => {
      if (disposed || !finished || controller.current().generation !== gen || !controller.current().active) {
        return;
      }
      void springTo(veilMotion, { opacity: 0 }, "spatial").then(({ finished: done }) => {
        if (disposed || !done || controller.current().generation !== gen) return;
        veil.set(controller.onFadeComplete(gen));
      });
    });
  });
  cleanup(() => {
    disposed = true;
    veilMotion.stop();
  });

  return (
    <>
      <ScreenTransition
        value={resolveThemeTransitionValue(
          droneThemePreset(),
          motionAllowed(),
          shadersAvailable(),
        )}
        duration={DURATION.spatial}
        fallback="fade"
      />
      <If when={veil().active && veil().backdropColor !== null}>
        <View
          testID="shell-theme-crossfade-veil"
          style={{
            ...veilMotion.style,
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: veil().backdropColor ?? undefined,
            pointerEvents: "none",
            zIndex: 90,
          }}
        />
      </If>
    </>
  );
}
