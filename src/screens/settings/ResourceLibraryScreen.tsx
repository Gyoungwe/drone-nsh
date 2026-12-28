import { cleanup, effect, signal, View } from "nsh";
import { InlineBanner } from "../../primitives";
import { SPACE } from "../../theme";
import { pathBasename } from "../../lib/format";
import { countDetectedAcpAgents } from "./helpers";
import { ResourceComponentsPage } from "./ResourceComponentsPage";
import { createRpcPluginHubDataSource } from "./plugins/rpc-hub-data";
import { EMPTY_HUB_STATE } from "./plugins/rpc-hub-mappers";
import { ResourceHubScreen } from "./plugins/ResourceHubScreen";
import { copy, local } from "./plugins/strings-plugins";
import type { PluginHubDataSource } from "./plugins/types";
import { usePluginHubState } from "./plugins/use-plugin-hub-state";
import { pendingShelf, type ResourceLibraryScreenProps } from "./resource-route";

const LEGACY_UNSUPPORTED_HUB_SOURCE: PluginHubDataSource = {
  snapshot: () => EMPTY_HUB_STATE,
  dispatch: () => {},
  disconnect: () => {},
  unsupported: () => true,
};

export * from "./resource-route";

export function ResourceLibraryScreen(props: ResourceLibraryScreenProps) {
  const seeded = props.initialSkillsExpandedRepos || props.initialSkillCatalogOpen ||
    props.initialSkillCatalogPreviewSpec || props.initialConnectorCatalogOpen || props.initialConnectorCatalogConfirmId;
  const source = props.dataSource ?? (
    props.client.plugins
      ? createRpcPluginHubDataSource(props.client, () => props.activeProjectCwd)
      : LEGACY_UNSUPPORTED_HUB_SOURCE
  );
  if (!props.dataSource && source.dispose) {
    effect(() => { cleanup(() => source.dispose?.()); });
  }
  const hub = usePluginHubState(seeded ? "components" : props.initialHubView, source, {
    activeProjectName: () => (props.activeProjectCwd ? pathBasename(props.activeProjectCwd) : undefined),
    activeProjectKey: () => props.activeProjectCwd?.trim() ?? "",
    onLaunchPrompt: ({ pack, message, viewer, requiredAccountMissing, openAccountTab }) => {
      if (!props.onLaunchPluginPrompt) return;
      void Promise.resolve(props.onLaunchPluginPrompt({
        pluginKey: pack.pluginKey ?? pack.id,
        packName: local(pack.name),
        promptText: message,
        cwd: props.activeProjectCwd,
        requiredAccountMissing,
        viewerId: viewer,
      }, openAccountTab)).then((res) => {
        if (!res) return;
        if (res.status === "missing_project") hub.notice.set(copy("selectProjectFirst"));
        else if (res.status === "missing_account") hub.notice.set(copy("accountRequiredToLaunch"));
        else if (res.status === "failed") hub.notice.set(res.error);
        else hub.notice.set(null);
      });
    },
    onOpenSidecar: ({ pack, viewer }) => {
      void props.onOpenSidecar?.({ pluginKey: pack.pluginKey ?? pack.id, viewId: viewer, cwd: props.activeProjectCwd });
    },
  });
  effect(() => {
    if (props.active !== false && pendingShelf()) {
      pendingShelf.set(false);
      hub.go("components");
    }
  });
  // Refresh real RPC hub when active project changes.
  let lastCwd = props.activeProjectCwd;
  effect(() => {
    const cwd = props.activeProjectCwd;
    if (cwd !== lastCwd) {
      lastCwd = cwd;
      if (source.isRpc) void source.refresh?.();
    }
  });
  // Keep the legacy ACP shortcut count live without mounting the four component shelves.
  const acpCount = signal<number | undefined>(undefined);
  effect(() => {
    if (props.active === false || hub.view() !== "discover" || props.connectionState !== "connected") return;
    let cancelled = false;
    void props.client.settings.listIntegrations(props.activeProjectCwd || undefined).then(
      items => { if (!cancelled) acpCount.set(countDetectedAcpAgents(items)); },
      () => { if (!cancelled) acpCount.set(undefined); },
    );
    return () => { cancelled = true; };
  });
  const isLegacyFallback = () => Boolean(source.unsupported?.());
  return (
    <View testID={props.testID ?? "screen-resources"} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <If when={isLegacyFallback()}>
        <View style={{ paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm }}>
          <InlineBanner tone="info" testID="hub-legacy-fallback" title={copy("legacyFallbackNotice")} />
        </View>
      </If>
      <If when={hub.view() === "components" || isLegacyFallback()}>
        <ResourceComponentsPage {...props} testID="resource-components" onBack={() => { if (!isLegacyFallback()) hub.go("discover"); }} />
      </If>
      <If when={hub.view() !== "components" && !isLegacyFallback()}>
        <ResourceHubScreen hub={hub} acpCount={acpCount()} />
      </If>
    </View>
  );
}
