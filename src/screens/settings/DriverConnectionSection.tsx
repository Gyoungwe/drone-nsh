import { Text, View } from "nsh";
import type { ConnectionState } from "../../client";
import { InlineBanner, StatusChip, V2Button, type StatusTone } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { settingsT } from "./strings";

export interface DriverConnectionSectionProps {
  connectionState: ConnectionState;
  connectionError?: string;
  onReconnect: () => void;
}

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
    default:
      return { tone: "idle", label: settingsT("connDisconnected") };
  }
}

export function DriverConnectionSection(props: DriverConnectionSectionProps) {
  const status = () => mapConnectionState(props.connectionState);
  const busy = () => props.connectionState === "connecting" || props.connectionState === "reconnecting";
  return (
    <View testID="settings-driver-section" style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
          {settingsT("sectionDriver")}
        </Text>
        <View accessibilityLiveRegion="polite" style={{ flex: 1, alignItems: "flex-start" }}>
          <StatusChip testID="settings-connection-chip" tone={props.connectionError ? "err" : status().tone}>
            {status().label}
          </StatusChip>
        </View>
        <V2Button testID="settings-reconnect" size="sm" variant="secondary"
          disabled={busy()} onPress={props.onReconnect}>
          {settingsT("reconnect")}
        </V2Button>
      </View>
      <If when={Boolean(props.connectionError)}>
        <InlineBanner testID="settings-driver-error" tone="err">
          {props.connectionError ?? ""}
        </InlineBanner>
      </If>
    </View>
  );
}
