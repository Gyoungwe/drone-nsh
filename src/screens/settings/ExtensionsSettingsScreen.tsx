import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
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
import { InlineBanner, V2Button } from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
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
import { LinkSyncSection } from "./LinkSyncSection";
import { ModelsProvidersSection } from "./ModelsProvidersSection";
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
  onOpenMobilePreview?: () => void;
  activeProjectCwd?: string;
  initialUsageSelectedDate?: string | null;
  initialSkillsExpandedRepos?: readonly string[];
  initialSkillCatalogOpen?: boolean;
  initialSkillCatalogPreviewSpec?: { readonly source: string; readonly slug?: string };
  initialConnectorCatalogOpen?: boolean;
  initialConnectorCatalogConfirmId?: string;
  testID?: string;
}

interface NavItem {
  readonly id: SettingsDomainId;
  readonly label: string;
  readonly shortLabel: string;
  readonly badge?: number;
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

  // Domain 1: Models & Providers
  const quota = signal<AccountQuotaSnapshot | null>(null);
  const providers = signal<ProviderAuthInfo[]>([]);
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const translationModel = signal<string>("");

  // Domain 2: Skills & Extensions
  const skills = signal<SkillCatalogEntry[]>([]);
  const builtinExtensions = signal<BuiltinExtensionInfo[]>([]);
  const localExtensions = signal<LocalExtensionEntry[]>([]);

  // Domain 3: ACP & MCP
  const integrations = signal<IntegrationToggleEntry[]>([]);
  const connectors = signal<McpConnectorItem[]>([]);

  // Domain 4: General & Task Assistance
  const autoCompact = signal<boolean>(true);
  const permissionMode = signal<DroneSettingsSnapshot["permissionMode"]>("default");

  // Domain 5: Link & Sync
  const mobileLink = signal<MobileLinkStatus | null>(null);
  const webdavUrl = signal<string>("");
  const webdavUsername = signal<string>("");
  const webdavPasswordSet = signal<boolean>(false);
  const webdavEnabled = signal<boolean>(false);

  const reportLoadFailure = (err: unknown) => {
    loadError.set(
      extractErrorMessage(err, "部分设置数据读取失败，请检查后台连接。", "Some settings failed to load."),
    );
  };

  effect(() => {
    const client = props.client;
    if (props.connectionState !== "connected") return;
    let cancelled = false;
    loadError.set(null);

    const safe = <T,>(p: Promise<T> | undefined, onValue: (v: T) => void) => {
      if (!p) return;
      void p.then(
        (v) => {
          if (!cancelled) onValue(v);
        },
        (err) => {
          if (!cancelled) reportLoadFailure(err);
        },
      );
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

  const navItems = (): NavItem[] => [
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
      id: "sync",
      label: settingsT("navSync"),
      shortLabel: settingsT("navSyncShort"),
    },
  ];

  const renderSearchInput = () => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Input
        testID="settings-search-input"
        value={searchQuery()}
        placeholder={settingsT("searchPlaceholder")}
        onChange={(e) => searchQuery.set(e.value)}
        style={{ ...fieldStyle({ density: "compact", tone: "surface" }), flex: 1 }}
      />
      <If when={Boolean(searchQuery().trim())}>
        <V2Button
          testID="settings-search-clear"
          variant="ghost"
          size="xs"
          onPress={() => searchQuery.set("")}
        >
          {settingsT("searchClear")}
        </V2Button>
      </If>
    </View>
  );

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
          <View
            testID="settings-left-nav"
            accessibilityLabel={settingsT("tabsAria")}
            style={{
              width: 212,
              borderRightWidth: 1,
              borderRightColor: palette().border,
              paddingRight: 14,
              gap: 12,
            }}
          >
            {renderSearchInput()}

            <View style={{ gap: 2 }}>
              <Each of={navItems()} key={(item) => item.id}>
                {(item) => {
                  const active = () => currentDomain() === item().id;
                  return (
                    <Button
                      testID={`settings-nav-${item().id}`}
                      selected={active()}
                      onPress={() => setDomain(item().id)}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        borderRadius: RADIUS.control,
                        backgroundColor: active() ? palette().surfaceHover : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: active() ? "600" : "400",
                          color: active() ? palette().ink : palette().inkMuted,
                          numberOfLines: 1,
                          textOverflow: "ellipsis",
                        }}
                      >
                        {item().label}
                      </Text>
                      <If when={item().badge !== undefined}>
                        <Text
                          testID={`settings-nav-badge-${item().id}`}
                          style={{
                            fontSize: 11,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                            color: active() ? palette().ink : palette().inkSubtle,
                          }}
                        >
                          {String(item().badge)}
                        </Text>
                      </If>
                    </Button>
                  );
                }}
              </Each>
            </View>
          </View>

          {renderContent()}
        </View>
      </If>

      {/* Narrow Layout (< 720px): Compact Single-Row Top Switcher + Search + Full-Width Workspace */}
      <If when={!isWide()}>
        <View style={{ flex: 1, minHeight: 0, gap: 12 }}>
          <View
            testID="settings-compact-nav"
            accessibilityLabel={settingsT("tabsAria")}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 4,
              paddingBottom: 8,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
            }}
          >
            <Each of={navItems()} key={(item) => item.id}>
              {(item) => {
                const active = () => currentDomain() === item().id;
                return (
                  <Button
                    testID={`settings-nav-${item().id}`}
                    selected={active()}
                    onPress={() => setDomain(item().id)}
                    style={{
                      flex: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      paddingVertical: 6,
                      paddingHorizontal: 6,
                      borderRadius: RADIUS.pill,
                      backgroundColor: active() ? palette().primary : palette().surfaceSubtle,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: active() ? "600" : "500",
                        color: active() ? palette().primaryForeground : palette().inkMuted,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {item().shortLabel}
                    </Text>
                  </Button>
                );
              }}
            </Each>
          </View>

          {renderSearchInput()}

          {renderContent()}
        </View>
      </If>
    </View>
  );
}
