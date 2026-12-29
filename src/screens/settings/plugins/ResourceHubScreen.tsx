import { cleanup, effect, Text, untracked, View } from "nsh";
import { EditorialModal, InlineBanner, V2Button } from "../../../primitives";
import { palette, SPACE } from "../../../theme";
import { pendingDiscoverySection, pendingPluginTarget } from "../resource-route";
import { UnifiedAccountsView } from "./Accounts";
import { DiscoveryGrid } from "./DiscoveryGrid";
import { HubHeader } from "./HubHeader";
import { grow, note, stats, type } from "./HubParts";
import { ImportPluginModal } from "./ImportPluginModal";
import { InstalledSplit } from "./InstalledSplit";
import { PluginUpdatePreviewModal } from "./PluginUpdatePreviewModal";
import { copy, local } from "./strings-plugins";
import type { HubView, PluginHubDataSource } from "./types";
import { usePluginHubState, type Hub } from "./use-plugin-hub-state";

export function ResourceHubScreen(props: { hub?: Hub; initialHubView?: HubView; source?: PluginHubDataSource }) {
  const hub = props.hub ?? usePluginHubState(props.initialHubView, props.source);
  effect(() => {
    const nextSection = pendingDiscoverySection();
    if (!nextSection) return;
    pendingDiscoverySection.set(null);
    hub.discoverySection.set(nextSection);
    if (hub.view() !== "discover") hub.go("discover");
  });
  effect(() => {
    const target = pendingPluginTarget();
    if (!target) return;
    const packs = hub.data().packs;
    const match = packs.find((p) => p.pluginKey === target.pluginKey || p.id === target.pluginKey);
    if (!match) return;
    pendingPluginTarget.set(null);
    hub.open(match.id);
    if (target.tab) hub.tab.set(target.tab);
  });
  let lastProjectKey = hub.projectKey();
  effect(() => {
    const projChanged = hub.projectKey() !== lastProjectKey;
    lastProjectKey = hub.projectKey();
    if (projChanged || hub.disconnected()) {
      if (untracked(() => hub.uninstallTarget() !== null)) hub.uninstallTarget.set(null);
    }
    cleanup(() => {
      if (untracked(() => hub.uninstallTarget() !== null)) hub.uninstallTarget.set(null);
    });
  });
  const uninstallGrantsCount = () => {
    const target = hub.uninstallTarget();
    if (!target) return 0;
    const prefix = `${target.id}/`;
    return Object.entries(hub.data().grants).filter(([k, g]) => k.startsWith(prefix) && Boolean(g.accountId)).length;
  };

  return <View testID="plugin-hub" style={{ ...grow, backgroundColor: palette().canvas }} onLayout={event => {
    const w = event.bounds.size.width;
    if (w > 0) hub.width.set(w);
  }}>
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
          title={hub.errorTitle() ?? copy("rpcLoadFailed")}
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
    <If when={hub.view() === "discover"}><DiscoveryGrid hub={hub} /></If>
    <If when={hub.view() === "installed"}><InstalledSplit hub={hub} /></If>
    <If when={hub.view() === "accounts"}><UnifiedAccountsView hub={hub} /></If>
    <ImportPluginModal hub={hub} />
    <PluginUpdatePreviewModal hub={hub} />
    <EditorialModal
      open={Boolean(hub.uninstallTarget())}
      size="sm"
      testID="uninstall-confirm-modal"
      title={hub.uninstallTarget() ? `${copy("uninstallPackTitle")} · ${local(hub.uninstallTarget()!.name)}` : copy("uninstallPackTitle")}
      onClose={() => hub.uninstallTarget.set(null)}
      actions={[
        { id: "cancel", label: copy("cancel"), variant: "ghost", onPress: () => hub.uninstallTarget.set(null) },
        { id: "confirm", label: copy("uninstallPackConfirm"), variant: "destructive", onPress: hub.confirmUninstall },
      ]}
    >
      <If when={Boolean(hub.uninstallTarget())}>
        <View style={{ gap: SPACE.sm }}>
          <Text style={note()}>{copy("uninstallPackDesc")}</Text>
          <Text style={type("sm", palette().ink, true)}>
            {`${copy("uninstallPackScopePrefix")}${stats(hub.uninstallTarget()!)}`}
          </Text>
          <If when={uninstallGrantsCount() > 0}>
            <Text style={type("sm", palette().warn, true)}>
              {`${copy("uninstallPackGrantsPrefix")}${uninstallGrantsCount()}`}
            </Text>
          </If>
        </View>
      </If>
    </EditorialModal>
  </View>;
}
