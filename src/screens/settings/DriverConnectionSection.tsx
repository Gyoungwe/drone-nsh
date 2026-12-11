import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  ConnectionState,
  DriverKind,
  DroneClientConfig,
  MobileLinkStatus,
} from "../../client";
import {
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  V2Button,
  type StatusTone,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";

export interface DriverConnectionSectionProps {
  activeDriverKind: DriverKind;
  connectionState: ConnectionState;
  mobileLink: MobileLinkStatus | null;
  onSwitchDriver?: (config: DroneClientConfig) => void;
}

type SelectableDriver = "mock" | "mobile-gateway";

function mapConnectionState(state: ConnectionState): { tone: StatusTone; label: string } {
  switch (state) {
    case "connected":
      return { tone: "ok", label: settingsT("connConnected") };
    case "connecting":
    case "reconnecting":
      return {
        tone: "working",
        label: state === "connecting" ? settingsT("connConnecting") : settingsT("connReconnecting"),
      };
    case "revoked":
      return { tone: "err", label: settingsT("connRevoked") };
    default:
      return { tone: "idle", label: settingsT("connDisconnected") };
  }
}

export function DriverConnectionSection(props: DriverConnectionSectionProps) {
  const selectedMode = signal<SelectableDriver>(
    props.activeDriverKind === "mobile-gateway" ? "mobile-gateway" : "mock",
  );
  const gatewayOrigin = signal("http://127.0.0.1:4190");
  const deviceToken = signal("");
  const validationError = signal<string | null>(null);
  let userEditedOrigin = false;

  effect(() => {
    const origin = props.mobileLink?.gatewayOrigin;
    if (origin && !userEditedOrigin) {
      gatewayOrigin.set(origin);
    }
  });

  const connStatus = () => mapConnectionState(props.connectionState);

  const handleConnectLive = () => {
    const origin = gatewayOrigin().trim();
    const token = deviceToken().trim();
    if (!origin || !token) {
      validationError.set(settingsT("validationMissing"));
      return;
    }
    validationError.set(null);
    props.onSwitchDriver?.({
      kind: "mobile-gateway",
      gatewayOrigin: origin,
      deviceToken: token,
    });
  };

  const handleSwitchToMock = () => {
    validationError.set(null);
    props.onSwitchDriver?.({ kind: "mock" });
  };

  const inputStyle = () => ({
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: RADIUS.control,
    borderWidth: 1,
    borderColor: palette().borderStrong,
    backgroundColor: palette().surface,
    color: palette().ink,
    fontSize: 12,
    fontFamily: "monospace",
  });

  return (
    <View testID="settings-driver-section" style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
          {settingsT("sectionDriver")}
        </Text>
        <StatusChip testID="settings-connection-chip" tone={connStatus().tone}>
          {connStatus().label}
        </StatusChip>
      </View>

      <If when={props.mobileLink !== null}>
        <View
          testID="settings-mobile-link-status"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: 10,
            paddingVertical: 8,
            gap: 8,
          }}
        >
          <Text
            style={{
              fontSize: 12,
              color: palette().inkMuted,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          >
            {settingsT("mobileDevices", { count: props.mobileLink?.connectedDevices ?? 0 })}
          </Text>
          <MetaTag
            tone={props.mobileLink?.accessMode === "collaborate" ? "accent" : "default"}
          >
            {props.mobileLink?.accessMode === "collaborate"
              ? settingsT("accessCollaborate")
              : settingsT("accessReadonly")}
          </MetaTag>
        </View>
      </If>

      <Segmented<SelectableDriver>
        testID="settings-driver-segmented"
        label={settingsT("driverModeLabel")}
        fullWidth={true}
        size="sm"
        value={selectedMode()}
        options={[
          { value: "mock", label: settingsT("driverMock") },
          { value: "mobile-gateway", label: settingsT("driverMobileGateway") },
        ]}
        onChange={(next) => {
          selectedMode.set(next);
          validationError.set(null);
        }}
      />

      <If when={selectedMode() === "mock"}>
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("activeMockNote")}
          </Text>
          <If when={props.activeDriverKind !== "mock"}>
            <V2Button
              testID="settings-switch-mock-btn"
              variant="secondary"
              size="sm"
              onPress={handleSwitchToMock}
            >
              {settingsT("switchMockButton")}
            </V2Button>
          </If>
        </View>
      </If>

      <If when={selectedMode() === "mobile-gateway"}>
        <View testID="settings-gateway-form" style={{ gap: 8 }}>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("gatewayOriginLabel")}
            </Text>
            <Input
              testID="settings-gateway-origin-input"
              accessibilityLabel={settingsT("gatewayOriginLabel")}
              value={gatewayOrigin()}
              placeholder={settingsT("gatewayOriginPlaceholder")}
              autoCapitalize="none"
              autoCorrect={false}
              onChange={(e) => {
                userEditedOrigin = true;
                gatewayOrigin.set(e.value);
                if (validationError()) validationError.set(null);
              }}
              style={inputStyle()}
            />
          </View>

          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("deviceTokenLabel")}
            </Text>
            <Input
              testID="settings-device-token-input"
              accessibilityLabel={settingsT("deviceTokenLabel")}
              value={deviceToken()}
              placeholder={settingsT("deviceTokenPlaceholder")}
              masked={true}
              autoCapitalize="none"
              autoCorrect={false}
              onChange={(e) => {
                deviceToken.set(e.value);
                if (validationError()) validationError.set(null);
              }}
              style={inputStyle()}
            />
            <Text style={{ fontSize: 10, color: palette().inkSubtle }}>
              {settingsT("tokenSecurityHint")}
            </Text>
          </View>

          <If when={validationError() !== null}>
            <InlineBanner testID="settings-driver-error" tone="warn">
              {validationError() ?? ""}
            </InlineBanner>
          </If>

          <V2Button
            testID="settings-connect-live-btn"
            variant="primary"
            size="sm"
            onPress={handleConnectLive}
          >
            {settingsT("connectLiveButton")}
          </V2Button>
        </View>
      </If>

      <View
        testID="settings-rust-pipe-slot"
        style={{
          borderRadius: RADIUS.overlay,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: 10,
          paddingVertical: 8,
          gap: 4,
          opacity: 0.62,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkMuted }}>
            {settingsT("rustPipeTitle")}
          </Text>
          <MetaTag>{settingsT("rustPipeBadge")}</MetaTag>
        </View>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
          {settingsT("rustPipeDesc")}
        </Text>
      </View>
    </View>
  );
}
