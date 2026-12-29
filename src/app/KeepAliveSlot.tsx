import { effect, signal, View, type JSX } from "nsh";
import { MotionSurfaceScope } from "../motion";

export interface KeepAliveSlotProps {
  /** Whether this slot is currently visible/active. */
  readonly active: boolean;
  /** Optional extra condition required before mounting (e.g., an active session exists). */
  readonly canMount?: boolean;
  readonly testID?: string;
  readonly children: JSX.Element;
}

/**
 * Lazy-mount + `display: "none"` keep-alive slot for top-level workbench stages (Perf P1).
 *
 * - Never mounts children until `active` (and `canMount !== false`) becomes true once.
 * - Switching away hides the subtree via `display: "none"` instead of destroying NSView trees,
 *   achieving < 16ms instant tab switching while preserving scroll & in-memory state.
 * - Screens containing WebViews MUST still unmount their WebView when `active === false`.
 */
export function KeepAliveSlot(props: KeepAliveSlotProps) {
  const visited = signal(props.active && props.canMount !== false);

  effect(() => {
    if (props.active && props.canMount !== false && !visited()) {
      visited.set(true);
    }
  });

  return (
    <If when={visited() && props.canMount !== false}>
      <View
        testID={props.testID}
        style={{
          flex: 1,
          flexDirection: "column",
          minHeight: 0,
          minWidth: 0,
          display: props.active ? undefined : "none",
        }}
      >
        <MotionSurfaceScope active={props.active}>
          {props.children}
        </MotionSurfaceScope>
      </View>
    </If>
  );
}
