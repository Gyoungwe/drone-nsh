import { View } from "nsh";
import type { DroneClient, MobileLinkStatus } from "../../client";
import { LinkRemoteCard } from "./LinkRemoteCard";
import { SETTINGS_CARD } from "./SettingsSectionCard";
import { SyncStorageCard, type WebdavPatch } from "./SyncStorageCard";

export interface LinkSyncSectionProps {
  readonly client: DroneClient;
  readonly mobileLink: MobileLinkStatus | null;
  readonly webdavUrl: string;
  readonly webdavUsername: string;
  readonly webdavPasswordSet: boolean;
  readonly webdavEnabled: boolean;
  readonly onMobileLinkChange: (next: MobileLinkStatus) => void;
  readonly onWebdavChange: (patch: WebdavPatch) => void;
  readonly onOpenMobilePreview?: () => void;
}

/** 互联与同步: the 互联 (remote phone link) card above the 同步 (WebDAV knowledge sync) card. */
export function LinkSyncSection(props: LinkSyncSectionProps) {
  return (
    <View testID="settings-tab-sync" style={{ gap: SETTINGS_CARD.stackGap }}>
      <LinkRemoteCard
        client={props.client}
        mobileLink={props.mobileLink}
        onMobileLinkChange={props.onMobileLinkChange}
        onOpenMobilePreview={props.onOpenMobilePreview}
      />
      <SyncStorageCard
        client={props.client}
        webdavUrl={props.webdavUrl}
        webdavUsername={props.webdavUsername}
        webdavPasswordSet={props.webdavPasswordSet}
        webdavEnabled={props.webdavEnabled}
        onWebdavChange={props.onWebdavChange}
      />
    </View>
  );
}
