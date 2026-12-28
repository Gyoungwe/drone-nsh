import { Text, View } from "nsh";
import type {
  ComputerUsePermissionState,
  ComputerUsePermissionTarget,
  ComputerUseStatusSnapshot,
  ComputerUseTestResult,
} from "../../client";
import { MetaTag, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { settingsDividerStyle } from "./SettingsSectionCard";
import { computerUseT, formatDownloadSizeMb } from "./strings-computer-use";

export function clampProgressPct(pct?: number): number {
  if (typeof pct !== "number" || !Number.isFinite(pct)) return 0;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

export function isTestResultHealthy(res: ComputerUseTestResult | null): boolean {
  if (!res || !res.ok || res.errorCode) return false;
  const { accessibility, screenRecording } = res.permissions;
  return (
    accessibility !== "denied" &&
    accessibility !== "unknown" &&
    screenRecording !== "denied" &&
    screenRecording !== "unknown"
  );
}

export function ComputerUseEngineBadge(props: { readonly status: ComputerUseStatusSnapshot }) {
  const spec = () => {
    const s = props.status;
    if (!s.supported) {
      return { tone: "default" as const, text: computerUseT("badgeUnsupported"), bg: palette().surfaceSubtle, border: palette().border };
    }
    if (s.installState === "downloading") {
      return { tone: "info" as const, text: computerUseT("badgeDownloading"), bg: palette().infoSurface, border: palette().info };
    }
    if (s.installState === "verifying") {
      return { tone: "info" as const, text: computerUseT("badgeVerifying"), bg: palette().infoSurface, border: palette().info };
    }
    if (s.installState === "error" || s.binarySource === "corrupted") {
      return { tone: "destructive" as const, text: computerUseT("badgeError"), bg: palette().destructiveSurface, border: palette().destructive };
    }
    if (s.installState === "missing" || s.binarySource === "missing") {
      return { tone: "info" as const, text: computerUseT("badgeMissing", { size: formatDownloadSizeMb(s.downloadSizeBytes) }), bg: palette().infoSurface, border: palette().info };
    }
    const key = s.binarySource === "bundled" ? "badgeBundledReady" : "badgeManagedReady";
    return { tone: "accent" as const, text: computerUseT(key, { version: s.binaryVersion || "1.4.1" }), bg: palette().okSurface, border: palette().ok };
  };

  return (
    <MetaTag testID="settings-computer-use-badge" tone={spec().tone} framed style={{ backgroundColor: spec().bg, borderColor: spec().border }}>
      {spec().text}
    </MetaTag>
  );
}

export function ComputerUseProgressRow(props: {
  readonly status: ComputerUseStatusSnapshot;
  readonly onCancel: () => void;
  readonly onRetry: () => void;
}) {
  const isDownloading = () => props.status.installState === "downloading";
  const isVerifying = () => props.status.installState === "verifying";
  const isError = () => props.status.installState === "error" || props.status.binarySource === "corrupted";
  const pct = () => (isVerifying() ? 100 : clampProgressPct(props.status.progressPct));

  return (
    <View testID="settings-computer-use-progress-block" style={{ gap: SPACE.sm }}>
      <If when={isDownloading() || isVerifying()}>
        <View style={{ gap: SPACE.smOptical }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, flex: 1 }}>
              {isVerifying() ? computerUseT("verifyingHint") : computerUseT("downloadingHint")}
            </Text>
            <Text
              testID="settings-computer-use-progress-pct"
              style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
            >
              {`${pct()}%`}
            </Text>
            <V2Button testID="settings-computer-use-cancel" size="xs" variant="ghost" onPress={props.onCancel}>
              {computerUseT("cancelDownloadBtn")}
            </V2Button>
          </View>
          <View
            testID="settings-computer-use-progress-track"
            style={{ width: "100%", height: SPACE.xs, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}
          >
            <View
              testID="settings-computer-use-progress-fill"
              style={{ width: `${pct()}%`, height: SPACE.xs, borderRadius: RADIUS.pill, backgroundColor: palette().primary }}
            />
          </View>
        </View>
      </If>
      <If when={isError()}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
          <Text testID="settings-computer-use-error-text" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().destructive, flex: 1 }}>
            {props.status.error || computerUseT("downloadErrorFallback")}
          </Text>
          <V2Button testID="settings-computer-use-retry" size="xs" variant="secondary" onPress={props.onRetry}>
            {computerUseT("retryDownloadBtn")}
          </V2Button>
        </View>
      </If>
    </View>
  );
}

