import { effect, signal, View, windowSize } from "nsh";
import type {
  BuiltinExtensionInfo,
  ConnectionState,
  DiscoveredExtensionEntry,
  DroneClient,
  IntegrationToggleEntry,
  LocalExtensionEntry,
  McpStatusSnapshot,
  SkillCatalogEntry,
} from "../../client";
import { isMethodMissingError } from "../../client/resource-truth-utils";
import { language } from "../../i18n";
import { InlineBanner } from "../../primitives";
import { palette } from "../../theme";
import { extractErrorMessage, normalizeSettingsTab, type SettingsTabId } from "./helpers";
import type { McpConnectorItem } from "./mcp-shelf-actions";
import { countDetectedAcpAgents, isReadOnlyAcp } from "./ResourceAcpShelf";
import { ResourceAcpMasterDetail } from "./ResourceAcpMasterDetail";
import { countShelfExtensions } from "./ResourceExtensionShelf";
import { ResourceExtensionMasterDetail } from "./ResourceExtensionMasterDetail";
import { ResourceLibraryHeader } from "./ResourceLibraryHeader";
import { ResourceMcpMasterDetail } from "./ResourceMcpMasterDetail";
import { ResourceSkillMasterDetail } from "./ResourceSkillMasterDetail";

/** The four shelves of the 资源库 (Resources) page, in the order the owner asked for. */
export type ResourceLibraryTab = "skill" | "mcp" | "extensions" | "acp";

/** Responsive breakpoint: below 780pt, inspector degrades smoothly to a stacked bottom panel. */
export const RESOURCE_NARROW_BREAKPOINT = 780;

/** Which shelf the 资源库 shows; old settings entry points (`skills`, `mcp`…) land here too. */
export const resourceLibraryTab = signal<ResourceLibraryTab>("skill");

/**
 * Maps any shelf id, current or legacy (`skills`, `integrations`, `connections`…), onto one of
 * the four shelves; unknown ids fall back to `skill`.
 */
export function normalizeResourceLibraryTab(raw: string | undefined | null): ResourceLibraryTab {
  switch (raw) {
    case "mcp":
    case "integrations":
    case "connections":
      return "mcp";
    case "extensions":
      return "extensions";
    case "acp":
      return "acp";
    default:
      return "skill";
  }
}

/**
 * The settings sub-tabs that moved to 资源库: returns the shelf an old `settings` + tab request
 * should open, or `null` when the tab still belongs to settings.
 */
export function resourceTabForSettingsTab(tab: SettingsTabId | undefined): ResourceLibraryTab | null {
  if (!tab) return null;
  const domain = normalizeSettingsTab(tab);
  return domain === "skills" || domain === "integrations" ? normalizeResourceLibraryTab(tab) : null;
}

export interface ResourceLibraryScreenProps {
  readonly client: DroneClient;
  readonly connectionState: ConnectionState;
  readonly active?: boolean;
  readonly activeProjectCwd?: string;
  readonly onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  readonly onOpenUsageStats?: () => void;
  /** Fired when the viewer switches shelves (the host closes a skill preview off the skills shelf). */
  readonly onTabChange?: (tab: ResourceLibraryTab) => void;
  readonly testID?: string;
  /** Test / deep-link seeds, passed straight to the shelves. */
  readonly initialSkillsExpandedRepos?: readonly string[];
  readonly initialSkillCatalogOpen?: boolean;
  readonly initialSkillCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
  readonly initialConnectorCatalogOpen?: boolean;
  readonly initialConnectorCatalogConfirmId?: string;
}

/**
 * 资源库 (Plan A Master-Detail):
 * single-row editorial header + left 36px compact index list + right ~300px inspector panel.
 * Smoothly degrades to single-column / bottom inspector when width < 780pt.
 */
export function ResourceLibraryScreen(props: ResourceLibraryScreenProps) {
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

  const handlePrimaryAction = () => {
    switch (resourceLibraryTab()) {
      case "skill":
        skillCatalogOpen.set(true);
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
        <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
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
            catalogOpen={skillCatalogOpen()}
            onCatalogOpenChange={(open) => skillCatalogOpen.set(open)}
            onSkillsChange={(next) => skills.set(next)}
            onPreviewSkill={props.onPreviewSkill}
            onOpenUsageStats={props.onOpenUsageStats}
            activeProjectCwd={props.activeProjectCwd}
            initialExpandedRepos={props.initialSkillsExpandedRepos}
            initialCatalogPreviewSpec={props.initialSkillCatalogPreviewSpec}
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
            activeProjectCwd={cwd()}
            mcpStatus={mcpStatus()}
            onMcpStatusChange={(next) => mcpStatus.set(next)}
            initialCatalogOpen={props.initialConnectorCatalogOpen}
            initialCatalogConfirmId={props.initialConnectorCatalogConfirmId}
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
