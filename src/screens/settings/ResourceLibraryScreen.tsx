import { effect, signal, View } from "nsh";
import { countDetectedAcpAgents } from "./helpers";
import { ResourceComponentsPage } from "./ResourceComponentsPage";
import { ResourceHubScreen } from "./plugins/ResourceHubScreen";
import { usePluginHubState } from "./plugins/use-plugin-hub-state";
import { pendingShelf, type ResourceLibraryScreenProps } from "./resource-route";

export * from "./resource-route";

export function ResourceLibraryScreen(props: ResourceLibraryScreenProps) {
  const seeded = props.initialSkillsExpandedRepos || props.initialSkillCatalogOpen ||
    props.initialSkillCatalogPreviewSpec || props.initialConnectorCatalogOpen || props.initialConnectorCatalogConfirmId;
  const hub = usePluginHubState(seeded ? "components" : props.initialHubView);
  effect(() => {
    if (props.active !== false && pendingShelf()) {
      pendingShelf.set(false);
      hub.go("components");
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
  return (
    <View testID={props.testID ?? "screen-resources"} style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
      <If when={hub.view() === "components"}>
        <ResourceComponentsPage {...props} testID="resource-components" onBack={() => hub.go("discover")} />
      </If>
      <If when={hub.view() !== "components"}>
        <ResourceHubScreen hub={hub} acpCount={acpCount()} />
      </If>
    </View>
  );
}
