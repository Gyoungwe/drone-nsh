import type {
  ConnectionState,
  DriverKind,
  DroneClient,
  DroneClientConfig,
} from "../../client";
import { EditorialSheet } from "../../primitives";
import { ExtensionsSettingsScreen } from "./ExtensionsSettingsScreen";
import { settingsT } from "./strings";

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  client: DroneClient;
  activeDriverKind: DriverKind;
  connectionState: ConnectionState;
  fastBrainEnabled?: boolean;
  onFastBrainChange?: (enabled: boolean) => void;
  onSwitchDriver?: (config: DroneClientConfig) => void;
  testID?: string;
}

/**
 * Compatibility sheet wrapper around `ExtensionsSettingsScreen` (Paper & Ink Light only).
 */
export function SettingsSheet(props: SettingsSheetProps) {
  return (
    <EditorialSheet
      open={props.open}
      title={settingsT("sheetTitle")}
      side="right"
      testID={props.testID ?? "settings-sheet"}
      onClose={props.onClose}
    >
      <ExtensionsSettingsScreen
        client={props.client}
        activeDriverKind={props.activeDriverKind}
        connectionState={props.connectionState}
        fastBrainEnabled={props.fastBrainEnabled}
        onFastBrainChange={props.onFastBrainChange}
        onSwitchDriver={props.onSwitchDriver}
      />
    </EditorialSheet>
  );
}
