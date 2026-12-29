import type { JSX } from "nsh";
import { isSurfaceActive, MotionSurfaceActiveContext } from "./env";

export interface MotionSurfaceScopeProps {
  /** Whether this subtree is currently visible (composes with any parent scope). */
  readonly active: boolean;
  readonly children?: JSX.Element;
}

/**
 * Reactive visibility scope for `KeepAliveSlot` and inactive `DockArea` panels.
 * When `active` is `false`, `isSurfaceActive()` and `motionAllowed()` automatically
 * become `false` across the entire descendant subtree, stopping all `Animated.loop`
 * instances and unmounting `<BloubLiveEyes>` `<Canvas>` without prop-drilling gaps.
 */
export function MotionSurfaceScope(props: MotionSurfaceScopeProps) {
  const parentActive = MotionSurfaceActiveContext();
  const effectiveActive = () =>
    (typeof parentActive === "function" ? Boolean(parentActive()) : isSurfaceActive()) &&
    props.active;

  return (
    <MotionSurfaceActiveContext.Provider value={effectiveActive}>
      {props.children}
    </MotionSurfaceActiveContext.Provider>
  );
}
