import { View } from "nsh";
import type { DroneClient, FastBrainStatus } from "../../client";
import { language } from "../../i18n";
import { AppUpdatesCard } from "./AppUpdatesCard";
import { SETTINGS_CARD } from "./SettingsSectionCard";
import { ShelfListHeader } from "./ShelfListHeader";
import { iaT } from "./strings-ia";
import { LocalEmbedCard } from "./LocalEmbedCard";
import { TaskAssistance } from "./TaskAssistance";
import type { MemoryPolicyMode } from "./MemoryPolicyCard";

export interface AboutSectionProps {
  readonly client: DroneClient;
  readonly connected: boolean;
  readonly onFastBrainChange?: (status: FastBrainStatus) => void;
  readonly memoryPolicy?: MemoryPolicyMode;
  readonly onChangeMemoryPolicy?: (mode: MemoryPolicyMode) => void | Promise<void>;
}

/**
 * 关于: two single-layer cards.
 * 1. Drone version & updates (channel, check, signed hot update, Homebrew upgrade).
 * 2. Decision model (task assistance / local Laya) mode, version and download / update / uninstall.
 */
export function AboutSection(props: AboutSectionProps) {
  return (
    <View testID="settings-tab-about" style={{ gap: SETTINGS_CARD.stackGap }}>
      <ShelfListHeader
        variant="page"
        testID="about-page-header"
        titleTestID="about-page-title"
        title={iaT("navAbout")}
        subtitle={language() === "zh" ? "版本更新、发布通道与本地决策模型。" : "App updates, release channels, and local decision model."}
      />
      <AppUpdatesCard client={props.client} connected={props.connected} />
      <TaskAssistance
        client={props.client}
        connected={props.connected}
        title={iaT("aboutAssistTitle")}
        onStatusChange={props.onFastBrainChange}
        memoryPolicy={props.memoryPolicy}
        onChangeMemoryPolicy={props.onChangeMemoryPolicy}
      />
      <LocalEmbedCard client={props.client} connected={props.connected} />
    </View>
  );
}