function PermissionLightRow(props: {
  readonly testID: string;
  readonly grantTestID: string;
  readonly label: string;
  readonly state: ComputerUsePermissionState;
  readonly highlight?: boolean;
  readonly actionsDisabled?: boolean;
  readonly onGrant: () => void;
}) {
  const granted = () => props.state === "granted";
  const unknown = () => props.state === "unknown";
  const dotColor = () => (granted() ? palette().ok : unknown() ? palette().idle : palette().warn);
  const stateColor = () => (granted() ? palette().ok : unknown() ? palette().inkMuted : palette().warn);
  const stateText = () =>
    granted() ? computerUseT("permGranted") : unknown() ? computerUseT("permUnknown") : computerUseT("permDenied");

  return (
    <View
      testID={props.testID}
      style={{
        minHeight: CONTROL_HEIGHT.md,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: SPACE.sm,
        paddingHorizontal: props.highlight ? SPACE.sm : SPACE.none,
        borderRadius: props.highlight ? RADIUS.control : RADIUS.none,
        backgroundColor: props.highlight ? palette().warnSurface : "transparent",
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flex: 1, minWidth: 0 }}>
        <View
          testID={`${props.testID}-dot`}
          style={{ width: SPACE.sm, height: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: dotColor(), flexShrink: 0 }}
        />
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>{props.label}</Text>
        <Text testID={`${props.testID}-state`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: stateColor() }}>
          {stateText()}
        </Text>
      </View>
      <If when={props.state === "denied"}>
        <V2Button testID={props.grantTestID} size="xs" variant="secondary" disabled={props.actionsDisabled} onPress={props.onGrant}>
          {computerUseT("grantBtn")}
        </V2Button>
      </If>
    </View>
  );
}

export function ComputerUsePermissionsSection(props: {
  readonly status: ComputerUseStatusSnapshot;
  readonly highlightedTarget?: ComputerUsePermissionTarget | null;
  readonly refreshing?: boolean;
  readonly actionsDisabled?: boolean;
  readonly onGrant: (target: ComputerUsePermissionTarget) => void;
  readonly onRefresh: () => void;
}) {
  return (
    <View testID="settings-computer-use-permissions" style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
      <If when={props.status.platform === "darwin"}>
        <View style={{ gap: SPACE.xs }}>
          <PermissionLightRow
            testID="settings-computer-use-perm-accessibility"
            grantTestID="settings-computer-use-grant-accessibility"
            label={computerUseT("permAccessibility")}
            state={props.status.permissions.accessibility}
            highlight={props.highlightedTarget === "accessibility"}
            actionsDisabled={props.actionsDisabled}
            onGrant={() => props.onGrant("accessibility")}
          />
          <PermissionLightRow
            testID="settings-computer-use-perm-screen-recording"
            grantTestID="settings-computer-use-grant-screen-recording"
            label={computerUseT("permScreenRecording")}
            state={props.status.permissions.screenRecording}
            highlight={props.highlightedTarget === "screen-recording"}
            actionsDisabled={props.actionsDisabled}
            onGrant={() => props.onGrant("screen-recording")}
          />
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm, paddingTop: SPACE.xs }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, flex: 1 }}>
              {computerUseT("macosFocusRecheckHint")}
            </Text>
            <V2Button testID="settings-computer-use-refresh-perms" size="xs" variant="ghost" disabled={props.refreshing || props.actionsDisabled} onPress={props.onRefresh}>
              {computerUseT("refreshPermsBtn")}
            </V2Button>
          </View>
        </View>
      </If>
      <If when={props.status.platform === "win32"}>
        <View testID="settings-computer-use-perm-windows" style={{ gap: SPACE.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, minHeight: CONTROL_HEIGHT.sm }}>
            <View testID="settings-computer-use-perm-windows-dot" style={{ width: SPACE.sm, height: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: palette().ok }} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>{computerUseT("winUiaReady")}</Text>
          </View>
          <If when={props.status.uipiNote !== false}>
            <Text testID="settings-computer-use-uipi-note" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {computerUseT("winUipiNote")}
            </Text>
          </If>
        </View>
      </If>
    </View>
  );
}

export function ComputerUseFooterSection(props: {
  readonly testing: boolean;
  readonly disabled: boolean;
  readonly testResult: ComputerUseTestResult | null;
  readonly onTest: () => void;
}) {
  const healthy = () => isTestResultHealthy(props.testResult);
  const receiptText = () => {
    const res = props.testResult;
    if (!res) return "";
    if (!healthy()) return res.message || computerUseT("testFailGeneric");
    const ms = Math.max(0, Math.round(res.latencyMs));
    return typeof res.appCount === "number" && Number.isFinite(res.appCount)
      ? computerUseT("testOkWithApps", { apps: res.appCount, ms })
      : computerUseT("testOkPlain", { ms });
  };

  return (
    <View style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.md }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, flex: 1 }}>{computerUseT("safetySummary")}</Text>
        <V2Button testID="settings-computer-use-test" size="xs" variant="secondary" disabled={props.disabled || props.testing} onPress={props.onTest}>
          {props.testing ? computerUseT("testingBtn") : computerUseT("testBtn")}
        </V2Button>
      </View>
      <If when={props.testResult !== null}>
        <View testID="settings-computer-use-test-result" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          <View style={{ width: SPACE.sm, height: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: healthy() ? palette().ok : palette().warn, flexShrink: 0 }} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: healthy() ? palette().ok : palette().warn, fontVariant: [...TYPOGRAPHY.tabularNums], flex: 1 }}>
            {receiptText()}
          </Text>
        </View>
      </If>
    </View>
  );
}
