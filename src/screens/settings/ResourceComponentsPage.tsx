import { effect, signal, View, windowSize } from "nsh";
import type {
  BuiltinExtensionInfo,
  DiscoveredExtensionEntry,
  DroneClient,
  IntegrationToggleEntry,
  LocalExtensionEntry,
  McpStatusSnapshot,
  SkillCatalogEntry,
} from "../../client";
import { isMethodMissingError } from "../../client/resource-truth-utils";
import { language } from "../../i18n";
import { InlineBanner, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { countDetectedAcpAgents, extractErrorMessage, isReadOnlyAcp } from "./helpers";
import type { McpConnectorItem } from "./mcp-shelf-actions";
import { ResourceAcpMasterDetail } from "./ResourceAcpMasterDetail";
import { countShelfExtensions } from "./ResourceDiscoveredExtensions";
import { ResourceExtensionMasterDetail } from "./ResourceExtensionMasterDetail";
import { ResourceLibraryHeader } from "./ResourceLibraryHeader";
import { ResourceMcpMasterDetail } from "./ResourceMcpMasterDetail";
import { ResourceSkillMasterDetail } from "./ResourceSkillMasterDetail";

import { pendingPluginTarget, requestOpenDiscoverySection, resourceLibraryTab, RESOURCE_NARROW_BREAKPOINT, type ResourceLibraryScreenProps, type ResourceLibraryTab } from "./resource-route";
import { copy } from "./plugins/strings-plugins";
import { SkillCatalogModal } from "./SkillCatalogModal";

export function ResourceComponentsPage(props: ResourceLibraryScreenProps & { onBack: () => void }) {
  const zh = () => language() === "zh";
  const loadError = signal<string | null>(null);
  const skills = signal<SkillCatalogEntry[]>([]);
  const builtinExtensions = signal<BuiltinExtensionInfo[]>([]);
  const localExtensions = signal<LocalExtensionEntry[]>([]);
  const integrations = signal<IntegrationToggleEntry[]>([]);
  const connectors = signal<McpConnectorItem[]>([]);
  const discoveredExtensions = signal<DiscoveredExtensionEntry[] | null>(null);
  const mcpStatus = signal<McpStatusSnapshot | null>(null);
  const searchQuery = signal("");
  const onlyActive = signal(false);
  const skillCatalogOpen = signal(Boolean(props.initialSkillCatalogOpen));
  const mcpAddNonce = signal(0);
  const extPickNonce = signal(0);
  const refreshingAcp = signal(false);
  const containerWidth = signal<number | null>(null);
  const cwd = () => props.activeProjectCwd || undefined;
  const isNarrow = () => (containerWidth() ?? windowSize().width) < RESOURCE_NARROW_BREAKPOINT;

  effect(() => {
    if (props.active !== false && pendingPluginTarget()) props.onBack();
  });

  /** Extensions: Pi-native inventory on new hosts, `builtin + local` on older ones. */
  const loadExtensions = async (client: DroneClient, requestCwd: string | undefined, isCancelled: () => boolean) => {
    const legacy = async () => {
      const [builtin, local] = await Promise.all([client.extensions?.listBuiltin(), client.extensions?.listLocal()]);
      if (isCancelled()) return;
      if (builtin) builtinExtensions.set(builtin);
      if (local) localExtensions.set(local);
      discoveredExtensions.set(null);
    };
    if (!client.settings.listExtensions) return legacy();
    try {
      const snap = await client.settings.listExtensions(requestCwd);
      if (isCancelled()) return;
      builtinExtensions.set(snap.builtin ?? []);
      localExtensions.set(snap.local ?? []);
      discoveredExtensions.set(Array.isArray(snap.discovered) ? snap.discovered : null);
    } catch (err) {
      if (isMethodMissingError(err)) return legacy();
      throw err;
    }
  };
  /** `-builtin:mcp` status; older hosts without the method simply show no banner. */
  const loadMcpStatus = async (client: DroneClient, requestCwd: string | undefined) => {
    if (!client.settings.getMcpStatus) return null;
    try {
      return await client.settings.getMcpStatus(requestCwd);
    } catch (err) {
      if (isMethodMissingError(err)) return null;
      throw err;
    }
  };

  let fetchEpoch = 0;
  let lastFetchedAt = 0;
  let lastKey = "";
  let lastClient: DroneClient | null = null;
  effect(() => {
    if (props.connectionState !== "connected") { fetchEpoch += 1; lastFetchedAt = 0; refreshingAcp.set(false); return; }
    if (props.active === false) return;
    const client = props.client;
    const key = props.activeProjectCwd ?? "";
    const requestCwd = key || undefined;
    const now = Date.now();
    if (lastClient === client && lastKey === key && lastFetchedAt > 0 && now - lastFetchedAt < 30_000) return;
    const epoch = ++fetchEpoch;
    refreshingAcp.set(false);
    lastClient = client; lastKey = key; lastFetchedAt = now;
    let cancelled = false;
    let pending = 0;
    const isStale = () => cancelled || epoch !== fetchEpoch;
    loadError.set(null);
    const safe = <T,>(p: Promise<T> | undefined, onValue: (v: T) => void) => {
      if (!p) return;
      pending += 1;
      void p.then(
        (v) => { if (!isStale()) onValue(v); },
        (err) => {
          if (isStale()) return;
          lastFetchedAt = 0;
          loadError.set(extractErrorMessage(err, "部分资源读取失败，请检查后台连接。", "Some resources failed to load."));
        },
      ).finally(() => {
        pending -= 1;
      });
    };
    safe(client.settings.listSkills(requestCwd), (list) => skills.set(list));
    safe(loadExtensions(client, requestCwd, isStale), () => {});
    safe(client.settings.listIntegrations(requestCwd), (list) => integrations.set(list));
    safe(loadMcpStatus(client, requestCwd), (status) => mcpStatus.set(status));
    safe(client.settings.listConnectors?.(), (list) => connectors.set(list));
    return () => {
      cancelled = true;
      if (pending > 0) lastFetchedAt = 0;
    };
  });

  const refreshAcp = async () => {
    if (refreshingAcp()) return;
    const reqEpoch = fetchEpoch;
    const reqCwd = cwd();
    refreshingAcp.set(true);
    try {
      const next = await props.client.settings.listIntegrations(reqCwd);
      if (reqEpoch !== fetchEpoch) return;
      integrations.set(next);
    } catch (err) {
      if (reqEpoch !== fetchEpoch) return;
      loadError.set(extractErrorMessage(err, "重新扫描 ACP 代理失败。", "Failed to scan ACP agents."));
    } finally {
      if (reqEpoch === fetchEpoch) refreshingAcp.set(false);
    }
  };

  const tabs = () => [
    { id: "skill" as const, label: "Skill", count: skills().length, testID: "resources-tab-skill" },
    {
      id: "mcp" as const,
      label: "MCP",
      count: integrations().filter((i) => i.kind === "mcp").length,
      testID: "resources-tab-mcp",
    },
    {
      id: "extensions" as const,
      label: zh() ? "拓展" : "Extensions",
      count: countShelfExtensions(builtinExtensions(), localExtensions(), discoveredExtensions()),
      testID: "resources-tab-extensions",
    },
    { id: "acp" as const, label: "ACP", count: countDetectedAcpAgents(integrations()), testID: "resources-tab-acp" },
  ];

  const onlyActiveLabel = () => {
    const tab = resourceLibraryTab();
    if (tab === "skill") return zh() ? "仅看已装" : "Installed only";
    if (tab === "acp") {
      const acpList = integrations().filter((i) => i.kind === "acp");
      if (acpList.length > 0 && acpList.every(isReadOnlyAcp)) {
        return zh() ? "仅看已装" : "Installed only";
      }
    }
    return zh() ? "仅看启用" : "Active only";
  };

  const selectTab = (next: ResourceLibraryTab) => {
    if (next !== resourceLibraryTab()) {
      searchQuery.set("");
      onlyActive.set(false);
    }
    resourceLibraryTab.set(next);
    props.onTabChange?.(next);
  };

  const goDiscovery = (section: "skills" | "biocontext") => {
    requestOpenDiscoverySection(section);
    props.onBack();
  };

  const handlePrimaryAction = () => {
    switch (resourceLibraryTab()) {
      case "skill":
        if (props.client.plugins && !props.initialSkillCatalogOpen) goDiscovery("skills");
        else skillCatalogOpen.set(true);
        break;
      case "mcp":
        mcpAddNonce.update((n) => n + 1);
        break;
      case "extensions":
        extPickNonce.update((n) => n + 1);
        break;
      case "acp":
        void refreshAcp();
        break;
    }
  };

  return (
    <View
      testID={props.testID ?? "screen-resources"}
      onLayout={(e) => {
        const w = e.bounds.size.width;
        if (w > 0 && containerWidth() !== w) containerWidth.set(w);
      }}
      style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0, backgroundColor: palette().stageCard }}
    >
      <View style={{ alignItems: "flex-start", paddingHorizontal: 12, paddingTop: 4 }}>
        <V2Button variant="ghost" size="sm" icon="chevron-left" onPress={props.onBack} testID="hub-back">
          {copy("backToPlugins")}
        </V2Button>
      </View>
      <ResourceLibraryHeader
        activeTab={resourceLibraryTab()}
        tabs={tabs()}
        searchQuery={searchQuery()}
        onlyActive={onlyActive()}
        onlyActiveLabel={onlyActiveLabel()}
        refreshingAcp={refreshingAcp()}
        narrow={isNarrow()}
        onSelectTab={selectTab}
        onSearchChange={(next) => searchQuery.set(next)}
        onToggleOnlyActive={() => onlyActive.update((v) => !v)}
        onPrimaryAction={handlePrimaryAction}
      />

      <If when={loadError() !== null}>
        <View style={{ paddingHorizontal: 16, paddingTop: 10 }}>
          <InlineBanner testID="resources-load-error" tone="err" title={loadError()!} />
        </View>
      </If>

      <View testID="resources-workbench-body" style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
        <If when={resourceLibraryTab() === "skill"}>
          <ResourceSkillMasterDetail
            client={props.client}
            skills={skills()}
            searchQuery={searchQuery()}
            onlyActive={onlyActive()}
            narrow={isNarrow()}
            onSkillsChange={(next) => skills.set(next)}
            onOpenDiscovery={() => goDiscovery("skills")}
            onPreviewSkill={props.onPreviewSkill}
            onOpenUsageStats={props.onOpenUsageStats}
            activeProjectCwd={props.activeProjectCwd}
            initialExpandedRepos={props.initialSkillsExpandedRepos}
          />
          <SkillCatalogModal
            open={skillCatalogOpen()}
            client={props.client}
            activeProjectCwd={props.activeProjectCwd}
            initialPreviewSpec={props.initialSkillCatalogPreviewSpec}
            onClose={() => skillCatalogOpen.set(false)}
            onInstalled={async () => {
              try { skills.set(await props.client.settings.listSkills(cwd())); } catch { /* keep current */ }
            }}
          />
        </If>
        <If when={resourceLibraryTab() === "mcp"}>
          <ResourceMcpMasterDetail
            client={props.client}
            integrations={integrations()}
            connectors={connectors()}
            searchQuery={searchQuery()}
            onlyActive={onlyActive()}
            narrow={isNarrow()}
            addModalNonce={mcpAddNonce()}
            onIntegrationsChange={(next) => integrations.set(next)}
            onConnectorsChange={(next) => connectors.set(next)}
            onOpenDiscovery={() => goDiscovery("biocontext")}
            activeProjectCwd={cwd()}
            mcpStatus={mcpStatus()}
            onMcpStatusChange={(next) => mcpStatus.set(next)}
          />
        </If>
        <If when={resourceLibraryTab() === "extensions"}>
          <ResourceExtensionMasterDetail
            client={props.client}
            builtinExtensions={builtinExtensions()}
            localExtensions={localExtensions()}
            discoveredExtensions={discoveredExtensions()}
            searchQuery={searchQuery()}
            onlyActive={onlyActive()}
            narrow={isNarrow()}
            pickNonce={extPickNonce()}
            onBuiltinExtensionsChange={(next) => builtinExtensions.set(next)}
            onLocalExtensionsChange={(next) => localExtensions.set(next)}
            onDiscoveredExtensionsChange={(next) => discoveredExtensions.set(next)}
            activeProjectCwd={cwd()}
            onReload={() => {
              const epoch = ++fetchEpoch;
              void loadExtensions(props.client, cwd(), () => epoch !== fetchEpoch).catch(() => {});
            }}
          />
        </If>
        <If when={resourceLibraryTab() === "acp"}>
          <ResourceAcpMasterDetail
            client={props.client}
            integrations={integrations()}
            searchQuery={searchQuery()}
            onlyActive={onlyActive()}
            narrow={isNarrow()}
            onIntegrationsChange={(next) => integrations.set(next)}
          />
        </If>
      </View>
    </View>
  );
}
