import { effect, Overlay, signal, Text, View } from "nsh";
import { Toast, ToastManager, ToastStack, type ToastEntry, type ToastMotion } from "nsh/base";
import { DRONE_TOAST_MOTION, DURATION, motionAllowed, motionFadeAllowed, motionPreference, motionTransition, type MotionPreference } from "../motion";
import { palette, RADIUS, scaledFontSize, SPACE, surfaceProps } from "../theme";
import { CloseButton } from "./CloseButton";
import { V2Button } from "./V2Button";

export type DroneToastTone = "info" | "success" | "warn" | "error";
export type ToastDurationKind = "confirm" | "info" | "error";
export interface DroneToastAction { readonly label: string; readonly onPress: () => void; }
export interface DroneToastInput {
  readonly id?: string;
  readonly title: string;
  readonly description?: string;
  readonly tone?: DroneToastTone;
  readonly kind?: ToastDurationKind;
  readonly action?: DroneToastAction;
  readonly durationMs?: number | null;
}
export interface DroneToastPayload {
  readonly title: string;
  readonly description?: string;
  readonly tone: DroneToastTone;
  readonly actionLabel?: string;
}

export const MAX_VISIBLE_TOASTS = 3;
export const TOAST_SEMANTIC_DURATION: Readonly<Record<ToastDurationKind, number>> = {
  confirm: 2200,
  info: 3500,
  error: 5500,
} as const;
export const TOAST_DURATION = { short: 2400, medium: 4200, long: 7000 } as const;

export function toastDurationFor(kind: ToastDurationKind): number { return TOAST_SEMANTIC_DURATION[kind]; }

export function toastDuration(ms?: number | null) {
  if (ms === null || (ms !== undefined && ms < 1000)) return ms;
  if (ms === undefined) return TOAST_DURATION.medium;
  return ms <= 3000 ? TOAST_DURATION.short : ms <= 5000 ? TOAST_DURATION.medium : TOAST_DURATION.long;
}

export function resolveToastDuration(input: Pick<DroneToastInput, "kind" | "tone" | "action" | "durationMs">): number | null {
  if (input.durationMs !== undefined) return toastDuration(input.durationMs);
  if (input.kind !== undefined) return TOAST_SEMANTIC_DURATION[input.kind];
  if (input.action !== undefined || input.tone === "error" || input.tone === "warn") return TOAST_SEMANTIC_DURATION.error;
  return input.tone === "success" ? TOAST_SEMANTIC_DURATION.confirm : TOAST_SEMANTIC_DURATION.info;
}
const ADVANCE_TICK_MS = 60;

const REDUCED_FADE_TOAST_MOTION: ToastMotion = {
  ...DRONE_TOAST_MOTION,
  duration: DURATION.micro,
  exitDuration: DURATION.micro,
  collapsedScaleStep: 0,
  collapsedVisible: MAX_VISIBLE_TOASTS,
};

const INSTANT_TOAST_MOTION: ToastMotion = {
  ...DRONE_TOAST_MOTION,
  duration: 0,
  exitDuration: 0,
  collapsedScaleStep: 0,
  collapsedVisible: MAX_VISIBLE_TOASTS,
};

function activeToastMotion(): ToastMotion {
  const mode = motionPreference();
  if (mode === "instant") return INSTANT_TOAST_MOTION;
  if (mode === "reduced") return REDUCED_FADE_TOAST_MOTION;
  return DRONE_TOAST_MOTION;
}

let manager: ToastManager | null = null;
let managerMode: MotionPreference | null = null;
let customMotionForTests = false;
let seq = 0;
let expanded = false;
let hovered = false;
let pauseStartedAt: number | null = null;
let timerId: ReturnType<typeof setInterval> | null = null;
const actionMap = new Map<string, DroneToastAction>();
const timeoutMap = new Map<string, { timeout: number | null; pushedAt: number }>();
const visibleToasts = signal<ToastEntry[]>([]);

function isPaused(): boolean { return expanded || hovered; }

function clearRemoved(removed: readonly ToastEntry[]): void {
  for (const item of removed) { actionMap.delete(item.id); timeoutMap.delete(item.id); }
}

function applyPauseChange(wasPaused: boolean): void {
  const nowPaused = isPaused();
  if (!wasPaused && nowPaused) {
    pauseStartedAt = Date.now();
  } else if (wasPaused && !nowPaused && pauseStartedAt !== null) {
    const now = Date.now(), pausedAt = pauseStartedAt;
    pauseStartedAt = null;
    for (const [id, meta] of timeoutMap) {
      timeoutMap.set(id, { timeout: meta.timeout, pushedAt: meta.pushedAt + Math.max(0, now - Math.max(pausedAt, meta.pushedAt)) });
    }
  }
  if (manager) advanceNow(nowPaused);
}

