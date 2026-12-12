import type {
  ConnectionState,
  DroneClient,
  FastBrainStatus,
  ModelInfo,
  SkillCatalogEntry,
} from "../../client";
import { EditorialSheet } from "../../primitives";
import { ExtensionsSettingsScreen, type SettingsTabId } from "./ExtensionsSettingsScreen";
import { settingsT } from "./strings";

export interface SettingsSheetProps {
  open: boolean;
  onClose: () => void;
  client: DroneClient;
  connectionState: ConnectionState;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  onFastBrainChange?: (status: FastBrainStatus) => void;
  onModelsChanged?: (models: ModelInfo[]) => void;
  onPreviewSkill?: (skill: SkillCatalogEntry) => void;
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
        connectionState={props.connectionState}
        activeTab={props.activeTab}
        onTabChange={props.onTabChange}
        onFastBrainChange={props.onFastBrainChange}
        onModelsChanged={props.onModelsChanged}
        onPreviewSkill={props.onPreviewSkill}
      />
    </EditorialSheet>
  );
}
