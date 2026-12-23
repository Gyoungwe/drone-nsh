import { signal, Storage, Text, View } from "nsh";
import type { AccountQuotaSnapshot, DroneClient, ModelInfo, ProviderAuthInfo } from "../../client";
import { canonicalProviderId, connectedModels, modelOptions, providerTitle } from "../../client/model-options";
import { EditorialModal, InlineBanner, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { language } from "../../i18n";
import { ModelDefaultsCard } from "./ModelDefaultsCard";
import { OAuthWaitingModal } from "./OAuthWaitingModal";
import { createProviderActions } from "./provider-actions";
import { HiddenProvidersDrawer } from "./ProviderCardParts";
import { orphanQuotaEntries, ProviderQuotaStrip, quotaEntries, quotaForProvider } from "./ProviderQuotaStrip";
import { ProviderSectionCard } from "./ProviderSectionCard";
import { SETTINGS_CARD, SettingsSectionCard, settingsInsetStyle } from "./SettingsSectionCard";
import { ShelfListHeader } from "./ShelfListHeader";
import { settingsT } from "./strings";
import { iaT } from "./strings-ia";

export interface ModelsProvidersSectionProps {
  readonly client: DroneClient;
  readonly quota: AccountQuotaSnapshot | null;
  /** When the quota snapshot was last read (ms epoch). */
  readonly quotaUpdatedAt?: number | null;
  /** Re-reads subscription quota from the host; rejects on failure. */
  readonly onRefreshQuota?: () => Promise<void>;
  readonly providers: readonly ProviderAuthInfo[];
  readonly models: readonly ModelInfo[];
  readonly defaultModel: string;
  readonly translationModel: string;
  readonly searchQuery: string;
  readonly onProvidersChange: (next: ProviderAuthInfo[]) => void;
  readonly onModelsChange: (next: ModelInfo[]) => void;
  readonly onDefaultModelChange: (ref: string) => void;
  readonly onTranslationModelChange: (ref: string) => void;
  readonly onAuthChanged?: (providers: ProviderAuthInfo[], action: "login" | "logout") => void;
}

const EXPANDED_PROVIDERS_KEY = "drone.settings.expandedProviders";
const HIDDEN_PROVIDERS_KEY = "drone.settings.hiddenProviders";

function parseStringSet(raw: string | null): ReadonlySet<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === "string" && item.length > 0));
  } catch {
    return new Set();
  }
}

