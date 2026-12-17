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
import { AcpMcpSection, type McpConnectorItem } from "./AcpMcpSection";
import { countAvailableIntegrations, extractErrorMessage, normalizeSettingsTab, type SettingsTabId } from "./helpers";
import { SETTINGS_LAYOUT } from "./SettingsNavRail";
import { SkillsExtensionsSection } from "./SkillsExtensionsSection";

/** The two shelves of the 资源库 (Resources) page. */
export type ResourceLibraryTab = "skills" | "integrations";

/** Which shelf the 资源库 shows; old settings entry points (`skills`, `mcp`…) land here too. */
export const resourceLibraryTab = signal<ResourceLibraryTab>("skills");

/**
 * The settings sub-tabs that moved to 资源库: returns the shelf an old `settings` + tab request
 * should open, or `null` when the tab still belongs to settings.
 */
export function resourceTabForSettingsTab(tab: SettingsTabId | undefined): ResourceLibraryTab | null {
  if (!tab) return null;
  const domain = normalizeSettingsTab(tab);
  return domain === "skills" || domain === "integrations" ? domain : null;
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
  /** Test / deep-link seeds, passed straight to the two sections. */
  readonly initialSkillsExpandedRepos?: readonly string[];
  readonly initialSkillCatalogOpen?: boolean;
  readonly initialSkillCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
  readonly initialConnectorCatalogOpen?: boolean;
  readonly initialConnectorCatalogConfirmId?: string;
}

/**
 * 资源库: a full-width page with one quiet header row (title + `技能与扩展 n | ACP 与 MCP n`) over
 * the very same skills/extensions and ACP/MCP sections settings used to host.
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
    { id: "skills" as const, label: zh() ? "技能与扩展" : "Skills & Extensions", count: skills().length, testID: "resources-tab-skills" },
    {
      id: "integrations" as const,
      label: zh() ? "ACP 与 MCP" : "ACP & MCP",
      count: countAvailableIntegrations(integrations()),
      testID: "resources-tab-integrations",
    },
  ];

  return (
    <View
      testID={props.testID ?? "screen-resources"}
      style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0, backgroundColor: palette().stageCard }}
    >
      <View
        testID="resources-header"
        style={{ flexDirection: "row", alignItems: "flex-end", gap: 24, paddingHorizontal: padX(), paddingTop: 14, borderBottomWidth: 1, borderBottomColor: palette().border }}
      >
        <Text style={{ fontSize: PAGE.title, fontWeight: "600", color: palette().ink, paddingBottom: 9 }}>
          {zh() ? "资源库" : "Resources"}
        </Text>
        <UnderlineTabs<ResourceLibraryTab>
          testID="resources-tabs"
          ariaLabel={zh() ? "资源库分栏" : "Resource shelves"}
          value={resourceLibraryTab()}
          onChange={(next) => { resourceLibraryTab.set(next); props.onTabChange?.(next); }}
          tabs={tabs()}
        />
        <View style={{ flex: 1 }} />
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, paddingBottom: 10 }}>
          {zh() ? "技能、扩展与外部连接，全部项目共享" : "Skills, extensions and connections shared by every project"}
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
        <If when={resourceLibraryTab() === "skills"}>
          <SkillsExtensionsSection
            client={props.client}
            skills={skills()}
            builtinExtensions={builtinExtensions()}
            localExtensions={localExtensions()}
            searchQuery=""
            onSkillsChange={(next) => skills.set(next)}
            onBuiltinExtensionsChange={(next) => builtinExtensions.set(next)}
            onLocalExtensionsChange={(next) => localExtensions.set(next)}
            onPreviewSkill={props.onPreviewSkill}
            onOpenUsageStats={props.onOpenUsageStats}
            activeProjectCwd={props.activeProjectCwd}
            initialExpandedRepos={props.initialSkillsExpandedRepos}
            initialCatalogOpen={props.initialSkillCatalogOpen}
            initialCatalogPreviewSpec={props.initialSkillCatalogPreviewSpec}
          />
        </If>
        <If when={resourceLibraryTab() === "integrations"}>
          <AcpMcpSection
            client={props.client}
            integrations={integrations()}
            connectors={connectors()}
            searchQuery=""
            onIntegrationsChange={(next) => integrations.set(next)}
            onConnectorsChange={(next) => connectors.set(next)}
            initialCatalogOpen={props.initialConnectorCatalogOpen}
            initialCatalogConfirmId={props.initialConnectorCatalogConfirmId}
          />
        </If>
      </InsetScrollArea>
    </View>
  );
}
