import { signal, Storage, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  AccountQuotaProviderItem,
  AccountQuotaSnapshot,
  DroneClient,
  ModelInfo,
  ProviderAuthInfo,
} from "../../client";
import { canonicalProviderId, connectedModels, modelOptions, modelRef, providerTitle } from "../../client/model-options";
import { language } from "../../i18n";
import {
  ActionChip,
  EditorialModal,
  InlineBanner,
  MetaTag,
  Select,
  StatusChip,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { clampPct, extractErrorMessage, formatContextWindow } from "./helpers";
import { settingsT } from "./strings";

export interface ModelsProvidersSectionProps {
  readonly client: DroneClient;
  readonly quota: AccountQuotaSnapshot | null;
  readonly providers: readonly ProviderAuthInfo[];
  readonly models: readonly ModelInfo[];
  readonly defaultModel: string;
  readonly translationModel: string;
  readonly searchQuery: string;
  readonly onProvidersChange: (next: ProviderAuthInfo[]) => void;
  readonly onModelsChange: (next: ModelInfo[]) => void;
  readonly onDefaultModelChange: (ref: string) => void;
  readonly onTranslationModelChange: (ref: string) => void;
}

interface ProviderTestResult {
  readonly provider: string;
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly message: string;
}

interface SyncNotice {
  readonly provider: string;
  readonly added: number;
  readonly total: number;
}

const CONTEXT_PRESETS = [
  { id: "128k", label: "128K", tokens: 128_000 },
  { id: "200k", label: "200K", tokens: 200_000 },
  { id: "1m", label: "1M", tokens: 1_000_000 },
] as const;

const COLLAPSED_PROVIDERS_KEY = "drone.settings.collapsedProviders";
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

export function ModelsProvidersSection(props: ModelsProvidersSectionProps) {
  const isZh = () => language() === "zh";
  const selectedQuotaIdx = signal(0);
  const busyProvider = signal<string | null>(null);
  const busyAction = signal<"authorize" | "logout" | null>(null);
  const testingProvider = signal<string | null>(null);
  const testResult = signal<ProviderTestResult | null>(null);
  const syncingProvider = signal<string | null>(null);
  const syncNotice = signal<SyncNotice | null>(null);
  const logoutTarget = signal<ProviderAuthInfo | null>(null);
  const statusNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const editingModelRef = signal<string | null>(null);
  const ctxDraft = signal<string>("");
  const visionDraft = signal<boolean>(false);
  const savingModel = signal(false);
  const collapsedProviders = signal<ReadonlySet<string>>(new Set());
  const hiddenProviders = signal<ReadonlySet<string>>(new Set());
  const hiddenDrawerOpen = signal<boolean>(false);

  void Storage.getItem(COLLAPSED_PROVIDERS_KEY)
    .then((raw) => {
      const next = parseStringSet(raw);
      if (next.size > 0) collapsedProviders.set(next);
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

  const toggleProviderCollapsed = (providerId: string) => {
    const next = new Set(collapsedProviders());
    if (next.has(providerId)) next.delete(providerId);
    else next.add(providerId);
    collapsedProviders.set(next);
    persistSet(COLLAPSED_PROVIDERS_KEY, next);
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

  const quotaEntries = (): AccountQuotaProviderItem[] => {
    const q = props.quota;
    if (!q || !q.accountName) return [];
    if (q.providers && q.providers.length > 0) return [...q.providers];
    return [
      {
        provider: q.provider,
        accountName: q.accountName,
        tier: q.tier ?? "Pro",
        fiveHourRemainingPct: q.fiveHourRemainingPct,
        sevenDayRemainingPct: q.sevenDayRemainingPct,
      },
    ];
  };

  const activeQuota = (): AccountQuotaProviderItem | null => {
    const entries = quotaEntries();
    if (entries.length === 0) return null;
    const idx = Math.min(selectedQuotaIdx(), entries.length - 1);
    return entries[idx] ?? entries[0] ?? null;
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
  let defaultModelSeq = 0;
  let translationModelSeq = 0;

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
    if (visible.length === 0) return false;
    const collapsed = collapsedProviders();
    return visible.every((p) => collapsed.has(p.provider));
  };

  const handleToggleAllCollapse = () => {
    const visible = filteredProviders();
    const next = new Set(collapsedProviders());
    if (allVisibleCollapsed()) {
      for (const p of visible) next.delete(p.provider);
    } else {
      for (const p of visible) next.add(p.provider);
    }
    collapsedProviders.set(next);
    persistSet(COLLAPSED_PROVIDERS_KEY, next);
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

  const handleDefaultModelChange = (ref: string) => {
    if (!enabledModelOpts().some((o) => o.value === ref)) return;
    const prev = props.defaultModel;
    const seq = ++defaultModelSeq;
    statusNotice.set(null);
    props.onDefaultModelChange(ref);
    void props.client.settings.patch({ defaultModel: ref }).catch((err) => {
      if (seq !== defaultModelSeq) return;
      props.onDefaultModelChange(prev);
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "保存默认模型失败", "Failed to save default model"),
      });
    });
  };

  const handleTranslationModelChange = (ref: string) => {
    if (!enabledModelOpts().some((o) => o.value === ref)) return;
    const prev = props.translationModel;
    const seq = ++translationModelSeq;
    statusNotice.set(null);
    props.onTranslationModelChange(ref);
    void props.client.settings.patch({ translationModel: ref }).catch((err) => {
      if (seq !== translationModelSeq) return;
      props.onTranslationModelChange(prev);
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "保存文献翻译模型失败", "Failed to save translation model"),
      });
    });
  };

  const handleAuthorize = async (provider: ProviderAuthInfo) => {
    if (!props.client.settings.authorizeProvider) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持直接授权该供应商。" : "Provider authorization is unavailable in this host.",
      });
      return;
    }
    busyProvider.set(provider.provider);
    busyAction.set("authorize");
    statusNotice.set(null);
    try {
      const result = await props.client.settings.authorizeProvider(provider.provider, provider.authKind);
      if (result && "ok" in result && result.ok === false) {
        statusNotice.set({
          tone: "err",
          text: result.message?.trim() || (isZh() ? "供应商授权未完成" : "Provider authorization failed"),
        });
        return;
      }
      const [refreshedProviders, refreshedModels] = await Promise.all([
        props.client.settings.listProviders(),
        props.client.settings.listModels(),
      ]);
      props.onProvidersChange(refreshedProviders);
      props.onModelsChange(refreshedModels);
      statusNotice.set({
        tone: "ok",
        text: settingsT("providerLoggedIn", { provider: providerTitle(provider.provider, provider.label) }),
      });
    } catch (err) {
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "供应商授权未完成", "Provider authorization failed"),
      });
    } finally {
      busyProvider.set(null);
      busyAction.set(null);
    }
  };

  const handleConfirmLogout = async () => {
    const target = logoutTarget();
    if (!target) return;
    logoutTarget.set(null);
    if (!props.client.settings.logoutProvider) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持登出操作。" : "Provider sign-out is unavailable in this host.",
      });
      return;
    }
    busyProvider.set(target.provider);
    busyAction.set("logout");
    statusNotice.set(null);
    try {
      const result = await props.client.settings.logoutProvider(target.provider);
      if (result && typeof result === "object" && !Array.isArray(result) && "ok" in result && result.ok === false) {
        statusNotice.set({
          tone: "err",
          text: isZh() ? "登出供应商失败" : "Failed to sign out provider",
        });
        return;
      }
      const [refreshedProviders, refreshedModels] = await Promise.all([
        props.client.settings.listProviders(),
        props.client.settings.listModels(),
      ]);
      props.onProvidersChange(refreshedProviders);
      props.onModelsChange(refreshedModels);
      statusNotice.set({
        tone: "ok",
        text: settingsT("providerLoggedOut", { provider: providerTitle(target.provider, target.label) }),
      });
    } catch (err) {
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "登出供应商失败", "Failed to sign out provider"),
      });
    } finally {
      busyProvider.set(null);
      busyAction.set(null);
    }
  };

  const handleTestProvider = async (providerId: string) => {
    testingProvider.set(providerId);
    testResult.set(null);
    statusNotice.set(null);
    try {
      const res = await props.client.settings.testProvider(providerId);
      testResult.set({
        provider: providerId,
        ok: res.ok,
        latencyMs: res.latencyMs,
        message: res.message,
      });
    } catch (err) {
      testResult.set({
        provider: providerId,
        ok: false,
        latencyMs: 0,
        message: extractErrorMessage(err, "连通测试失败", "Connectivity probe failed"),
      });
    } finally {
      testingProvider.set(null);
    }
  };

  const handleSyncUpstream = async (providerId: string) => {
    syncingProvider.set(providerId);
    syncNotice.set(null);
    statusNotice.set(null);
    try {
      const res = await props.client.settings.syncUpstreamModels(providerId);
      props.onModelsChange(res.models);
      syncNotice.set({ provider: providerId, added: res.added, total: res.total });
    } catch (err) {
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "同步上游模型列表失败", "Failed to sync upstream models"),
      });
    } finally {
      syncingProvider.set(null);
    }
  };

  const handleToggleModel = async (m: ModelInfo) => {
    statusNotice.set(null);
    try {
      const next = await props.client.settings.toggleModelEnabled(modelRef(m), !(m.enabled === true));
      props.onModelsChange(next);
    } catch (err) {
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "切换模型状态失败", "Failed to toggle model"),
      });
    }
  };

  const openModelEditor = (m: ModelInfo) => {
    const ref = modelRef(m);
    if (editingModelRef() === ref) {
      editingModelRef.set(null);
      return;
    }
    editingModelRef.set(ref);
    ctxDraft.set(String(m.contextWindow || ""));
    visionDraft.set(Boolean(m.supportsVision));
  };

  const saveModelConfig = async (m: ModelInfo) => {
    if (!props.client.settings.configureModel) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持自定义模型参数。" : "Model configuration is unavailable in this host.",
      });
      return;
    }
    const parsed = Number(ctxDraft().replace(/[_\s,]/g, ""));
    if (!Number.isFinite(parsed) || parsed <= 0) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "请输入大于 0 的上下文窗口 Token 数。" : "Enter a positive context window token count.",
      });
      return;
    }
    savingModel.set(true);
    statusNotice.set(null);
    try {
      const next = await props.client.settings.configureModel(modelRef(m), {
        contextWindow: Math.round(parsed),
        supportsVision: visionDraft(),
      });
      props.onModelsChange(next);
      editingModelRef.set(null);
    } catch (err) {
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "保存模型参数失败", "Failed to update model configuration"),
      });
    } finally {
      savingModel.set(false);
    }
  };

  return (
    <View testID="settings-tab-models" style={{ gap: 20 }}>
      {/* 1. Subscription Quota Strip (supports multi-subscription switching) */}
      <If when={activeQuota() !== null}>
        <View
          testID="settings-quota-strip"
          style={{
            backgroundColor: palette().surface,
            borderRadius: RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            padding: 14,
            gap: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                {settingsT("sectionAccountQuota")}
              </Text>
              <MetaTag>{activeQuota()!.accountName}</MetaTag>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                {settingsT("subscriptionTier", { tier: activeQuota()!.tier ?? "Pro" })}
              </Text>
            </View>
            <If when={quotaEntries().length > 1}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Each of={quotaEntries()} key={(item) => `${item.provider ?? ""}-${item.accountName}`}>
                  {(item, idx) => (
                    <ActionChip
                      testID={`settings-quota-switch-${idx()}`}
                      label={item().provider ? providerTitle(item().provider!) : item().accountName}
                      active={selectedQuotaIdx() === idx()}
                      onPress={() => selectedQuotaIdx.set(idx())}
                    />
                  )}
                </Each>
              </View>
            </If>
          </View>

          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{settingsT("quota5h")}</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${clampPct(activeQuota()!.fiveHourRemainingPct)}%`}
                </Text>
              </View>
              <View style={{ height: 5, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
                <View
                  style={{
                    height: 5,
                    width: `${clampPct(activeQuota()!.fiveHourRemainingPct)}%`,
                    backgroundColor: palette().ink,
                    borderRadius: RADIUS.pill,
                  }}
                />
              </View>
            </View>

            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{settingsT("quota7d")}</Text>
                <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${clampPct(activeQuota()!.sevenDayRemainingPct)}%`}
                </Text>
              </View>
              <View style={{ height: 5, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
                <View
                  style={{
                    height: 5,
                    width: `${clampPct(activeQuota()!.sevenDayRemainingPct)}%`,
                    backgroundColor: palette().ok,
                    borderRadius: RADIUS.pill,
                  }}
                />
              </View>
            </View>
          </View>
        </View>
      </If>

      {/* 2. Default Chat Model & Literature Translation Model */}
      <View
        style={{
          borderTopWidth: activeQuota() ? 1 : 0,
          borderTopColor: palette().border,
          paddingTop: activeQuota() ? 16 : 0,
          gap: 12,
        }}
      >
        <View style={{ gap: 2 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            {settingsT("sectionModel")}
          </Text>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {settingsT("modelSelectionHint")}
          </Text>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
          <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("modelLabel")}
            </Text>
            <If when={enabledModelOpts().length > 0}>
              <Select
                testID="settings-default-model-select"
                label={settingsT("modelLabel")}
                placeholder={settingsT("modelPlaceholder")}
                size="sm"
                triggerWidth={240}
                value={resolveEnabledModelValue(props.defaultModel)}
                options={enabledModelOpts()}
                onChange={handleDefaultModelChange}
              />
            </If>
            <If when={enabledModelOpts().length === 0}>
              <Text testID="settings-default-model-empty" style={{ fontSize: 11, color: palette().inkSubtle }}>
                {settingsT("modelEmptyHint")}
              </Text>
            </If>
          </View>

          <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
              {settingsT("translationModelLabel")}
            </Text>
            <If when={enabledModelOpts().length > 0}>
              <Select
                testID="settings-translation-model-select"
                label={settingsT("translationModelLabel")}
                placeholder={settingsT("modelPlaceholder")}
                size="sm"
                triggerWidth={240}
                value={resolveEnabledModelValue(props.translationModel, props.defaultModel)}
                options={enabledModelOpts()}
                onChange={handleTranslationModelChange}
              />
            </If>
            <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
              {settingsT("translationModelDesc")}
            </Text>
          </View>
        </View>
      </View>

      <If when={statusNotice() !== null}>
        <InlineBanner
          testID="settings-models-notice"
          tone={statusNotice()!.tone}
          title={statusNotice()!.text}
        />
      </If>

      {/* 3. Providers & Inline Model Capsules */}
      <View
        testID="settings-tab-providers"
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 16,
          gap: 12,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
            {settingsT("providerAuthTitle")}
          </Text>
          <If when={filteredProviders().length > 0}>
            <V2Button
              testID="providers-toggle-all-collapse"
              variant="ghost"
              size="xs"
              onPress={handleToggleAllCollapse}
            >
              {allVisibleCollapsed() ? settingsT("providerExpandAll") : settingsT("providerCollapseAll")}
            </V2Button>
          </If>
        </View>

        <If when={matchingHiddenProviders().length > 0}>
          <View
            testID="providers-hidden-search-hint"
            style={{
              gap: 6,
              padding: 10,
              borderRadius: RADIUS.control,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
            }}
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
            const provModels = () => modelsForProvider(prov().provider);
            const allProvModels = () => allModelsForProvider(prov().provider);
            const enabledCount = () => allProvModels().filter((m) => m.enabled === true).length;
            const isCollapsed = () => collapsedProviders().has(prov().provider);
            const isBusy = () => busyProvider() === prov().provider;
            const isTesting = () => testingProvider() === prov().provider;
            const isSyncing = () => syncingProvider() === prov().provider;
            const provTest = () =>
              testResult()?.provider === prov().provider ? testResult() : null;
            const provSync = () =>
              syncNotice()?.provider === prov().provider ? syncNotice() : null;

            return (
              <View
                testID={`settings-provider-group-${prov().provider}`}
                style={{
                  borderTopWidth: idx() === 0 ? 0 : 1,
                  borderTopColor: palette().border,
                  paddingTop: idx() === 0 ? 0 : 14,
                  gap: 10,
                }}
              >
                {/* Provider header row */}
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                    <Button
                      testID={`provider-collapse-${prov().provider}`}
                      accessibilityLabel={
                        isCollapsed() ? settingsT("providerExpandAll") : settingsT("providerCollapseAll")
                      }
                      onPress={() => toggleProviderCollapsed(prov().provider)}
                      style={{
                        width: 24,
                        height: 24,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().surfaceSubtle,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                        {isCollapsed() ? "▸" : "▾"}
                      </Text>
                    </Button>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>
                      {providerTitle(prov().provider, prov().label)}
                    </Text>
                    <MetaTag>
                      {prov().authKind === "oauth" ? settingsT("authOauth") : settingsT("authApiKey")}
                    </MetaTag>
                    <StatusChip tone={prov().connected ? "ok" : "idle"}>
                      {prov().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                    </StatusChip>
                    <If when={allProvModels().length > 0}>
                      <MetaTag testID={`provider-summary-${prov().provider}`}>
                        {settingsT("providerEnabledSummary", {
                          enabled: enabledCount(),
                          total: allProvModels().length,
                        })}
                      </MetaTag>
                    </If>
                    <If when={Boolean(prov().accountHint)}>
                      <Text
                        testID={`settings-provider-hint-${prov().provider}`}
                        style={{ fontSize: 11, color: palette().inkSubtle }}
                      >
                        {prov().accountHint!}
                      </Text>
                    </If>
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    <If when={prov().connected}>
                      <V2Button
                        testID={idx() === 0 ? "settings-test-provider-btn" : `settings-test-provider-${prov().provider}`}
                        variant="secondary"
                        size="xs"
                        disabled={isTesting() || isBusy()}
                        onPress={() => void handleTestProvider(prov().provider)}
                      >
                        {isTesting() ? settingsT("testingButton") : settingsT("testButton")}
                      </V2Button>
                      <V2Button
                        testID={`settings-sync-models-${prov().provider}`}
                        variant="secondary"
                        size="xs"
                        disabled={isSyncing() || isBusy()}
                        onPress={() => void handleSyncUpstream(prov().provider)}
                      >
                        {isSyncing() ? settingsT("syncingUpstreamButton") : settingsT("syncUpstreamButton")}
                      </V2Button>
                      <V2Button
                        testID={`settings-reauth-${prov().provider}`}
                        variant="ghost"
                        size="xs"
                        disabled={isBusy()}
                        onPress={() => void handleAuthorize(prov())}
                      >
                        {isBusy() && busyAction() === "authorize"
                          ? settingsT("providerLoggingIn")
                          : settingsT("providerRelogin")}
                      </V2Button>
                      <V2Button
                        testID={`settings-logout-${prov().provider}`}
                        variant="ghost"
                        size="xs"
                        disabled={isBusy()}
                        onPress={() => logoutTarget.set(prov())}
                      >
                        {isBusy() && busyAction() === "logout"
                          ? settingsT("providerLoggingOut")
                          : settingsT("providerLogout")}
                      </V2Button>
                    </If>
                    <If when={!prov().connected}>
                      <V2Button
                        testID={`settings-auth-${prov().provider}`}
                        variant="primary"
                        size="xs"
                        disabled={isBusy()}
                        onPress={() => void handleAuthorize(prov())}
                      >
                        {isBusy() && busyAction() === "authorize"
                          ? settingsT("providerLoggingIn")
                          : prov().authKind === "oauth"
                            ? settingsT("providerLogin")
                            : settingsT("providerApiKey")}
                      </V2Button>
                    </If>
                    <V2Button
                      testID={`provider-hide-${prov().provider}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => hideProvider(prov().provider)}
                    >
                      {settingsT("providerHideButton")}
                    </V2Button>
                  </View>
                </View>

                {/* Collapsible Body: Test/Sync feedback + Inline Model Capsules */}
                <If when={!isCollapsed()}>
                  {/* Inline Test / Sync feedback banners */}
                  <If when={provTest() !== null}>
                    <InlineBanner
                      testID="settings-test-result-banner"
                      tone={provTest()!.ok ? "ok" : "err"}
                      title={
                        provTest()!.ok
                          ? settingsT("testOkTitle", { ms: provTest()!.latencyMs })
                          : settingsT("testErrTitle", { ms: provTest()!.latencyMs })
                      }
                    >
                      {provTest()!.message}
                    </InlineBanner>
                  </If>
                  <If when={provSync() !== null}>
                    <InlineBanner
                      testID={`settings-sync-banner-${prov().provider}`}
                      tone="ok"
                      title={settingsT("syncResultText", {
                        provider: providerTitle(prov().provider, prov().label),
                        added: provSync()!.added,
                        total: provSync()!.total,
                      })}
                    />
                  </If>

                  {/* Inline Model Capsules underneath connected provider */}
                  <If when={prov().connected && provModels().length > 0}>
                    <View testID={`provider-models-list-${prov().provider}`} style={{ gap: 6, paddingLeft: 2 }}>
                    <Each of={provModels()} key={(m) => modelRef(m)}>
                      {(m) => {
                        const ref = () => modelRef(m());
                        const isEnabled = () => m().enabled === true;
                        const isEditing = () => editingModelRef() === ref();

                        return (
                          <View style={{ gap: 6 }}>
                            <View
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                flexWrap: "wrap",
                                gap: 8,
                                paddingVertical: 6,
                                paddingHorizontal: 10,
                                borderRadius: RADIUS.control,
                                backgroundColor: isEnabled() ? palette().surface : palette().surfaceSubtle,
                                borderWidth: 1,
                                borderColor: isEnabled() ? palette().borderStrong : palette().border,
                              }}
                            >
                              <Button
                                testID={`settings-model-toggle-${m().id}`}
                                onPress={() => void handleToggleModel(m())}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 8,
                                  flexShrink: 1,
                                }}
                              >
                                <View
                                  style={{
                                    width: 15,
                                    height: 15,
                                    borderRadius: RADIUS.tag,
                                    borderWidth: 1,
                                    borderColor: isEnabled() ? palette().primary : palette().borderStrong,
                                    backgroundColor: isEnabled() ? palette().primary : palette().surface,
                                    alignItems: "center",
                                    justifyContent: "center",
                                  }}
                                >
                                  <If when={isEnabled()}>
                                    <Text style={{ fontSize: 10, fontWeight: "700", color: palette().primaryForeground }}>✓</Text>
                                  </If>
                                </View>
                                <Text
                                  style={{
                                    fontSize: 12,
                                    fontWeight: isEnabled() ? "600" : "400",
                                    color: isEnabled() ? palette().ink : palette().inkMuted,
                                  }}
                                >
                                  {m().label}
                                </Text>
                              </Button>

                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <If when={Boolean(m().supportsVision)}>
                                  <MetaTag tone="accent">{settingsT("visionBadge")}</MetaTag>
                                </If>
                                <MetaTag
                                  testID={`settings-model-ctx-${m().id}`}
                                  onPress={() => openModelEditor(m())}
                                >
                                  {settingsT("contextWindow", { window: formatContextWindow(m().contextWindow) })}
                                </MetaTag>
                              </View>
                            </View>

                            {/* Inline Context Window + Vision Editor */}
                            <If when={isEditing()}>
                              <View
                                testID={`settings-model-editor-${m().id}`}
                                style={{
                                  padding: 10,
                                  borderRadius: RADIUS.control,
                                  backgroundColor: palette().surfaceSubtle,
                                  borderWidth: 1,
                                  borderColor: palette().border,
                                  gap: 8,
                                }}
                              >
                                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                                  <Each of={CONTEXT_PRESETS} key={(p) => p.id}>
                                    {(preset) => (
                                      <ActionChip
                                        testID={`settings-ctx-preset-${preset().id}`}
                                        label={preset().label}
                                        active={ctxDraft().trim() === String(preset().tokens)}
                                        onPress={() => ctxDraft.set(String(preset().tokens))}
                                      />
                                    )}
                                  </Each>
                                  <Input
                                    testID={`settings-ctx-input-${m().id}`}
                                    accessibilityLabel={settingsT("contextWindowLabel")}
                                    value={ctxDraft()}
                                    onChange={(e) => ctxDraft.set(e.value)}
                                    style={{ ...fieldStyle({ density: "compact", tone: "surface" }), width: 120 }}
                                  />
                                </View>
                                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                                  <Switch
                                    testID={`settings-vision-switch-${m().id}`}
                                    checked={visionDraft()}
                                    onCheckedChange={(v) => visionDraft.set(v)}
                                    label={settingsT("visionToggleLabel")}
                                  />
                                  <View style={{ flexDirection: "row", gap: 6 }}>
                                    <V2Button
                                      variant="ghost"
                                      size="xs"
                                      onPress={() => editingModelRef.set(null)}
                                    >
                                      {settingsT("cancelButton")}
                                    </V2Button>
                                    <V2Button
                                      testID={`settings-model-save-${m().id}`}
                                      variant="primary"
                                      size="xs"
                                      disabled={savingModel()}
                                      onPress={() => void saveModelConfig(m())}
                                    >
                                      {settingsT("saveButton")}
                                    </V2Button>
                                  </View>
                                </View>
                              </View>
                            </If>
                          </View>
                        );
                      }}
                    </Each>
                  </View>
                  </If>
                </If>
              </View>
            );
          }}
        </Each>

        {/* Collapsible Hidden Providers Restore Drawer */}
        <If when={hiddenProvidersList().length > 0}>
          <View
            style={{
              borderTopWidth: 1,
              borderTopColor: palette().border,
              paddingTop: 12,
              gap: 8,
            }}
          >
            <Button
              testID="providers-hidden-drawer"
              onPress={() => hiddenDrawerOpen.set(!hiddenDrawerOpen())}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 10,
                paddingVertical: 8,
                borderRadius: RADIUS.control,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surfaceSubtle,
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                {settingsT("providerHiddenDrawer", { count: hiddenProvidersList().length })}
              </Text>
              <Text style={{ fontSize: 12, color: palette().inkSubtle }}>
                {hiddenDrawerOpen() ? "▾" : "▸"}
              </Text>
            </Button>

            <If when={hiddenDrawerOpen()}>
              <View
                testID="providers-hidden-drawer-body"
                style={{
                  gap: 6,
                  padding: 10,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surface,
                }}
              >
                <Each of={hiddenProvidersList()} key={(hp) => `hidden-row-${hp.provider}`}>
                  {(hp) => (
                    <View
                      testID={`provider-hidden-row-${hp().provider}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingVertical: 4,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                          {providerTitle(hp().provider, hp().label)}
                        </Text>
                        <StatusChip tone={hp().connected ? "ok" : "idle"}>
                          {hp().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                        </StatusChip>
                      </View>
                      <V2Button
                        testID={`provider-restore-${hp().provider}`}
                        variant="secondary"
                        size="xs"
                        onPress={() => restoreProvider(hp().provider)}
                      >
                        {settingsT("providerShowButton")}
                      </V2Button>
                    </View>
                  )}
                </Each>

                <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 4 }}>
                  <V2Button
                    testID="providers-restore-all"
                    variant="ghost"
                    size="xs"
                    onPress={restoreAllProviders}
                  >
                    {settingsT("providerRestoreAll")}
                  </V2Button>
                </View>
              </View>
            </If>
          </View>
        </If>
      </View>

      {/* Logout Confirmation Modal */}
      <EditorialModal
        testID="settings-logout-modal"
        open={logoutTarget() !== null}
        tone="danger"
        size="sm"
        title={
          logoutTarget()
            ? settingsT("providerLogoutTitle", {
                provider: providerTitle(logoutTarget()!.provider, logoutTarget()!.label),
              })
            : ""
        }
        subtitle={settingsT("providerLogoutDesc")}
        onClose={() => logoutTarget.set(null)}
        actions={[
          {
            id: "cancel",
            label: settingsT("providerLogoutCancel"),
            variant: "ghost",
            onPress: () => logoutTarget.set(null),
          },
          {
            id: "confirm",
            label: settingsT("providerLogoutConfirm"),
            variant: "destructive",
            onPress: () => void handleConfirmLogout(),
          },
        ]}
      />
    </View>
  );
}
