import { cleanup, signal, Text, View } from "nsh";
import {
  isComputerUseProgressEvent,
  type ComputerUsePermissionTarget,
  type ComputerUseStatusSnapshot,
  type ComputerUseTestResult,
  type DroneClient,
} from "../../client";
import { InlineBanner, Switch } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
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
  readonly highlightedTarget?: ComputerUsePermissionTarget | null;
  readonly testID?: string;
}

const FOCUS_RECHECK_DEBOUNCE_MS = 600;
const pendingFocusTarget = signal<ComputerUsePermissionTarget | null>(null);

/** Requests highlighting a specific permission row when jumping from chat guidance. */
export function requestComputerUseSettingsHighlight(target: ComputerUsePermissionTarget | null): void {
  pendingFocusTarget.set(target);
}

function hasMissingMacPermission(s: ComputerUseStatusSnapshot | null): boolean {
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
  const localHighlight = signal<ComputerUsePermissionTarget | null>(props.highlightedTarget ?? null);
  const activeHighlight = () => localHighlight() ?? pendingFocusTarget();

  let disposed = false;
  let lastFocusRecheckAt = 0;

  const refreshStatus = async (silent = false) => {
    const getStatus = props.client.settings.getComputerUseStatus;
    if (!getStatus) return;
    if (!silent) refreshingPerms.set(true);
    try {
      const next = await getStatus();
      if (disposed) return;
      status.set(next);
      if (!silent) inlineError.set(null);
      if (!hasMissingMacPermission(next)) {
        localHighlight.set(null);
        pendingFocusTarget.set(null);
      }
    } catch (err) {
      if (!disposed && !silent) {
        inlineError.set(extractErrorMessage(err, computerUseT("loadErrorFallback"), computerUseT("loadErrorFallback")));
      }
    } finally {
      if (!disposed && !silent) refreshingPerms.set(false);
    }
  };

  if (!props.initialStatus) void refreshStatus(true);

  const unsubEvents = props.client.events.subscribe((event) => {
    if (disposed || !isComputerUseProgressEvent(event)) return;
    status.set(event.status);
    if (event.status.installState === "ready") inlineError.set(null);
  });

  const triggerFocusRecheck = () => {
    if (disposed) return;
    const cur = status();
    if (!hasMissingMacPermission(cur)) return;
    if (cur?.installState === "downloading" || cur?.installState === "verifying") return;
    const now = Date.now();
    if (now - lastFocusRecheckAt < FOCUS_RECHECK_DEBOUNCE_MS) return;
    lastFocusRecheckAt = now;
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
    unsubEvents();
    unsubFocus();
    win?.removeEventListener?.("focus", onWinFocus);
    doc?.removeEventListener?.("visibilitychange", onDocVis);
  });

  const handleInstall = async () => {
    const installFn = props.client.settings.installComputerUseBinary;
    if (!installFn) return;
    inlineError.set(null);
    busy.set(true);
    const cur = status();
    if (cur) status.set({ ...cur, installState: "downloading", progressPct: cur.progressPct ?? 0, error: undefined });
    try {
      const next = await installFn();
      if (!disposed) status.set(next);
    } catch (err) {
      if (!disposed) inlineError.set(extractErrorMessage(err, computerUseT("downloadErrorFallback"), computerUseT("downloadErrorFallback")));
    } finally {
      if (!disposed) busy.set(false);
    }
  };

  const handleToggle = async (nextEnabled: boolean) => {
    const cur = status();
    if (!cur || !cur.supported) return;
    inlineError.set(null);
    if (nextEnabled && needsBinaryDownload(cur)) {
      await handleInstall();
      return;
    }
    const setEnabled = props.client.settings.setComputerUseEnabled;
    if (!setEnabled) return;
    busy.set(true);
    try {
      const next = await setEnabled(nextEnabled);
      if (!disposed) status.set(next);
    } catch (err) {
      if (!disposed) inlineError.set(extractErrorMessage(err, computerUseT("toggleErrorFallback"), computerUseT("toggleErrorFallback")));
    } finally {
      if (!disposed) busy.set(false);
    }
  };

  const handleCancelDownload = async () => {
    const cancelFn = props.client.settings.cancelComputerUseDownload;
    if (!cancelFn) return;
    try {
      const next = await cancelFn();
      if (!disposed) status.set(next);
    } catch { /* Host emits updated status. */ }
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
    inlineError.set(null);
    testing.set(true);
    try {
      const res = await testFn();
      if (disposed) return;
      testResult.set(res);
      const cur = status();
      if (cur) status.set({ ...cur, permissions: res.permissions });
      localHighlight.set(res.errorCode === "ax_not_granted" ? "accessibility" : res.errorCode === "sc_not_granted" ? "screen-recording" : null);
    } catch (err) {
      if (!disposed) inlineError.set(extractErrorMessage(err, computerUseT("testFailGeneric"), computerUseT("testFailGeneric")));
    } finally {
      if (!disposed) testing.set(false);
    }
  };

  const isBusyDownload = () => status()?.installState === "downloading" || status()?.installState === "verifying";

  return (
    <SettingsSectionCard
      testID={props.testID ?? "settings-section-computer-use"}
      title={computerUseT("cardTitle")}
      subtitle={computerUseT("cardSubtitle")}
      trailing={
        <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <If when={status() !== null}><ComputerUseEngineBadge status={status()!} /></If>
          <Switch
            testID="settings-computer-use-switch"
            checked={Boolean(status()?.effectiveEnabled)}
            disabled={!status() || !status()?.supported || busy() || isBusyDownload()}
            onCheckedChange={(next) => void handleToggle(next)}
            accessibilityLabel={computerUseT("switchLabel")}
          />
        </View>
      }
    >
      <If when={inlineError() !== null}>
        <InlineBanner testID="settings-computer-use-error" tone="err" title={inlineError()!} />
      </If>
      <If when={Boolean(status()?.overriddenByUserMcpJson)}>
        <InlineBanner testID="settings-computer-use-mcp-override" tone="info">{computerUseT("mcpOverrideBanner")}</InlineBanner>
      </If>
      <If when={status() !== null && (isBusyDownload() || status()?.installState === "error" || status()?.binarySource === "corrupted")}>
        <ComputerUseProgressRow status={status()!} onCancel={() => void handleCancelDownload()} onRetry={() => void handleInstall()} />
      </If>
      <If when={status() !== null && (status()!.platform === "darwin" || status()!.platform === "win32")}>
        <ComputerUsePermissionsSection
          status={status()!}
          highlightedTarget={activeHighlight()}
          refreshing={refreshingPerms()}
          onGrant={(t) => void handleGrant(t)}
          onRefresh={() => void refreshStatus(false)}
        />
      </If>
      <If when={status() !== null}>
        <ComputerUseFooterSection testing={testing()} disabled={!status()?.supported || isBusyDownload()} testResult={testResult()} onTest={() => void handleTest()} />
      </If>
      <If when={status() === null}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>{computerUseT("safetySummary")}</Text>
      </If>
    </SettingsSectionCard>
  );
}
