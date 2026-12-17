import { effect, Scroll, signal, View, windowSize } from "nsh";
import type {
  AccountQuotaSnapshot,
  BuiltinExtensionInfo,
  ConnectionState,
  DroneClient,
  DroneSettingsSnapshot,
  FastBrainStatus,
  IntegrationToggleEntry,
  LocalExtensionEntry,
  MobileLinkStatus,
  ModelInfo,
  ProviderAuthInfo,
  SkillCatalogEntry,
} from "../../client";
import { connectedModels } from "../../client/model-options";
import { settingsTabToUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";
import { InlineBanner } from "../../primitives";
import { isCompactWidth, PAGE, pageStyle } from "../../theme/page";
import { AcpMcpSection, type McpConnectorItem } from "./AcpMcpSection";
import { GeneralFastBrainSection } from "./GeneralFastBrainSection";
import {
  countAvailableIntegrations,
  extractErrorMessage,
  normalizeSettingsTab,
  validateWebdavUrl,
  type SettingsDomainId,
  type SettingsTabId,
} from "./helpers";
import { HarnessSettingsSection } from "./HarnessSettingsSection";
import { harnessT } from "./harness-strings";
import { LinkSyncSection } from "./LinkSyncSection";
import { ModelsProvidersSection } from "./ModelsProvidersSection";
import { SettingsCompactNav, SettingsWideNavRail, type SettingsNavItem } from "./SettingsNavRail";
import { SkillsExtensionsSection } from "./SkillsExtensionsSection";
import { settingsT } from "./strings";
import { UsageStatsSection } from "./UsageStatsSection";

export { validateWebdavUrl, type SettingsDomainId, type SettingsTabId };

export interface ExtensionsSettingsScreenProps {
  client: DroneClient;
  connectionState: ConnectionState;
  stageWidth?: number;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  onFastBrainChange?: (status: FastBrainStatus) => void;
  onDefaultModelChange?: (ref: string) => void;
  onModelsChanged?: (models: ModelInfo[]) => void;
  onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  onOpenGovernance?: (onChanged: () => void) => void;
  onOpenMobilePreview?: () => void;
  activeProjectCwd?: string;
  initialUsageSelectedDate?: string | null;
  initialSkillsExpandedRepos?: readonly string[];
  initialSkillCatalogOpen?: boolean;
  initialSkillCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
  initialConnectorCatalogOpen?: boolean;
  initialConnectorCatalogConfirmId?: string;
  active?: boolean;
  testID?: string;
}

export function ExtensionsSettingsScreen(props: ExtensionsSettingsScreenProps) {
  const internalTab = signal<SettingsDomainId>(normalizeSettingsTab(props.activeTab));
  const currentDomain = (): SettingsDomainId =>
    props.activeTab !== undefined ? normalizeSettingsTab(props.activeTab) : internalTab();

  const setDomain = (next: SettingsDomainId) => {
    const prev = currentDomain();
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
    if (next !== prev) {
      trackUsageEvent(props.client, "ui", settingsTabToUsageKey(next));
    }
  };

  const searchQuery = signal("");
  const loadError = signal<string | null>(null);

  const quota = signal<AccountQuotaSnapshot | null>(null);
  const providers = signal<ProviderAuthInfo[]>([]);
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const translationModel = signal<string>("");

  const skills = signal<SkillCatalogEntry[]>([]);
  const builtinExtensions = signal<BuiltinExtensionInfo[]>([]);
  const localExtensions = signal<LocalExtensionEntry[]>([]);

  const integrations = signal<IntegrationToggleEntry[]>([]);
  const connectors = signal<McpConnectorItem[]>([]);

  const autoCompact = signal<boolean>(true);
  const permissionMode = signal<DroneSettingsSnapshot["permissionMode"]>("default");

  const mobileLink = signal<MobileLinkStatus | null>(null);
  const webdavUrl = signal<string>("");
  const webdavUsername = signal<string>("");
  const webdavPasswordSet = signal<boolean>(false);
  const webdavEnabled = signal<boolean>(false);

  const reportLoadFailure = (err: unknown) => {
    lastFetchedAt = 0;
    loadError.set(extractErrorMessage(err, "部分设置数据读取失败，请检查后台连接。", "Some settings failed to load."));
  };

  let lastFetchedAt = 0, lastFetchedKey = "";
  let lastFetchedClient: DroneClient | null = null;
  effect(() => {
    if (props.connectionState !== "connected") { lastFetchedAt = 0; return; }
    if (props.active === false) return;
    const client = props.client;
    const key = props.activeProjectCwd ?? "";
    const now = Date.now();
    if (lastFetchedClient === client && lastFetchedKey === key && lastFetchedAt > 0 && now - lastFetchedAt < 30_000) return;
    lastFetchedClient = client; lastFetchedKey = key; lastFetchedAt = now;
    let cancelled = false;
    loadError.set(null);

    const safe = <T,>(p: Promise<T> | undefined, onValue: (v: T) => void) => {
      if (!p) return;
      void p.then((v) => { if (!cancelled) onValue(v); }, (err) => { if (!cancelled) reportLoadFailure(err); });
    };

    safe(client.settings.get(), (snap) => {
      defaultModel.set(snap.defaultModel ?? "");
      translationModel.set(snap.translationModel ?? "");
      autoCompact.set(Boolean(snap.autoCompact));
      permissionMode.set(snap.permissionMode ?? "default");
      webdavUrl.set(snap.webdavUrl ?? "");
      webdavUsername.set(snap.webdavUsername ?? "");
      webdavPasswordSet.set(Boolean(snap.webdavPasswordSet));
      webdavEnabled.set(Boolean(snap.webdavEnabled));
    });

    // Subscription quota is optional (unavailable on pure API-key setups such as DeepSeek).
    // Never surface quota unavailability as a top-level red error banner.
    if (client.statusBar?.quota) {
      void client.statusBar.quota().then(
        (q) => {
          if (!cancelled) quota.set(q);
        },
        () => {
          if (!cancelled) quota.set(null);
        },
      );
    }
    let loadedProviders: ProviderAuthInfo[] | null = null;
    let loadedModels: ModelInfo[] | null = null;
    const syncLoadedCatalog = () => {
      if (loadedProviders && loadedModels) {
        props.onModelsChanged?.(connectedModels(loadedModels, loadedProviders));
      }
    };
    safe(client.settings.listProviders(), (list) => {
      providers.set(list);
      loadedProviders = list;
      syncLoadedCatalog();
    });
    safe(client.settings.listModels(), (list) => {
      models.set(list);
      loadedModels = list;
      syncLoadedCatalog();
    });
    safe(client.settings.listSkills(), (list) => skills.set(list));
    safe(client.extensions?.listBuiltin(), (list) => builtinExtensions.set(list));
    safe(client.extensions?.listLocal(), (list) => localExtensions.set(list));
    safe(client.settings.listIntegrations(), (list) => integrations.set(list));
    safe(client.settings.listConnectors?.(), (list) => connectors.set(list));
    safe(client.settings.mobileLinkStatus(), (status) => mobileLink.set(status));

    return () => {
      cancelled = true;
    };
  });

  const handleModelsChanged = (next: ModelInfo[]) => {
    models.set(next);
    props.onModelsChanged?.(connectedModels(next, providers()));
  };

  const handleProvidersChanged = (next: ProviderAuthInfo[]) => {
    providers.set(next);
    props.onModelsChanged?.(connectedModels(models(), next));
  };

  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveWidth() >= 720 && windowSize().width > 1080;
  const contentWidth = () => {
    const stage = Math.min(effectiveWidth(), PAGE.maxWidth);
    const padX = isCompactWidth(windowSize().width) ? 24 : 40;
    const inner = Math.max(320, stage - padX);
    return isWide() ? Math.max(360, inner - 212 - 20) : inner;
  };

  const navItems = (): SettingsNavItem[] => [
    {
      id: "models",
      label: settingsT("navModels"),
      shortLabel: settingsT("navModelsShort"),
      badge: connectedModels(models(), providers()).filter((m) => m.enabled === true).length,
    },
    {
      id: "skills",
      label: settingsT("navSkills"),
      shortLabel: settingsT("navSkillsShort"),
      badge: skills().length,
    },
    {
      id: "integrations",
      label: settingsT("navIntegrations"),
      shortLabel: settingsT("navIntegrationsShort"),
      badge: countAvailableIntegrations(integrations()),
    },
    {
      id: "usage",
      label: settingsT("navUsage"),
      shortLabel: settingsT("navUsageShort"),
    },
    {
      id: "fastbrain",
      label: settingsT("navGeneral"),
      shortLabel: settingsT("navGeneralShort"),
    },
    {
      id: "harness",
      label: harnessT("navLabel"),
      shortLabel: harnessT("navShortLabel"),
    },
    {
      id: "sync",
      label: settingsT("navSync"),
      shortLabel: settingsT("navSyncShort"),
    },
  ];

  const renderContent = () => (
    <Scroll
      testID="settings-content-scroll"
      style={{ flex: 1, minWidth: 0 }}
      contentStyle={{ paddingBottom: PAGE.scrollBottom + 12, gap: 16 }}
    >
      <If when={loadError() !== null}>
        <InlineBanner
          testID="settings-load-error"
          tone="err"
          title={loadError()!}
        />
      </If>

      <If when={currentDomain() === "models"}>
        <ModelsProvidersSection
          client={props.client}
          quota={quota()}
          providers={providers()}
          models={models()}
          defaultModel={defaultModel()}
          translationModel={translationModel()}
          searchQuery={searchQuery()}
          onProvidersChange={handleProvidersChanged}
          onModelsChange={handleModelsChanged}
          onDefaultModelChange={(ref) => {
            defaultModel.set(ref);
            props.onDefaultModelChange?.(ref);
          }}
          onTranslationModelChange={(ref) => translationModel.set(ref)}
        />
      </If>

      <If when={currentDomain() === "skills"}>
        <SkillsExtensionsSection
          client={props.client}
          skills={skills()}
          builtinExtensions={builtinExtensions()}
          localExtensions={localExtensions()}
          searchQuery={searchQuery()}
          onSkillsChange={(next) => skills.set(next)}
          onBuiltinExtensionsChange={(next) => builtinExtensions.set(next)}
          onLocalExtensionsChange={(next) => localExtensions.set(next)}
          onPreviewSkill={props.onPreviewSkill}
          onOpenUsageStats={() => setDomain("usage")}
          activeProjectCwd={props.activeProjectCwd}
          initialExpandedRepos={props.initialSkillsExpandedRepos}
          initialCatalogOpen={props.initialSkillCatalogOpen}
          initialCatalogPreviewSpec={props.initialSkillCatalogPreviewSpec}
        />
      </If>

      <If when={currentDomain() === "integrations"}>
        <AcpMcpSection
          client={props.client}
          integrations={integrations()}
          connectors={connectors()}
          searchQuery={searchQuery()}
          onIntegrationsChange={(next) => integrations.set(next)}
          onConnectorsChange={(next) => connectors.set(next)}
          initialCatalogOpen={props.initialConnectorCatalogOpen}
          initialCatalogConfirmId={props.initialConnectorCatalogConfirmId}
        />
      </If>

      <If when={currentDomain() === "usage"}>
        <UsageStatsSection
          client={props.client}
          contentWidth={contentWidth()}
          initialSelectedDate={props.initialUsageSelectedDate}
          onOpenGovernance={props.onOpenGovernance}
          onUsageReset={() => {
            void props.client.settings.listSkills().then(
              (fresh) => skills.set(fresh),
              () => skills.update((list) => list.map((s) => ({ ...s, usageCount: 0, lastUsedAt: null }))),
            );
          }}
        />
      </If>

      <If when={currentDomain() === "fastbrain"}>
        <GeneralFastBrainSection
          client={props.client}
          connectionState={props.connectionState}
          autoCompact={autoCompact()}
          permissionMode={permissionMode()}
          onFastBrainChange={props.onFastBrainChange}
          onAutoCompactChange={(next) => autoCompact.set(next)}
          onPermissionModeChange={(next) => permissionMode.set(next)}
        />
      </If>

      <If when={currentDomain() === "harness"}>
        <HarnessSettingsSection
          client={props.client}
          connectionState={props.connectionState}
          activeProjectCwd={props.activeProjectCwd}
          contentWidth={contentWidth()}
        />
      </If>
      <If when={currentDomain() === "sync"}>
        <LinkSyncSection
          client={props.client}
          mobileLink={mobileLink()}
          webdavUrl={webdavUrl()}
          webdavUsername={webdavUsername()}
          webdavPasswordSet={webdavPasswordSet()}
          webdavEnabled={webdavEnabled()}
          onMobileLinkChange={(next) => mobileLink.set(next)}
          onWebdavChange={(patch) => {
            webdavUrl.set(patch.url);
            webdavUsername.set(patch.username);
            webdavPasswordSet.set(patch.passwordSet);
            webdavEnabled.set(patch.enabled);
          }}
          onOpenMobilePreview={props.onOpenMobilePreview}
        />
      </If>
    </Scroll>
  );

  return (
    <View testID={props.testID ?? "screen-settings"} style={pageStyle()}>
      {/* Wide Layout (>= 720px): 212px Left Hairline Nav + Full-Width Paper Light Workspace */}
      <If when={isWide()}>
        <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 20 }}>
          <SettingsWideNavRail
            items={navItems()}
            currentDomain={currentDomain()}
            searchQuery={searchQuery()}
            onSearchChange={(q) => searchQuery.set(q)}
            onSelectDomain={setDomain}
          />
          {renderContent()}
        </View>
      </If>

      {/* Narrow Layout (< 720px): Compact Single-Row Top Switcher + Search + Full-Width Workspace */}
      <If when={!isWide()}>
        <View style={{ flex: 1, minHeight: 0, gap: 12 }}>
          <SettingsCompactNav
            items={navItems()}
            currentDomain={currentDomain()}
            searchQuery={searchQuery()}
            onSearchChange={(q) => searchQuery.set(q)}
            onSelectDomain={setDomain}
          />
          {renderContent()}
        </View>
      </If>
    </View>
  );
}