/** 模型: default models card, then one single-layer card per provider with its own quota row. */
export function ModelsProvidersSection(props: ModelsProvidersSectionProps) {
  const expandedProviders = signal<ReadonlySet<string>>(new Set());
  const hiddenProviders = signal<ReadonlySet<string>>(new Set());
  const hiddenDrawerOpen = signal<boolean>(false);

  void Storage.getItem(EXPANDED_PROVIDERS_KEY)
    .then((raw) => {
      const next = parseStringSet(raw);
      if (next.size > 0) expandedProviders.set(next);
    })
    .catch(() => {});

  void Storage.getItem(HIDDEN_PROVIDERS_KEY)
    .then((raw) => {
      const next = parseStringSet(raw);
      if (next.size > 0) hiddenProviders.set(next);
    })
    .catch(() => {});

  const persistSet = (key: string, set: ReadonlySet<string>) => {
    void Storage.setItem(key, JSON.stringify([...set])).catch(() => {});
  };

  const expandProvider = (providerId: string) => {
    if (expandedProviders().has(providerId)) return;
    const next = new Set(expandedProviders());
    next.add(providerId);
    expandedProviders.set(next);
    persistSet(EXPANDED_PROVIDERS_KEY, next);
  };

  const toggleProviderCollapsed = (providerId: string) => {
    const next = new Set(expandedProviders());
    if (next.has(providerId)) next.delete(providerId);
    else next.add(providerId);
    expandedProviders.set(next);
    persistSet(EXPANDED_PROVIDERS_KEY, next);
  };

  const hideProvider = (providerId: string) => {
    const next = new Set(hiddenProviders());
    next.add(providerId);
    hiddenProviders.set(next);
    persistSet(HIDDEN_PROVIDERS_KEY, next);
  };

  const restoreProvider = (providerId: string) => {
    const next = new Set(hiddenProviders());
    next.delete(providerId);
    hiddenProviders.set(next);
    persistSet(HIDDEN_PROVIDERS_KEY, next);
    if (next.size === 0) hiddenDrawerOpen.set(false);
  };

  const restoreAllProviders = () => {
    const empty = new Set<string>();
    hiddenProviders.set(empty);
    hiddenDrawerOpen.set(false);
    persistSet(HIDDEN_PROVIDERS_KEY, empty);
  };

  const availableModels = () => connectedModels(props.models, props.providers);
  const enabledModelOpts = () => modelOptions(availableModels());
  const resolveEnabledModelValue = (...candidates: (string | undefined)[]) => {
    const opts = enabledModelOpts();
    for (const candidate of candidates) {
      if (candidate && opts.some((o) => o.value === candidate)) return candidate;
    }
    return opts[0]?.value ?? null;
  };

  const query = () => props.searchQuery.trim().toLowerCase();

  const matchesProviderQuery = (p: ProviderAuthInfo, q: string): boolean => {
    if (!q) return true;
    const title = providerTitle(p.provider, p.label).toLowerCase();
    if (title.includes(q) || p.provider.toLowerCase().includes(q) || (p.accountHint ?? "").toLowerCase().includes(q)) {
      return true;
    }
    const canonical = canonicalProviderId(p.provider);
    return props.models.some(
      (m) => canonicalProviderId(m.provider) === canonical && (m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q)),
    );
  };

  const filteredProviders = () => {
    const q = query();
    const hidden = hiddenProviders();
    return props.providers.filter((p) => !hidden.has(p.provider) && matchesProviderQuery(p, q));
  };

  const hiddenProvidersList = () => {
    const hidden = hiddenProviders();
    return props.providers.filter((p) => hidden.has(p.provider));
  };

  const matchingHiddenProviders = () => {
    const q = query();
    if (!q) return [];
    const hidden = hiddenProviders();
    return props.providers.filter((p) => hidden.has(p.provider) && matchesProviderQuery(p, q));
  };

  const allVisibleCollapsed = () => {
    const visible = filteredProviders();
    if (visible.length === 0) return true;
    const expanded = expandedProviders();
    return visible.every((p) => !expanded.has(p.provider));
  };

  const handleToggleAllCollapse = () => {
    const visible = filteredProviders();
    const next = new Set(expandedProviders());
    if (allVisibleCollapsed()) {
      for (const p of visible) next.add(p.provider);
    } else {
      for (const p of visible) next.delete(p.provider);
    }
    expandedProviders.set(next);
    persistSet(EXPANDED_PROVIDERS_KEY, next);
  };

  const allModelsForProvider = (providerId: string) => {
    const canonical = canonicalProviderId(providerId);
    return props.models.filter((m) => canonicalProviderId(m.provider) === canonical);
  };

  const modelsForProvider = (providerId: string) => {
    const q = query();
    const canonical = canonicalProviderId(providerId);
    const list = props.models.filter((m) => canonicalProviderId(m.provider) === canonical);
    if (!q) return list;
    const matched = list.filter(
      (m) => m.label.toLowerCase().includes(q) || m.id.toLowerCase().includes(q),
    );
    return matched.length > 0 ? matched : list;
  };

  const actions = createProviderActions({
    client: () => props.client,
    defaultModel: () => props.defaultModel,
    translationModel: () => props.translationModel,
    enabledModelRefs: () => enabledModelOpts().map((o) => o.value),
    onProvidersChange: (next) => props.onProvidersChange(next),
    onModelsChange: (next) => props.onModelsChange(next),
    onDefaultModelChange: (ref) => props.onDefaultModelChange(ref),
    onTranslationModelChange: (ref) => props.onTranslationModelChange(ref),
    expandProvider,
    onAuthChanged: props.onAuthChanged,
  });

  const quotas = () => quotaEntries(props.quota);
  const orphanQuotas = () => orphanQuotaEntries(quotas(), props.providers.map((p) => p.provider));

  return (
    <View testID="settings-tab-models" style={{ gap: SETTINGS_CARD.stackGap }}>
      <ShelfListHeader
        variant="page"
        testID="models-page-header"
        titleTestID="models-page-title"
        title={iaT("navModels")}
        subtitle={language() === "zh" ? "管理默认模型、供应商登录态与订阅额度。" : "Manage default models, provider sign-ins, and subscription quotas."}
      />
      <ModelDefaultsCard
        options={enabledModelOpts()}
        defaultValue={resolveEnabledModelValue(props.defaultModel)}
        translationValue={resolveEnabledModelValue(props.translationModel, props.defaultModel)}
        onDefaultChange={actions.handleDefaultModelChange}
        onTranslationChange={actions.handleTranslationModelChange}
      />

      <If when={actions.statusNotice() !== null}>
        <InlineBanner
          testID="settings-models-notice"
          tone={actions.statusNotice()!.tone}
          title={actions.statusNotice()!.text}
        />
      </If>

      <View testID="settings-tab-providers" style={{ gap: SETTINGS_CARD.stackGap }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 18, fontWeight: "600", color: palette().ink }}>{iaT("providersTitle")}</Text>
          <If when={filteredProviders().length > 0}>
            <V2Button testID="providers-toggle-all-collapse" variant="ghost" size="xs" onPress={handleToggleAllCollapse}>
              {allVisibleCollapsed() ? settingsT("providerExpandAll") : settingsT("providerCollapseAll")}
            </V2Button>
          </If>
        </View>

        <If when={matchingHiddenProviders().length > 0}>
          <View
            testID="providers-hidden-search-hint"
            style={settingsInsetStyle()}
          >
            <Each of={matchingHiddenProviders()} key={(p) => `hidden-match-${p.provider}`}>
              {(hp) => (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                    {settingsT("providerHiddenSearchHint", {
                      provider: providerTitle(hp().provider, hp().label),
                    })}
                  </Text>
                  <V2Button
                    testID={`provider-restore-search-${hp().provider}`}
                    variant="secondary"
                    size="xs"
                    onPress={() => restoreProvider(hp().provider)}
                  >
                    {settingsT("providerHiddenRestoreAction")}
                  </V2Button>
                </View>
              )}
            </Each>
          </View>
        </If>

        <Each of={filteredProviders()} key={(p) => p.provider}>
          {(prov, idx) => {
            const all = () => allModelsForProvider(prov().provider);
            return (
              <ProviderSectionCard
                provider={prov()}
                models={modelsForProvider(prov().provider)}
                totalModels={all().length}
                enabledModels={all().filter((m) => m.enabled === true).length}
                collapsed={query().length === 0 && !expandedProviders().has(prov().provider)}
                first={idx() === 0}
                actions={actions}
                quota={quotaForProvider(quotas(), prov().provider)}
                quotaUpdatedAt={props.quotaUpdatedAt ?? null}
                onRefreshQuota={props.onRefreshQuota}
                onToggleCollapsed={() => toggleProviderCollapsed(prov().provider)}
                onHide={() => hideProvider(prov().provider)}
              />
            );
          }}
        </Each>

        <If when={orphanQuotas().length > 0}>
          <SettingsSectionCard testID="settings-quota-other-card" title={iaT("quotaOtherTitle")}>
            <View style={{ gap: 10 }}>
              <Each of={orphanQuotas()} key={(q) => `${q.provider ?? ""}-${q.accountName}`}>
                {(q, i) => (
                  <ProviderQuotaStrip
                    id={q().provider ? canonicalProviderId(q().provider!) : `account-${i()}`}
                    entry={q()}
                    updatedAt={props.quotaUpdatedAt ?? null}
                    onRefresh={props.onRefreshQuota}
                  />
                )}
              </Each>
            </View>
          </SettingsSectionCard>
        </If>

        <If when={hiddenProvidersList().length > 0}>
          <HiddenProvidersDrawer
            providers={hiddenProvidersList()}
            open={hiddenDrawerOpen()}
            onToggle={(next) => hiddenDrawerOpen.set(next)}
            onRestore={restoreProvider}
            onRestoreAll={restoreAllProviders}
          />
        </If>
      </View>

      {/* OAuth Browser Loopback Waiting Modal (no paste input by default) */}
      <OAuthWaitingModal
        state={actions.authModal()}
        promptDraft={actions.promptDraft()}
        promptError={actions.promptError()}
        onPromptDraftChange={(v) => actions.promptDraft.set(v)}
        onSubmitPrompt={() => void actions.handleSubmitAuthPrompt()}
        onCancel={actions.handleCancelAuth}
      />

      {/* Logout Confirmation Modal */}
      <EditorialModal
        testID="settings-logout-modal"
        open={actions.logoutTarget() !== null}
        tone="danger"
        size="sm"
        title={
          actions.logoutTarget()
            ? settingsT("providerLogoutTitle", {
                provider: providerTitle(actions.logoutTarget()!.provider, actions.logoutTarget()!.label),
              })
            : ""
        }
        subtitle={settingsT("providerLogoutDesc")}
        onClose={() => actions.logoutTarget.set(null)}
        actions={[
          {
            id: "cancel",
            label: settingsT("providerLogoutCancel"),
            variant: "ghost",
            onPress: () => actions.logoutTarget.set(null),
          },
          {
            id: "confirm",
            label: settingsT("providerLogoutConfirm"),
            variant: "destructive",
            onPress: () => void actions.handleConfirmLogout(),
          },
        ]}
      />
    </View>
  );
}
