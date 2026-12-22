import { effect, signal, View, windowSize } from "nsh";
import type {
  AccountQuotaSnapshot,
  ConnectionState,
  DroneClient,
  DroneSettingsSnapshot,
  FastBrainStatus,
  MobileLinkStatus,
  ModelInfo,
  ProviderAuthInfo,
  SkillCatalogEntry,
} from "../../client";
import { connectedModels } from "../../client/model-options";
import { settingsTabToUsageKey, trackUsageEvent } from "../../lib/usage-telemetry";
import { InlineBanner, InsetScrollArea } from "../../primitives";
import { palette } from "../../theme";
import { isCompactWidth, PAGE } from "../../theme/page";
import { AboutSection } from "./AboutSection";
import { AppearanceSection } from "./AppearanceSection";
import {
  extractErrorMessage,
  normalizeSettingsTab,
  validateWebdavUrl,
  type SettingsDomainId,
  type SettingsTabId,
} from "./helpers";
import { HarnessSettingsSection } from "./HarnessSettingsSection";
import { LinkSyncSection } from "./LinkSyncSection";
import { ModelsProvidersSection } from "./ModelsProvidersSection";
import { buildSettingsNavItems, SETTINGS_LAYOUT, SettingsCompactNav, SettingsWideNavRail } from "./SettingsNavRail";
import { UsageStatsSection } from "./UsageStatsSection";

export { validateWebdavUrl, type SettingsDomainId, type SettingsTabId };

const FORM_DOMAINS: ReadonlySet<SettingsDomainId> = new Set<SettingsDomainId>(["appearance", "about", "sync"]);

export interface ExtensionsSettingsScreenProps {
  client: DroneClient;
  connectionState: ConnectionState;
  stageWidth?: number;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  onFastBrainChange?: (status: FastBrainStatus) => void;
  onDefaultModelChange?: (ref: string) => void;
  onModelsChanged?: (models: ModelInfo[]) => void;
  /** Fired after a quota refresh so the status bar shows the same numbers. */
  onQuotaChange?: (quota: AccountQuotaSnapshot | null) => void;
  onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  onOpenGovernance?: (onChanged: () => void) => void;
  onOpenMobilePreview?: () => void;
  activeProjectCwd?: string;
  initialUsageSelectedDate?: string | null;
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
  const quotaUpdatedAt = signal<number | null>(null);
  const providers = signal<ProviderAuthInfo[]>([]);
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const translationModel = signal<string>("");

  const skills = signal<SkillCatalogEntry[]>([]);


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
    queueMicrotask(() => {
      if (!cancelled) loadError.set(null);
    });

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
          if (cancelled) return;
          quota.set(q);
          quotaUpdatedAt.set(Date.now());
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
    safe(client.settings.mobileLinkStatus(), (status) => mobileLink.set(status));

    return () => {
      cancelled = true;
    };
  });

  /** Re-reads subscription quota from the host; throws so the caller can show an inline failure. */
  const refreshQuota = async (): Promise<void> => {
    const read = props.client.statusBar?.quota;
    if (!read) throw new Error("quota unavailable");
    const next = await read.call(props.client.statusBar);
    quota.set(next);
    quotaUpdatedAt.set(Date.now());
    props.onQuotaChange?.(next);
  };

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
  const padX = () => (isCompactWidth(windowSize().width) ? 16 : SETTINGS_LAYOUT.contentPadX);
  const contentWidth = () => {
    const inner = Math.max(320, effectiveWidth() - padX() * 2);
    return isWide() ? Math.max(360, inner - SETTINGS_LAYOUT.railWidth - 1) : inner;
  };
  /** Form-style domains read best as a left-aligned column; canvases take the full width. */
  const contentMaxWidth = () => (FORM_DOMAINS.has(currentDomain()) ? SETTINGS_LAYOUT.formMaxWidth : undefined);

  const navItems = () =>
    buildSettingsNavItems({ enabledModels: connectedModels(models(), providers()).filter((m) => m.enabled === true).length });

  const renderContent = () => (
    <InsetScrollArea
      testID="settings-content-scroll"
      style={{ flex: 1, minWidth: 0 }}
      contentStyle={{
        paddingTop: SETTINGS_LAYOUT.contentPadTop,
        paddingHorizontal: padX(),
        paddingBottom: PAGE.scrollBottom + 12,
        gap: SETTINGS_LAYOUT.sectionGap,
      }}
    >
      <View
        testID="settings-content-column"
        style={{ width: "100%", maxWidth: contentMaxWidth(), gap: SETTINGS_LAYOUT.sectionGap }}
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
          quotaUpdatedAt={quotaUpdatedAt()}
          onRefreshQuota={refreshQuota}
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

      <If when={currentDomain() === "appearance"}>
        <AppearanceSection
          client={props.client}
          autoCompact={autoCompact()}
          permissionMode={permissionMode()}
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

      <If when={currentDomain() === "about"}>
        <AboutSection
          client={props.client}
          connected={props.connectionState === "connected"}
          onFastBrainChange={props.onFastBrainChange}
        />
      </If>
      </View>
    </InsetScrollArea>
  );

  return (
    <View
      testID={props.testID ?? "screen-settings"}
      style={{ flex: 1, width: "100%", minWidth: 0, minHeight: 0, backgroundColor: palette().stageCard }}
    >
      {/* Wide: nav rail flush against the left edge + hairline + full-width content */}
      <If when={isWide()}>
        <View testID="settings-wide-layout" style={{ flex: 1, minHeight: 0, width: "100%", flexDirection: "row" }}>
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

      {/* Narrow: compact top switcher + search above the content */}
      <If when={!isWide()}>
        <View style={{ flex: 1, minHeight: 0, gap: 12, paddingTop: 12 }}>
          <View style={{ paddingHorizontal: padX() }}>
            <SettingsCompactNav
              items={navItems()}
              currentDomain={currentDomain()}
              searchQuery={searchQuery()}
              onSearchChange={(q) => searchQuery.set(q)}
              onSelectDomain={setDomain}
            />
          </View>
          {renderContent()}
        </View>
      </If>
    </View>
  );
}
