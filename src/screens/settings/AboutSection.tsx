import { View } from "nsh";
import type { DroneClient, FastBrainStatus } from "../../client";
import { AppUpdatesCard } from "./AppUpdatesCard";
import { SETTINGS_CARD } from "./SettingsSectionCard";
import { iaT } from "./strings-ia";
import { TaskAssistance } from "./TaskAssistance";

export interface AboutSectionProps {
  readonly client: DroneClient;
  readonly connected: boolean;
  readonly onFastBrainChange?: (status: FastBrainStatus) => void;
}

/**
 * 关于: two single-layer cards.
 * 1. Drone version & updates (channel, check, signed hot update, Homebrew upgrade).
 * 2. Decision model (task assistance / local Laya) mode, version and download / update / uninstall.
 */
export function AboutSection(props: AboutSectionProps) {
  return (
    <View testID="settings-tab-about" style={{ gap: SETTINGS_CARD.stackGap }}>
      <AppUpdatesCard client={props.client} connected={props.connected} />
      <TaskAssistance
        client={props.client}
        connected={props.connected}
        title={iaT("aboutAssistTitle")}
        onStatusChange={props.onFastBrainChange}
      />
    </View>
  );
}
