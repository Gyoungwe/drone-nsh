import { cleanup, signal, Text, View, type ViewRef } from "nsh";
import {
  isComputerUseProgressEvent,
  type ComputerUsePermissionTarget,
  type ComputerUseStatusSnapshot,
  type ComputerUseTestResult,
  type DroneClient,
} from "../../client";
import type { ComputerUseAction } from "../../client/protocol.generated";
import { motionReduced } from "../../motion";
import { InlineBanner, Switch, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { workbenchWindowRegistry } from "../shell/workbench-window-registry";
import {
  ComputerUseEngineBadge,
  ComputerUseFooterSection,
  ComputerUsePermissionsSection,
  ComputerUseProgressRow,
} from "./ComputerUseCardParts";
import { extractErrorMessage } from "./helpers";
import { SettingsSectionCard } from "./SettingsSectionCard";
import { computerUseT } from "./strings-computer-use";

export interface ComputerUseSettingsCardProps {
  readonly client: DroneClient;
  readonly initialStatus?: ComputerUseStatusSnapshot | null;
  readonly highlightedTarget?: ComputerUseAction | null;
  readonly testID?: string;
}

let pendingFocusTarget: ComputerUseAction | null = null;
const focusListeners = new Set<(target: ComputerUseAction) => void>();

/** Requests one-shot scroll + highlight of a permission row or the main switch when jumping from chat. */
export function requestComputerUseSettingsHighlight(target: ComputerUseAction | null): void {
  pendingFocusTarget = target;
  if (!target) return;
  for (const listener of [...focusListeners]) listener(target);
}

function hasPendingMacPermission(s: ComputerUseStatusSnapshot | null): boolean {
  return Boolean(
    s && s.platform === "darwin" &&
      (s.permissions.accessibility !== "granted" || s.permissions.screenRecording !== "granted"),
  );
}

function needsBinaryDownload(s: ComputerUseStatusSnapshot): boolean {
  return (
    s.binarySource === "missing" || s.binarySource === "corrupted" ||
    s.installState === "missing" || s.installState === "error"
  );
}

export function ComputerUseSettingsCard(props: ComputerUseSettingsCardProps) {
  const status = signal<ComputerUseStatusSnapshot | null>(props.initialStatus ?? null);
  const busy = signal(false);
  const refreshingPerms = signal(false);
  const testing = signal(false);
  const testResult = signal<ComputerUseTestResult | null>(null);
  const inlineError = signal<string | null>(null);
  const loadFailed = signal(false);
  const activeFocus = signal<ComputerUseAction | null>(props.highlightedTarget ?? null);

  let cardRef: ViewRef | null = null;
  let disposed = false;
  let snapshotSeq = 0;
  let mutationToken = 0;
  let testingToken = 0;
  let inFlightRefresh: Promise<void> | null = null;

  const revealCard = () => {
    setTimeout(() => {
      if (!disposed) cardRef?.reveal({ vertical: "center", animated: !motionReduced() });
    }, 0);
  };

  const consumeFocusTarget = (target: ComputerUseAction) => {
    if (disposed) return;
    activeFocus.set(target);
    if (pendingFocusTarget === target) pendingFocusTarget = null;
    revealCard();
  };

  if (pendingFocusTarget) consumeFocusTarget(pendingFocusTarget);
  focusListeners.add(consumeFocusTarget);

  const refreshStatus = (silent = false): Promise<void> => {
    const getStatus = props.client.settings.getComputerUseStatus;
    if (!getStatus) return Promise.resolve();
    if (inFlightRefresh) return inFlightRefresh;
    const snapSeq = ++snapshotSeq;
    if (!silent) refreshingPerms.set(true);
    const task = (async () => {
      try {
        const next = await getStatus();
        if (disposed || snapSeq !== snapshotSeq) return;
        status.set(next);
        loadFailed.set(false);
        inlineError.set(null);
        if (!hasPendingMacPermission(next) && activeFocus() !== "install") activeFocus.set(null);
      } catch (err) {
        if (disposed || snapSeq !== snapshotSeq) return;
        if (status() === null) loadFailed.set(true);
        inlineError.set(extractErrorMessage(err, computerUseT("loadErrorFallback"), computerUseT("loadErrorFallback")));
      } finally {
        if (!disposed && !silent) refreshingPerms.set(false);
      }
    })();
    inFlightRefresh = task;
    void task.finally(() => {
      if (inFlightRefresh === task) inFlightRefresh = null;
    });
    return task;
  };

  if (!props.initialStatus) void refreshStatus(true);

  const unsubEvents = props.client.events.subscribe((event) => {
    if (disposed || !isComputerUseProgressEvent(event)) return;
    snapshotSeq++;
    testResult.set(null);
    status.set(event.status);
    loadFailed.set(false);
    if (event.status.installState === "ready") inlineError.set(null);
  });

  const triggerFocusRecheck = () => {
    if (disposed) return;
    const cur = status();
    if (!hasPendingMacPermission(cur)) return;
    if (cur?.installState === "downloading" || cur?.installState === "verifying") return;
    void refreshStatus(true);
  };

  const unsubFocus = workbenchWindowRegistry.onFocusRefresh((ev) => {
    if (ev.reason === "focus") triggerFocusRecheck();
  });
  const win = (globalThis as { window?: { addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void } }).window;
  const doc = (globalThis as { document?: { hidden?: boolean; addEventListener?: (t: string, fn: () => void) => void; removeEventListener?: (t: string, fn: () => void) => void } }).document;
  const onWinFocus = () => triggerFocusRecheck();
  const onDocVis = () => { if (!doc?.hidden) triggerFocusRecheck(); };
  win?.addEventListener?.("focus", onWinFocus);
  doc?.addEventListener?.("visibilitychange", onDocVis);

  cleanup(() => {
    disposed = true;
    focusListeners.delete(consumeFocusTarget);
    unsubEvents();
    unsubFocus();
    win?.removeEventListener?.("focus", onWinFocus);
    doc?.removeEventListener?.("visibilitychange", onDocVis);
  });

  const runMutation = async (fn: () => Promise<ComputerUseStatusSnapshot>, fallbackKey: "downloadErrorFallback" | "toggleErrorFallback") => {
    const token = ++mutationToken;
    snapshotSeq++;
    inlineError.set(null);
    testResult.set(null);
    busy.set(true);
    try {
      const next = await fn();
      if (!disposed && token === mutationToken) {
        snapshotSeq++;
        status.set(next);
        if (next.effectiveEnabled && activeFocus() === "install") activeFocus.set(null);
      }
    } catch (err) {
      if (!disposed && token === mutationToken) {
        inlineError.set(extractErrorMessage(err, computerUseT(fallbackKey), computerUseT(fallbackKey)));
      }
    } finally {
      if (!disposed && token === mutationToken) busy.set(false);
    }
  };

  const handleInstall = () => {
    const installFn = props.client.settings.installComputerUseBinary;
    if (!installFn) return;
    const cur = status();
    if (cur) status.set({ ...cur, installState: "downloading", progressPct: cur.progressPct ?? 0, error: undefined });
    void runMutation(() => installFn(), "downloadErrorFallback");
  };

  const handleToggle = (nextEnabled: boolean) => {
    const cur = status();
    if (!cur || !cur.supported) return;
    if (nextEnabled && needsBinaryDownload(cur)) { handleInstall(); return; }
    const setEnabled = props.client.settings.setComputerUseEnabled;
    if (setEnabled) void runMutation(() => setEnabled(nextEnabled), "toggleErrorFallback");
  };

  const handleCancelDownload = async () => {
    const cancelFn = props.client.settings.cancelComputerUseDownload;
    if (!cancelFn) return;
    const token = ++mutationToken;
    snapshotSeq++;
    testResult.set(null);
    try {
      const next = await cancelFn();
      if (!disposed && token === mutationToken) {
        snapshotSeq++;
        status.set(next);
      }
    } catch { /* Host emits updated status. */ } finally {
      if (!disposed && token === mutationToken) busy.set(false);
    }
  };

  const handleGrant = async (target: ComputerUsePermissionTarget) => {
    const openFn = props.client.settings.openComputerUsePermissionSettings;
    if (!openFn) return;
    inlineError.set(null);
    try {
      await openFn(target, { requestPrompt: true });
    } catch (err) {
      if (!disposed) inlineError.set(extractErrorMessage(err, computerUseT("openPermsErrorFallback"), computerUseT("openPermsErrorFallback")));
    }
  };

  const handleTest = async () => {
    const testFn = props.client.settings.testComputerUse;
    if (!testFn) return;
    const token = ++testingToken;
    const testStartSeq = snapshotSeq;
    inlineError.set(null);
    testing.set(true);
    try {
      const res = await testFn();
      if (disposed || token !== testingToken) return;
      if (snapshotSeq === testStartSeq) {
        testResult.set(res);
        const cur = status();
        if (cur) {
          snapshotSeq++;
          status.set({ ...cur, permissions: res.permissions });
        }
        activeFocus.set(res.errorCode === "ax_not_granted" ? "accessibility" : res.errorCode === "sc_not_granted" ? "screen-recording" : null);
      }
    } catch (err) {
      if (!disposed && token === testingToken) inlineError.set(extractErrorMessage(err, computerUseT("testFailGeneric"), computerUseT("testFailGeneric")));
    } finally {
      if (!disposed && token === testingToken) testing.set(false);
    }
  };

  const isBusyDownload = () => status()?.installState === "downloading" || status()?.installState === "verifying";
  const permHighlight = (): ComputerUsePermissionTarget | null => {
    const f = activeFocus();
    return f === "accessibility" || f === "screen-recording" ? f : null;
  };

  return (
    <View ref={(node) => { cardRef = node; }}>
      <SettingsSectionCard
        testID={props.testID ?? "settings-section-computer-use"}
        title={computerUseT("cardTitle")}
        subtitle={computerUseT("cardSubtitle")}
        trailing={
          <View
            testID={activeFocus() === "install" ? "settings-computer-use-switch-highlight" : undefined}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: SPACE.sm,
              paddingHorizontal: activeFocus() === "install" ? SPACE.sm : SPACE.none,
              paddingVertical: activeFocus() === "install" ? SPACE.xs : SPACE.none,
              borderRadius: activeFocus() === "install" ? RADIUS.control : RADIUS.none,
              backgroundColor: activeFocus() === "install" ? palette().warnSurface : "transparent",
            }}
          >
            <If when={status() !== null}><ComputerUseEngineBadge status={status()!} /></If>
            <Switch
              testID="settings-computer-use-switch"
              checked={Boolean(status()?.effectiveEnabled)}
              disabled={!status() || !status()?.supported || busy() || isBusyDownload()}
              onCheckedChange={handleToggle}
              accessibilityLabel={computerUseT("switchLabel")}
            />
          </View>
        }
      >
        <If when={inlineError() !== null}>
          <InlineBanner
            testID={loadFailed() ? "settings-computer-use-load-error" : "settings-computer-use-error"}
            tone="err"
            title={inlineError()!}
            actions={loadFailed() ? (
              <V2Button testID="settings-computer-use-load-retry" size="xs" variant="secondary" onPress={() => void refreshStatus(false)}>
                {computerUseT("retryLoadBtn")}
              </V2Button>
            ) : undefined}
          />
        </If>
        <If when={Boolean(status()?.overriddenByUserMcpJson)}>
          <InlineBanner testID="settings-computer-use-mcp-override" tone="info">{computerUseT("mcpOverrideBanner")}</InlineBanner>
        </If>
        <If when={status() !== null && (isBusyDownload() || status()?.installState === "error" || status()?.binarySource === "corrupted")}>
          <ComputerUseProgressRow status={status()!} onCancel={() => void handleCancelDownload()} onRetry={handleInstall} />
        </If>
        <If when={status() !== null && (status()!.platform === "darwin" || status()!.platform === "win32")}>
          <ComputerUsePermissionsSection
            status={status()!}
            highlightedTarget={permHighlight()}
            refreshing={refreshingPerms()}
            actionsDisabled={busy() || isBusyDownload()}
            onGrant={(t) => void handleGrant(t)}
            onRefresh={() => void refreshStatus(false)}
          />
        </If>
        <If when={status() !== null}>
          <ComputerUseFooterSection testing={testing()} disabled={!status()?.supported || isBusyDownload()} testResult={testResult()} onTest={() => void handleTest()} />
        </If>
        <If when={status() === null && !loadFailed()}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{computerUseT("safetySummary")}</Text>
        </If>
      </SettingsSectionCard>
    </View>
  );
}
