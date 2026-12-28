import { View } from "nsh";
import { InlineBanner, V2Button } from "../../../primitives";
import { palette, SPACE } from "../../../theme";
import { DiscoveryGrid } from "./DiscoveryGrid";
import { HubHeader, ImportPreviewModal } from "./HubHeader";
import { InstalledSplit } from "./InstalledSplit";
import { UnifiedAccountsView } from "./Accounts";
import { MockSidecarSplit } from "./MockSidecarSplit";
import { grow } from "./HubParts";
import { copy } from "./strings-plugins";
import { usePluginHubState, type Hub } from "./use-plugin-hub-state";
import type { HubView, PluginHubDataSource } from "./types";

export function ResourceHubScreen(props: { hub?: Hub; acpCount?: number; initialHubView?: HubView; source?: PluginHubDataSource }) {
  const hub = props.hub ?? usePluginHubState(props.initialHubView, props.source);
  return <View testID="plugin-hub" style={{ ...grow, backgroundColor: palette().canvas }} onLayout={event => {
    const w = event.bounds.size.width;
    if (w > 0) hub.width.set(w);
  }}>
    <If when={!hub.session()}>
      <HubHeader hub={hub} />
      <If when={hub.disconnected()}>
        <View style={{ paddingHorizontal: hub.inset(), paddingTop: SPACE.sm }}>
          <InlineBanner tone="warn" testID="hub-disconnected" title={copy("rpcDisconnected")} />
        </View>
      </If>
      <If when={!hub.disconnected() && !!hub.error()}>
        <View style={{ paddingHorizontal: hub.inset(), paddingTop: SPACE.sm }}>
          <InlineBanner
            tone="err"
            testID="hub-rpc-error"
            title={copy("rpcLoadFailed")}
            actions={<V2Button size="xs" variant="secondary" testID="hub-rpc-retry" onPress={hub.refresh}>{copy("rpcRetry")}</V2Button>}
          >
            {hub.error() ?? ""}
          </InlineBanner>
        </View>
      </If>
      <If when={!!hub.notice()}>
        <View style={{ paddingHorizontal: hub.inset(), paddingTop: SPACE.sm }}>
          <InlineBanner tone="info" testID="hub-notice" title={hub.notice() ?? ""} />
        </View>
      </If>
      <If when={hub.view() === "discover"}><DiscoveryGrid hub={hub} acpCount={props.acpCount} /></If>
      <If when={hub.view() === "installed"}><InstalledSplit hub={hub} /></If>
      <If when={hub.view() === "accounts"}><UnifiedAccountsView hub={hub} /></If>
      <ImportPreviewModal hub={hub} />
    </If>
    <If when={!!hub.session()}><MockSidecarSplit hub={hub} /></If>
  </View>;
}
