import { effect, signal, Text, View, windowSize } from "nsh";
import type {
  BuiltinExtensionInfo,
  ConnectionState,
  DroneClient,
  IntegrationToggleEntry,
  LocalExtensionEntry,
  SkillCatalogEntry,
} from "../../client";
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

  let lastFetchedAt = 0;
  let lastKey = "";
  let lastClient: DroneClient | null = null;
  effect(() => {
    if (props.connectionState !== "connected") { lastFetchedAt = 0; return; }
    if (props.active === false) return;
    const client = props.client;
    const key = props.activeProjectCwd ?? "";
    const now = Date.now();
    if (lastClient === client && lastKey === key && lastFetchedAt > 0 && now - lastFetchedAt < 30_000) return;
    lastClient = client; lastKey = key; lastFetchedAt = now;
    let cancelled = false;
    loadError.set(null);
    const safe = <T,>(p: Promise<T> | undefined, onValue: (v: T) => void) => {
      if (!p) return;
      void p.then(
        (v) => { if (!cancelled) onValue(v); },
        (err) => {
          if (cancelled) return;
          lastFetchedAt = 0;
          loadError.set(extractErrorMessage(err, "部分资源读取失败，请检查后台连接。", "Some resources failed to load."));
        },
      );
    };
    safe(client.settings.listSkills(), (list) => skills.set(list));
    safe(client.extensions?.listBuiltin(), (list) => builtinExtensions.set(list));
    safe(client.extensions?.listLocal(), (list) => localExtensions.set(list));
    safe(client.settings.listIntegrations(), (list) => integrations.set(list));
    safe(client.settings.listConnectors?.(), (list) => connectors.set(list));
    return () => { cancelled = true; };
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
      count: countShelfExtensions(builtinExtensions(), localExtensions()),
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
          {zh() ? "技能、MCP、拓展与 ACP 代理，全部项目共享" : "Skills, MCP, extensions and ACP agents shared by every project"}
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