function setHoverPaused(next: boolean): void {
  if (hovered === next) return;
  const was = isPaused();
  hovered = next;
  applyPauseChange(was);
}

function setExpandedPaused(next: boolean): void {
  if (expanded === next) return;
  const was = isPaused();
  expanded = next;
  applyPauseChange(was);
}

function syncManagerMotion(): void {
  if (!manager || customMotionForTests) return;
  const mode = motionPreference();
  if (managerMode === mode) return;
  const now = Date.now();
  const surviving = manager.entries().filter((entry) => entry.status !== "ending");
  const removedIds = manager.entries().filter((entry) => entry.status === "ending").map((e) => e.id);
  for (const id of removedIds) {
    actionMap.delete(id);
    timeoutMap.delete(id);
  }
  try { manager.dispose(); } catch { /* ignore */ }
  manager = new ToastManager({ ...activeToastMotion(), collapsedVisible: MAX_VISIBLE_TOASTS });
  managerMode = mode;
  const effectiveNow = isPaused() && pauseStartedAt !== null ? pauseStartedAt : now;
  for (const entry of surviving) {
    const meta = timeoutMap.get(entry.id);
    const remaining =
      meta && meta.timeout !== null ? Math.max(1, meta.timeout - Math.max(0, effectiveNow - meta.pushedAt)) : null;
    manager.push(entry.id, entry.value, { timeout: remaining });
    if (meta && remaining !== null) timeoutMap.set(entry.id, { timeout: remaining, pushedAt: now });
  }
  if (isPaused()) pauseStartedAt = now;
  if (!manager.isEmpty()) manager.advance(isPaused());
}

const getManager = () => {
  syncManagerMotion();
  if (!manager) {
    manager = new ToastManager({ ...activeToastMotion(), collapsedVisible: MAX_VISIBLE_TOASTS });
    managerMode = motionPreference();
  }
  return manager;
};

function syncVisible(): void {
  visibleToasts.set(manager ? manager.visible(MAX_VISIBLE_TOASTS) : []);
  if (!manager || manager.isEmpty()) {
    if (timerId !== null) { clearInterval(timerId); timerId = null; }
    hovered = false; expanded = false; pauseStartedAt = null;
  }
}

function advanceNow(paused = isPaused()): void {
  if (!manager) return;
  const res = manager.advance(paused);
  clearRemoved(res.removed);
  if (res.changed || manager.isEmpty()) syncVisible();
}

function ensureTicker(): void {
  if (timerId !== null || !manager || manager.isEmpty()) return;
  timerId = setInterval(() => advanceNow(isPaused()), ADVANCE_TICK_MS);
}

function toneColor(tone: DroneToastTone): string {
  const p = palette();
  return tone === "success" ? p.ok : tone === "warn" ? p.warn : tone === "error" ? p.destructive : p.primary;
}

/** Global bottom-right toast controller backed by NSH `ToastManager`. */
export const droneToast = {
  push(input: DroneToastInput): string {
    const id = input.id ?? `toast-${++seq}`;
    const payload: DroneToastPayload = {
      title: input.title,
      description: input.description,
      tone: input.tone ?? "info",
      actionLabel: input.action?.label,
    };
    if (input.action) actionMap.set(id, input.action);
    else actionMap.delete(id);
    const m = getManager();
    const timeout = resolveToastDuration(input);
    timeoutMap.set(id, { timeout, pushedAt: Date.now() });
    m.push(id, payload, { timeout });
    clearRemoved(m.advance(isPaused()).removed);
    syncVisible();
    ensureTicker();
    return id;
  },

  dismiss(id: string): boolean {
    if (!manager) return false;
    syncManagerMotion();
    if (!manager.dismiss(id)) return false;
    if (!motionFadeAllowed()) clearRemoved(manager.advance(isPaused()).removed);
    syncVisible();
    ensureTicker();
    return true;
  },

  dismissAll(): void {
    if (!manager) return;
    syncManagerMotion();
    manager.dismissAll();
    if (!motionFadeAllowed()) clearRemoved(manager.advance(isPaused()).removed);
    syncVisible();
    ensureTicker();
  },

  dismissNewest(): void {
    if (!manager) return;
    const entries = manager.entries();
    for (let i = entries.length - 1; i >= 0; i--) {
      if (entries[i]!.status !== "ending") {
        droneToast.dismiss(entries[i]!.id);
        return;
      }
    }
  },

  visible(): ToastEntry[] { return visibleToasts(); },
  isPaused(): boolean { return isPaused(); },
  setHoverPaused(paused: boolean): void { setHoverPaused(paused); },
  advanceNow(paused?: boolean): void { advanceNow(paused); },

  resetForTests(motion?: ToastMotion): void {
    if (timerId !== null) { clearInterval(timerId); timerId = null; }
    expanded = false;
    hovered = false;
    pauseStartedAt = null;
    actionMap.clear();
    timeoutMap.clear();
    try { manager?.dispose(); } catch { /* ignore */ }
    customMotionForTests = Boolean(motion);
    manager = motion ? new ToastManager({ collapsedVisible: MAX_VISIBLE_TOASTS, ...motion }) : null;
    managerMode = null;
    visibleToasts.set([]);
  },
};

