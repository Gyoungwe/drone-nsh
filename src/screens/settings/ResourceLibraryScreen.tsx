import { effect, signal, Text, View, windowSize } from "nsh";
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
import { InlineBanner, InsetScrollArea, UnderlineTabs } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { isCompactWidth, PAGE } from "../../theme/page";
import { extractErrorMessage, normalizeSettingsTab, type SettingsTabId } from "./helpers";
import type { McpConnectorItem } from "./mcp-shelf-actions";
import { countDetectedAcpAgents, ResourceAcpShelf } from "./ResourceAcpShelf";
import { countShelfExtensions, ResourceExtensionShelf } from "./ResourceExtensionShelf";
import { ResourceMcpShelf } from "./ResourceMcpShelf";
import { ResourceSkillShelf } from "./ResourceSkillShelf";
import { SETTINGS_LAYOUT } from "./SettingsNavRail";

/** The four shelves of the 资源库 (Resources) page, in the order the owner asked for. */
export type ResourceLibraryTab = "skill" | "mcp" | "extensions" | "acp";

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
 * 资源库: a full-width page with one quiet header row (title + `Skill n | MCP n | 拓展 n | ACP n`)
 * over four single-purpose shelves, each a stack of single-layer cards.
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
  const cwd = () => props.activeProjectCwd || undefined;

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
    if (props.connectionState !== "connected") { fetchEpoch += 1; lastFetchedAt = 0; return; }
    if (props.active === false) return;
    const client = props.client;
    const key = props.activeProjectCwd ?? "";
    const requestCwd = key || undefined;
    const now = Date.now();
    if (lastClient === client && lastKey === key && lastFetchedAt > 0 && now - lastFetchedAt < 30_000) return;
    const epoch = ++fetchEpoch;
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

  const padX = () => (isCompactWidth(windowSize().width) ? 16 : SETTINGS_LAYOUT.contentPadX);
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
  const selectTab = (next: ResourceLibraryTab) => {
    resourceLibraryTab.set(next);
    props.onTabChange?.(next);
  };

  return (
    <View
      testID={props.testID ?? "screen-resources"}
      style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0, backgroundColor: palette().stageCard }}
    >
      <View
        testID="resources-header"
        style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", columnGap: 24, rowGap: 4, paddingHorizontal: padX(), paddingTop: 14, borderBottomWidth: 1, borderBottomColor: palette().border }}
      >
        <Text style={{ fontSize: PAGE.title, fontWeight: "600", color: palette().ink, paddingBottom: 9 }}>
          {zh() ? "资源库" : "Resources"}
        </Text>
        <UnderlineTabs<ResourceLibraryTab>
          testID="resources-tabs"
          ariaLabel={zh() ? "资源库分栏" : "Resource shelves"}
          value={resourceLibraryTab()}
          onChange={selectTab}
          tabs={tabs()}
        />
        <View style={{ flex: 1 }} />
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingBottom: 10 }}>
          {zh() ? "技能、MCP、拓展与 ACP 代理，随当前项目刷新" : "Skills, MCP, extensions and ACP agents for the current project"}
        </Text>
      </View>

      <InsetScrollArea
        testID="resources-content-scroll"
        style={{ flex: 1, minWidth: 0 }}
        contentStyle={{ paddingTop: SETTINGS_LAYOUT.contentPadTop, paddingHorizontal: padX(), paddingBottom: PAGE.scrollBottom + 12, gap: SETTINGS_LAYOUT.sectionGap }}
      >
        <If when={loadError() !== null}>
          <InlineBanner testID="resources-load-error" tone="err" title={loadError()!} />
        </If>
        <If when={resourceLibraryTab() === "skill"}>
          <ResourceSkillShelf
            client={props.client}
            skills={skills()}
            onSkillsChange={(next) => skills.set(next)}
            onPreviewSkill={props.onPreviewSkill}
            onOpenUsageStats={props.onOpenUsageStats}
            activeProjectCwd={props.activeProjectCwd}
            initialExpandedRepos={props.initialSkillsExpandedRepos}
            initialCatalogOpen={props.initialSkillCatalogOpen}
            initialCatalogPreviewSpec={props.initialSkillCatalogPreviewSpec}
          />
        </If>
        <If when={resourceLibraryTab() === "mcp"}>
          <ResourceMcpShelf
            client={props.client}
            integrations={integrations()}
            connectors={connectors()}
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
          <ResourceExtensionShelf
            client={props.client}
            builtinExtensions={builtinExtensions()}
            localExtensions={localExtensions()}
            onBuiltinExtensionsChange={(next) => builtinExtensions.set(next)}
            onLocalExtensionsChange={(next) => localExtensions.set(next)}
            discoveredExtensions={discoveredExtensions()}
            onDiscoveredExtensionsChange={(next) => discoveredExtensions.set(next)}
            activeProjectCwd={cwd()}
            onReload={() => {
              const epoch = ++fetchEpoch;
              void loadExtensions(props.client, cwd(), () => epoch !== fetchEpoch).catch(() => {});
            }}
          />
        </If>
        <If when={resourceLibraryTab() === "acp"}>
          <ResourceAcpShelf
            client={props.client}
            integrations={integrations()}
            onIntegrationsChange={(next) => integrations.set(next)}
          />
        </If>
      </InsetScrollArea>
    </View>
  );
}