export interface ToastHostProps { testID?: string; }

/** Root-mounted bottom-right notification stack (`ToastStack placement="bottomRight"`). */
export function ToastHost(props: ToastHostProps = {}) {
  effect(() => {
    motionPreference();
    if (manager) {
      syncManagerMotion();
      syncVisible();
    }
  });
  effect(() => () => {
    if (timerId !== null) { clearInterval(timerId); timerId = null; }
    hovered = false;
    expanded = false;
    pauseStartedAt = null;
  });

  return (
    <If when={visibleToasts().length > 0}>
      <Overlay
        testID={props.testID ?? "drone-toast-overlay"}
        style={{
          position: "absolute",
          top: 0,
          right: 0,
          bottom: 0,
          left: 0,
          pointerEvents: "box-none",
        }}
      >
        <View
          style={{
            pointerEvents: "box-none",
            flex: 1,
            width: "100%",
            height: "100%",
            justifyContent: "flex-end",
            alignItems: "flex-end",
            paddingRight: 16,
            paddingBottom: 38,
          }}
        >
          <View
            testID="drone-toast-hover-zone"
            onMouseEnter={() => setHoverPaused(true)}
            onMouseLeave={() => setHoverPaused(false)}
            style={{ width: 340, maxWidth: "92%" }}
          >
          <ToastStack
            testID="drone-toast-stack"
            placement="bottomRight"
            closeOnEscape={true}
            motion={activeToastMotion()}
            onExpandedChange={(e) => { setExpandedPaused(e.expanded); }}
            onCancel={() => droneToast.dismissNewest()}
            style={{ width: "100%" }}
          >
            <Each of={visibleToasts()} key={(entry) => entry.id}>
              {(entry) => {
                const payload = () => (entry().value ?? {}) as Partial<DroneToastPayload>;
                const tone = (): DroneToastTone => payload().tone ?? "info";
                const action = () => actionMap.get(entry().id);
                const allowMotion = () => motionAllowed();
                const allowFade = () => motionFadeAllowed();
                return (
                  <Toast
                    testID={`drone-toast-${entry().id}`}
                    transitionStatus={entry().status}
                    accessibilityLabel={payload().title ?? ""}
                    onDismissRequest={() => droneToast.dismiss(entry().id)}
                    startingClass={allowMotion() ? "opacity-0 translate-y-2" : allowFade() ? "opacity-0" : undefined}
                    endingClass={allowMotion() ? "opacity-0 translate-x-3" : allowFade() ? "opacity-0" : undefined}
                    swipingClass="transition-none"
                    style={{
                      ...surfaceProps("floatingSolid"),
                      ...motionTransition("opacity, transform", entry().status === "ending" ? "micro" : "standard"),
                      borderRadius: RADIUS.overlay,
                      borderWidth: 1,
                      paddingHorizontal: 12,
                      paddingVertical: 10,
                      flexDirection: "row",
                      alignItems: "flex-start",
                      gap: 10,
                      width: "100%",
                    }}
                  >
                    <View style={{ width: 7, height: 7, borderRadius: RADIUS.pill, backgroundColor: toneColor(tone()), marginTop: SPACE.smOptical, flexShrink: 0 }} />
                    <View style={{ flex: 1, minWidth: 0, gap: SPACE.xs }}>
                      <Text style={{ fontSize: scaledFontSize(12.5), fontWeight: "600", color: palette().ink }}>
                        {payload().title ?? ""}
                      </Text>
                      <If when={Boolean(payload().description)}>
                        <Text style={{ fontSize: scaledFontSize(11.5), color: palette().inkMuted, lineHeight: 16 }}>
                          {payload().description ?? ""}
                        </Text>
                      </If>
                      <If when={Boolean(action())}>
                        <View style={{ flexDirection: "row", marginTop: 4 }}>
                          <V2Button
                            testID={`drone-toast-action-${entry().id}`}
                            variant="secondary"
                            size="xs"
                            onPress={() => {
                              const id = entry().id;
                              const act = actionMap.get(id);
                              actionMap.delete(id);
                              droneToast.dismiss(id);
                              act?.onPress();
                            }}
                          >
                            {action()?.label ?? ""}
                          </V2Button>
                        </View>
                      </If>
                    </View>
                    <CloseButton testID={`drone-toast-close-${entry().id}`} accessibilityLabel="Dismiss notification" onPress={() => droneToast.dismiss(entry().id)} borderRadius={RADIUS.tag} />
                  </Toast>
                );
              }}
            </Each>
          </ToastStack>
          </View>
        </View>
      </Overlay>
    </If>
  );
}
