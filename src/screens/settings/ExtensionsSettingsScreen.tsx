import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type {
  AccountQuotaSnapshot,
  BuiltinExtensionInfo,
  ConnectionState,
  DroneClient,
  DroneSettingsSnapshot,
  IntegrationToggleEntry,
  LocalExtensionEntry,
  ModelInfo,
  ProviderAuthInfo,
  SkillCatalogEntry,
} from "../../client";
import { language, setLanguage, type Language } from "../../i18n";
import {
  CountBadge,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  StatusChip,
  Switch,
  UnderlineTabs,
  V2Button,
  type SelectOption,
  type UnderlineTabItem,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

/**
 * Validates the Knowledge Base WebDAV endpoint. Returns `null` when valid, else an error key:
 * - `required`: sync is enabled but the URL is empty;
 * - `invalid`: not an absolute `http(s)://host[...]` URL, or it embeds credentials / whitespace.
 * An empty URL is accepted while sync is disabled (clears the endpoint).
 */
export function validateWebdavUrl(raw: string, enabled: boolean): "required" | "invalid" | null {
  const url = raw.trim();
  if (!url) return enabled ? "required" : null;
  const m = /^(https?):\/\/([^/?#\s]+)([/?#][^\s]*)?$/i.exec(url);
  if (!m) return "invalid";
  const authority = m[2]!;
  if (authority.includes("@")) return "invalid";
  const host = authority.replace(/:(\d{1,5})$/, "");
  if (!host || host.includes(":") && !/^\[[0-9a-f:.]+\]$/i.test(host)) return "invalid";
  return null;
}
import { settingsT } from "./strings";

export type SettingsTabId = "models" | "extensions" | "fastbrain" | "sync";

export interface ExtensionsSettingsScreenProps {
  client: DroneClient;
  connectionState: ConnectionState;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  fastBrainEnabled?: boolean;
  onFastBrainChange?: (enabled: boolean) => void;
  onModelsChanged?: (models: ModelInfo[]) => void;
  onPreviewSkill?: (skill: SkillCatalogEntry) => void;
  testID?: string;
}

interface ProviderTestResult {
  provider: string;
  ok: boolean;
  latencyMs: number;
  message: string;
}

interface SyncNotice {
  provider: string;
  added: number;
  total: number;
}

function formatContextWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`;
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}K`;
  return String(tokens);
}

const extensionNames = new Map<string, [string, string]>([
  ["bots", ["助手编队", "Assistant team"]],
  ["core", ["工作台基础功能", "Workspace essentials"]],
  ["lab-tools", ["实验工具", "Lab tools"]],
  ["studio", ["研究工作室", "Research studio"]],
  ["knowledge", ["知识管理", "Knowledge management"]],
  ["research", ["研究工具", "Research tools"]],
  ["inquiry", ["研究提问", "Research questions"]],
  ["discovery", ["研究发现", "Discovery"]],
  ["analysis", ["数据分析", "Data analysis"]],
  ["evidence", ["证据整理", "Evidence review"]],
]);

function extensionName(name: string): string {
  const key = /^(?:@gyoungwe\/)?pi-(.+)$/i.exec(name)?.[1];
  const label = key && extensionNames.get(key);
  return label ? label[language() === "zh" ? 0 : 1] : name;
}

function clampPct(pct: number): number {
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/**
 * First-class 4-tab Paper & Ink "Extensions & Settings" Configuration Center:
 * 1. `models`     — Account & 5h/7d quota, OAuth/Key providers, model capsules + inline test/sync, translation model
 * 2. `extensions` — Built-in research tools (+update), local hot-load paths, repo-grouped skills (+preview/update), MCP/ACP toggles
 * 3. `fastbrain`  — local task assistance + session auto-compact, language, permission tier
 * 4. `sync`       — Knowledge Base WebDAV sync
 */
export function ExtensionsSettingsScreen(props: ExtensionsSettingsScreenProps) {
  const internalTab = signal<SettingsTabId>(props.activeTab ?? "models");
  const currentTab = () => props.activeTab ?? internalTab();
  const setTab = (next: SettingsTabId) => {
    if (props.activeTab === undefined) internalTab.set(next);
    props.onTabChange?.(next);
  };

  // Models & Account state
  const quota = signal<AccountQuotaSnapshot | null>(null);
  const providers = signal<ProviderAuthInfo[]>([]);
  const models = signal<ModelInfo[]>([]);
  const defaultModel = signal<string>("");
  const translationModel = signal<string>("");
  const testingProvider = signal<string | null>(null);
  const testResult = signal<ProviderTestResult | null>(null);
  const syncingProvider = signal<string | null>(null);
  const syncNotice = signal<SyncNotice | null>(null);

  // Extensions & Skills state
  const builtinExtensions = signal<BuiltinExtensionInfo[]>([]);
  const updatingExtId = signal<string | null>(null);
  const localExtensions = signal<LocalExtensionEntry[]>([]);
  const localExtPathDraft = signal<string>("");
  const localExtError = signal<string | null>(null);
  const skills = signal<SkillCatalogEntry[]>([]);
  const updatingSkillId = signal<string | null>(null);
  const previewSkill = signal<SkillCatalogEntry | null>(null);
  const integrations = signal<IntegrationToggleEntry[]>([]);

  // Task Assistance & Sessions state
  const autoCompact = signal<boolean>(true);
  const permissionMode = signal<DroneSettingsSnapshot["permissionMode"]>("default");
  const internalFastBrain = signal<boolean>(true);
  const fastBrainLatencyMs = signal<number>(0);

  // Link & Sync state
  const webdavUrl = signal<string>("");
  const webdavEnabled = signal<boolean>(false);
  const webdavSaved = signal<boolean>(false);
  const webdavError = signal<string | null>(null);

  const isFastBrainEnabled = () =>
    props.fastBrainEnabled !== undefined ? props.fastBrainEnabled : internalFastBrain();

  effect(() => {
    const client = props.client;
    if (props.connectionState !== "connected") return;
    let cancelled = false;
    testResult.set(null);
    testingProvider.set(null);
    syncNotice.set(null);
    syncingProvider.set(null);
    localExtError.set(null);
    webdavSaved.set(false);
    webdavError.set(null);

    void Promise.all([
      client.settings.get(),
      client.settings.listModels(),
      client.settings.listProviders(),
      client.settings.listSkills(),
      client.settings.listIntegrations(),
      client.extensions?.listBuiltin() ?? Promise.resolve([]),
      client.extensions?.listLocal() ?? Promise.resolve([]),
      client.statusBar?.quota().catch(() => null) ?? null,
    ])
      .then(
        ([
          snapshot,
          modelList,
          providerList,
          skillList,
          integrationList,
          builtin,
          local,
          quotaSnap,
        ]) => {
          if (cancelled) return;
          models.set(modelList);
          providers.set(providerList);
          skills.set(skillList);
          integrations.set(integrationList);
          defaultModel.set(snapshot.defaultModel);
          translationModel.set(snapshot.translationModel ?? snapshot.defaultModel);
          autoCompact.set(snapshot.autoCompact);
          permissionMode.set(snapshot.permissionMode);
          if (snapshot.fastBrainEnabled !== undefined) {
            internalFastBrain.set(snapshot.fastBrainEnabled);
          }
          if (snapshot.fastBrainLatencyMs !== undefined) {
            fastBrainLatencyMs.set(snapshot.fastBrainLatencyMs);
          }
          webdavUrl.set(snapshot.webdavUrl ?? "");
          webdavEnabled.set(Boolean(snapshot.webdavEnabled));
          builtinExtensions.set(builtin.filter(ext => !/harness/i.test(ext.name)));
          localExtensions.set(local.filter(ext => !/harness/i.test(ext.label ?? "")));
          quota.set(quotaSnap);
        },
      )
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  });

  const tabs = (): UnderlineTabItem<SettingsTabId>[] => [
    { id: "models", label: settingsT("tabModels"), count: models().filter((m) => m.enabled !== false).length },
    { id: "extensions", label: settingsT("tabExtensions"), count: builtinExtensions().length + skills().length },
    { id: "fastbrain", label: settingsT("tabFastBrain") },
    { id: "sync", label: settingsT("tabSync") },
  ];

  const providerKeys = (): string[] => {
    const keys: string[] = [];
    for (const p of providers()) {
      if (!keys.includes(p.provider)) keys.push(p.provider);
    }
    for (const m of models()) {
      if (!keys.includes(m.provider)) keys.push(m.provider);
    }
    return keys;
  };

  const primaryProviderKey = (): string =>
    defaultModel().split("/")[0] || providerKeys()[0] || "anthropic";

  const modelsForProvider = (provider: string): ModelInfo[] =>
    models().filter((m) => m.provider === provider);

  const enabledModelOptions = (): SelectOption[] =>
    models()
      .filter((m) => m.enabled !== false)
      .map((m) => ({
        value: `${m.provider}/${m.id}`,
        label: `${m.label} (${formatContextWindow(m.contextWindow)})`,
        group: m.provider,
      }));

  const allModelOptions = (): SelectOption[] =>
    models().map((m) => ({
      value: `${m.provider}/${m.id}`,
      label: `${m.label} (${formatContextWindow(m.contextWindow)})`,
      group: m.provider,
    }));

  const skillRepos = (): string[] => {
    const repos: string[] = [];
    for (const sk of skills()) {
      if (!repos.includes(sk.repo)) repos.push(sk.repo);
    }
    return repos;
  };

  const skillsInRepo = (repo: string): SkillCatalogEntry[] =>
    skills().filter((sk) => sk.repo === repo);

  // Handlers
  const handleToggleModel = (model: ModelInfo) => {
    const nextEnabled = model.enabled === false;
    const activeClient = props.client;
    void activeClient.settings
      .toggleModelEnabled(model.id, nextEnabled)
      .then((updated) => {
        if (props.client !== activeClient) return;
        models.set(updated);
        props.onModelsChanged?.(updated);
      })
      .catch(() => {});
  };

  const handleTestProvider = (provider: string) => {
    const activeClient = props.client;
    testingProvider.set(provider);
    void activeClient.settings
      .testProvider(provider)
      .then((res) => {
        if (props.client === activeClient) testResult.set({ provider, ...res, message: res.ok
          ? (language() === "zh" ? `${provider} 连通正常` : `${provider} is available`)
          : actionError(res, "请检查模型服务的账号授权。", "Check your model provider authorization.") });
      })
      .catch((err: unknown) => {
        if (props.client === activeClient) {
          testResult.set({
            provider,
            ok: false,
            latencyMs: 0,
            message: actionError(err, "请检查模型服务的账号授权。", "Check your model provider authorization."),
          });
        }
      })
      .finally(() => {
        if (props.client === activeClient && testingProvider() === provider) {
          testingProvider.set(null);
        }
      });
  };

  const handleSyncUpstream = (provider: string) => {
    const activeClient = props.client;
    syncingProvider.set(provider);
    void activeClient.settings
      .syncUpstreamModels(provider)
      .then((res) => {
        if (props.client !== activeClient) return;
        models.set(res.models);
        syncNotice.set({ provider, added: res.added, total: res.total });
        props.onModelsChanged?.(res.models);
      })
      .catch(() => {})
      .finally(() => {
        if (props.client === activeClient && syncingProvider() === provider) {
          syncingProvider.set(null);
        }
      });
  };

  const handleDefaultModelChange = (next: string) => {
    defaultModel.set(next);
    void props.client.settings.patch({ defaultModel: next }).catch(() => {});
  };

  const handleTranslationModelChange = (next: string) => {
    translationModel.set(next);
    void props.client.settings.patch({ translationModel: next }).catch(() => {});
  };

  const handleUpdateBuiltinExt = (ext: BuiltinExtensionInfo) => {
    const activeClient = props.client;
    updatingExtId.set(ext.id);
    void activeClient.settings
      .updateBuiltinExtension(ext.name)
      .then((updated) => {
        if (props.client !== activeClient) return;
        builtinExtensions.set(
          builtinExtensions().map((item) => (item.id === updated.id ? updated : item)),
        );
      })
      .catch(() => {})
      .finally(() => {
        if (props.client === activeClient && updatingExtId() === ext.id) {
          updatingExtId.set(null);
        }
      });
  };

  const handleAddLocalExtension = () => {
    const raw = localExtPathDraft().trim();
    if (!raw) return;
    if (
      raw.includes("\0") ||
      !(raw.startsWith("/") || raw.startsWith("~/")) ||
      raw.split("/").includes("..")
    ) {
      localExtError.set(
        language() === "zh"
          ? "扩展路径须以 / 或 ~/ 开头且不能包含 .."
          : "Extension path must start with / or ~/ and cannot contain '..'",
      );
      return;
    }
    const normalized = raw.length > 1 ? raw.replace(/\/+$/, "") : raw;
    if (localExtensions().some((e) => e.path === normalized)) {
      localExtError.set(
        language() === "zh"
          ? `扩展已加载：${normalized}`
          : `Extension already loaded: ${normalized}`,
      );
      return;
    }

    localExtError.set(null);
    const activeClient = props.client;
    if (activeClient.extensions) {
      void activeClient.extensions
        .addLocal(normalized)
        .then((entry) => {
          if (props.client !== activeClient) return;
          localExtPathDraft.set("");
          localExtensions.update((list) =>
            list.some((e) => e.id === entry.id || e.path === entry.path) ? list : [...list, entry],
          );
        })
        .catch((err: unknown) => {
          if (props.client === activeClient) {
            localExtError.set(actionError(err, "请检查扩展文件夹和读取权限。", "Check the extension folder and read permissions."));
          }
        });
    } else {
      localExtPathDraft.set("");
      const label = normalized.split("/").filter(Boolean).pop() ?? normalized;
      localExtensions.update((list) => [
        ...list,
        { id: `local-${Date.now()}`, path: normalized, label, enabled: true, loadedAt: Date.now() },
      ]);
    }
  };

  const handleRemoveLocalExtension = (id: string) => {
    localExtensions.update((list) => list.filter((e) => e.id !== id));
    void props.client.extensions?.removeLocal(id).catch(() => {});
  };

  const handleSelectSkill = (skill: SkillCatalogEntry) => {
    if (props.onPreviewSkill) {
      props.onPreviewSkill(skill);
      return;
    }
    previewSkill.set(previewSkill()?.id === skill.id ? null : skill);
  };

  const handleUpdateSkill = (skill: SkillCatalogEntry) => {
    const activeClient = props.client;
    updatingSkillId.set(skill.id);
    void activeClient.settings
      .updateSkill(skill.id)
      .then((updated) => {
        if (props.client !== activeClient) return;
        skills.set(skills().map((s) => (s.id === updated.id ? updated : s)));
        if (previewSkill()?.id === updated.id) previewSkill.set(updated);
      })
      .catch(() => {})
      .finally(() => {
        if (props.client === activeClient && updatingSkillId() === skill.id) {
          updatingSkillId.set(null);
        }
      });
  };

  const handleToggleIntegration = (id: string, enabled: boolean) => {
    integrations.set(
      integrations().map((item) => (item.id === id ? { ...item, enabled } : item)),
    );
    void props.client.settings
      .toggleIntegration(id, enabled)
      .then((updated) => {
        integrations.set(
          integrations().map((item) => (item.id === updated.id ? updated : item)),
        );
      })
      .catch(() => {});
  };

  const handleFastBrainToggle = (checked: boolean) => {
    internalFastBrain.set(checked);
    props.onFastBrainChange?.(checked);
    void props.client.settings.patch({ fastBrainEnabled: checked }).catch(() => {});
  };

  const handleAutoCompactChange = (checked: boolean) => {
    autoCompact.set(checked);
    void props.client.settings.patch({ autoCompact: checked }).catch(() => {});
  };

  const handleLanguageChange = (next: Language) => {
    setLanguage(next);
    void props.client.settings.patch({ language: next }).catch(() => {});
  };

  const handlePermissionChange = (next: DroneSettingsSnapshot["permissionMode"]) => {
    permissionMode.set(next);
    void props.client.settings.patch({ permissionMode: next }).catch(() => {});
  };

  const handleSaveWebdav = () => {
    webdavSaved.set(false);
    webdavError.set(null);
    const invalid = validateWebdavUrl(webdavUrl(), webdavEnabled());
    if (invalid) {
      webdavError.set(settingsT(invalid === "required" ? "webdavUrlRequired" : "webdavUrlInvalid"));
      return;
    }
    const activeClient = props.client;
    void activeClient.settings
      .patch({
        webdavUrl: webdavUrl().trim(),
        webdavEnabled: webdavEnabled(),
      })
      .then(() => {
        if (props.client === activeClient) webdavSaved.set(true);
      })
      .catch((err) => {
        if (props.client !== activeClient) return;
        webdavError.set(actionError(err, "同步设置未保存，请重试。", "Could not save sync settings. Try again."));
      });
  };

  const sectionCardStyle = () => ({
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: palette().border,
    backgroundColor: palette().surface,
    padding: 16,
    gap: 12,
  });

  const progressTrackStyle = () => ({
    height: 6,
    borderRadius: RADIUS.pill,
    backgroundColor: palette().surfaceSubtle,
    overflow: "hidden" as const,
  });

  return (
    <View
      testID={props.testID ?? "extensions-settings-screen"}
      style={{ flex: 1, backgroundColor: palette().canvas }}
    >
      <View
        style={{
          paddingHorizontal: 20,
          paddingTop: 18,
          gap: 12,
          maxWidth: 920,
          width: "100%",
          alignSelf: "center",
        }}
      >
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
            {settingsT("sheetTitle")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {settingsT("screenSubtitle")}
          </Text>
        </View>

        <UnderlineTabs
          testID="settings-tabs"
          ariaLabel={settingsT("tabsAria")}
          tabs={tabs()}
          value={currentTab()}
          onChange={setTab}
        />
      </View>

      <Scroll
        style={{ flex: 1 }}
        contentStyle={{
          paddingHorizontal: 20,
          paddingTop: 14,
          paddingBottom: 28,
          gap: 14,
          maxWidth: 920,
          width: "100%",
          alignSelf: "center",
        }}
      >
        {/* TAB 1: Models & Account */}
        <If when={currentTab() === "models"}>
          <View testID="settings-tab-models" style={{ gap: 14 }}>
            {/* Card 1: Account & Subscription Quota + Provider Auth */}
            <View testID="settings-account-quota-card" style={sectionCardStyle()}>
              <If when={Boolean(quota())}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <View style={{ gap: 2 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                      {settingsT("sectionAccountQuota")}
                    </Text>
                    <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                      {`${quota()!.accountName} · ${settingsT("subscriptionTier")}`}
                    </Text>
                  </View>
                  <StatusChip tone="ok">{quota()!.accountName}</StatusChip>
                </View>

                {/* 5h / 7d Quota Bars */}
                <View style={{ flexDirection: "row", gap: 14, flexWrap: "wrap" }}>
                  <View style={{ flex: 1, minWidth: 200, gap: 5 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{settingsT("quota5h")}</Text>
                      <Text
                        testID="settings-quota-5h"
                        style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
                      >
                        {`${clampPct(quota()!.fiveHourRemainingPct)}%`}
                      </Text>
                    </View>
                    <View style={progressTrackStyle()}>
                      <View
                        style={{
                          height: 6,
                          width: `${clampPct(quota()!.fiveHourRemainingPct)}%`,
                          borderRadius: RADIUS.pill,
                          backgroundColor: palette().primary,
                        }}
                      />
                    </View>
                  </View>

                  <View style={{ flex: 1, minWidth: 200, gap: 5 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{settingsT("quota7d")}</Text>
                      <Text
                        testID="settings-quota-7d"
                        style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
                      >
                        {`${clampPct(quota()!.sevenDayRemainingPct)}%`}
                      </Text>
                    </View>
                    <View style={progressTrackStyle()}>
                      <View
                        style={{
                          height: 6,
                          width: `${clampPct(quota()!.sevenDayRemainingPct)}%`,
                          borderRadius: RADIUS.pill,
                          backgroundColor: palette().ok,
                        }}
                      />
                    </View>
                  </View>
                </View>
              </If>

              {/* OAuth / API Key Providers */}
              <View style={{ gap: 6, paddingTop: 4, borderTopWidth: 1, borderTopColor: palette().border }}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: palette().inkSubtle }}>
                  {settingsT("providerAuthTitle")}
                </Text>
                <Each of={providers()} key={(p) => p.provider}>
                  {(prov) => (
                    <View
                      testID={`settings-provider-auth-${prov().provider}`}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 8,
                        paddingHorizontal: 10,
                        paddingVertical: 7,
                        borderRadius: RADIUS.control,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {prov().label.replace(/\s*\((?:Pi )?OAuth\)$/i, "")}
                        </Text>
                        <MetaTag>
                          {prov().authKind === "oauth" ? settingsT("authOauth") : settingsT("authApiKey")}
                        </MetaTag>
                        <If when={Boolean(prov().accountHint)}>
                          <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                            {prov().accountHint ?? ""}
                          </Text>
                        </If>
                      </View>
                      <StatusChip tone={prov().connected ? "ok" : "idle"}>
                        {prov().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                      </StatusChip>
                    </View>
                  )}
                </Each>
              </View>
            </View>

            {/* Card 2: Model Selection Capsules + Inline Test & Sync (NO secondary modal!) */}
            <View testID="settings-section-model" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                    {settingsT("sectionModel")}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("modelSelectionHint")}
                  </Text>
                </View>
                <CountBadge count={models().filter((m) => m.enabled !== false).length} />
              </View>

              <Select
                testID="settings-model-select"
                label={settingsT("modelLabel")}
                placeholder={settingsT("modelPlaceholder")}
                size="sm"
                value={defaultModel() || null}
                options={enabledModelOptions().length > 0 ? enabledModelOptions() : allModelOptions()}
                onChange={handleDefaultModelChange}
              />

              <Each of={providerKeys()} key={(k) => k}>
                {(provKey) => {
                  const groupModels = () => modelsForProvider(provKey());
                  const isPrimary = () => provKey() === primaryProviderKey();
                  const isTesting = () => testingProvider() === provKey();
                  const isSyncing = () => syncingProvider() === provKey();
                  const provSyncNotice = () =>
                    syncNotice()?.provider === provKey() ? syncNotice() : null;

                  return (
                    <View
                      testID={`settings-provider-group-${provKey()}`}
                      style={{
                        borderRadius: RADIUS.overlay,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                        padding: 12,
                        gap: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            fontFamily: "monospace",
                            color: palette().ink,
                          }}
                        >
                          {provKey()}
                        </Text>
                        <Text style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                          {`${groupModels().filter((m) => m.enabled !== false).length}/${groupModels().length}`}
                        </Text>
                      </View>

                      {/* Clickable Model Capsules */}
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                        <Each of={groupModels()} key={(m) => `${m.provider}/${m.id}`}>
                          {(model) => {
                            const checked = () => model().enabled !== false;
                            return (
                              <Button
                                testID={`settings-model-toggle-${model().id}`}
                                accessibilityLabel={model().label}
                                onPress={() => handleToggleModel(model())}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 6,
                                  paddingHorizontal: 10,
                                  paddingVertical: 6,
                                  borderRadius: RADIUS.pill,
                                  borderWidth: 1,
                                  borderColor: checked() ? palette().ink : palette().border,
                                  backgroundColor: checked() ? palette().surface : palette().surfaceSubtle,
                                  opacity: checked() ? 1 : 0.65,
                                }}
                              >
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: "700",
                                    color: checked() ? palette().ok : palette().inkSubtle,
                                  }}
                                >
                                  {checked() ? "✓" : "○"}
                                </Text>
                                <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                                  {model().label}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 10,
                                    color: palette().inkSubtle,
                                    fontVariant: [...TYPOGRAPHY.tabularNums],
                                  }}
                                >
                                  {formatContextWindow(model().contextWindow)}
                                </Text>
                                <If when={Boolean(model().supportsVision)}>
                                  <MetaTag>{settingsT("visionBadge")}</MetaTag>
                                </If>
                              </Button>
                            );
                          }}
                        </Each>
                      </View>

                      {/* Inline Test & Sync Upstream Buttons directly under capsules */}
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <V2Button
                          testID={isPrimary() ? "settings-test-provider-btn" : `settings-test-provider-${provKey()}`}
                          variant="secondary"
                          size="xs"
                          busy={isTesting()}
                          disabled={isTesting()}
                          onPress={() => handleTestProvider(provKey())}
                        >
                          {isTesting() ? settingsT("testingButton") : settingsT("testButton")}
                        </V2Button>
                        <V2Button
                          testID={`settings-sync-models-${provKey()}`}
                          variant="ghost"
                          size="xs"
                          busy={isSyncing()}
                          disabled={isSyncing()}
                          onPress={() => handleSyncUpstream(provKey())}
                        >
                          {isSyncing()
                            ? settingsT("syncingUpstreamButton")
                            : settingsT("syncUpstreamButton")}
                        </V2Button>
                      </View>

                      <If when={provSyncNotice() !== null}>
                        <InlineBanner testID={`settings-sync-banner-${provKey()}`} tone="ok">
                          {settingsT("syncResultText", {
                            provider: provSyncNotice()?.provider ?? provKey(),
                            added: provSyncNotice()?.added ?? 0,
                            total: provSyncNotice()?.total ?? 0,
                          })}
                        </InlineBanner>
                      </If>
                    </View>
                  );
                }}
              </Each>

              <If when={testResult() !== null}>
                <InlineBanner
                  testID="settings-test-result-banner"
                  tone={testResult()?.ok ? "ok" : "err"}
                  title={
                    testResult()?.ok
                      ? settingsT("testOkTitle", { ms: testResult()?.latencyMs ?? 0 })
                      : settingsT("testErrTitle", { ms: testResult()?.latencyMs ?? 0 })
                  }
                >
                  <Text style={{ fontSize: 12, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {testResult()?.message ?? ""}
                  </Text>
                </InlineBanner>
              </If>
            </View>

            {/* Card 3: Dedicated Literature Translation Model */}
            <View testID="settings-translation-model-card" style={sectionCardStyle()}>
              <View style={{ gap: 2 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionTranslationModel")}
                </Text>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("translationModelDesc")}
                </Text>
              </View>
              <Select
                testID="settings-translation-model-select"
                label={settingsT("translationModelLabel")}
                placeholder={settingsT("modelPlaceholder")}
                size="sm"
                value={translationModel() || null}
                options={allModelOptions()}
                onChange={handleTranslationModelChange}
              />
            </View>
          </View>
        </If>

        {/* TAB 2: Extensions & Skills */}
        <If when={currentTab() === "extensions"}>
          <View testID="settings-tab-extensions" style={{ gap: 14 }}>
            {/* Card 1: Built-in Research Tools */}
            <View testID="settings-section-extensions" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionExtensions")}
                </Text>
                <CountBadge count={builtinExtensions().length} />
              </View>

              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Each of={builtinExtensions()} key={(ext) => ext.id}>
                  {(ext) => {
                    const isUpdating = () => updatingExtId() === ext().id;
                    return (
                      <View
                        testID={`builtin-ext-${ext().id}`}
                        style={{
                          width: "48%",
                          flexGrow: 1,
                          minWidth: 250,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: palette().border,
                          backgroundColor: palette().canvas,
                          paddingHorizontal: 11,
                          paddingVertical: 9,
                          gap: 6,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", fontFamily: "monospace", color: palette().ink }}>
                            {extensionName(ext().name)}
                          </Text>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <MetaTag>{`v${ext().version}`}</MetaTag>
                            <StatusChip tone={ext().enabled ? "ok" : "idle"}>
                              {ext().enabled ? settingsT("extStatusEnabled") : settingsT("extStatusDisabled")}
                            </StatusChip>
                          </View>
                        </View>
                        <If when={!ext().description.startsWith("Bundled Pi extension ")}>
                          <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                            {ext().description}
                          </Text>
                        </If>
                        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                          <V2Button
                            testID={`builtin-ext-update-${ext().id}`}
                            variant="ghost"
                            size="xs"
                            busy={isUpdating()}
                            disabled={isUpdating()}
                            onPress={() => handleUpdateBuiltinExt(ext())}
                          >
                            {isUpdating() ? settingsT("updatingButton") : settingsT("updateButton")}
                          </V2Button>
                        </View>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </View>

            {/* Card 2: Local Dev Extension Path Hot-Loading */}
            <View testID="settings-local-extensions-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                    {settingsT("localExtensionsTitle")}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("localExtensionHint")}
                  </Text>
                </View>
                <CountBadge count={localExtensions().length} />
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Input
                  testID="settings-local-ext-input"
                  value={localExtPathDraft()}
                  placeholder={settingsT("localExtensionPlaceholder")}
                  onChange={(e) => {
                    localExtPathDraft.set(e.value);
                    if (localExtError()) localExtError.set(null);
                  }}
                  onSubmit={handleAddLocalExtension}
                  style={{
                    flex: 1,
                    height: 32,
                    paddingHorizontal: 10,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    fontFamily: "monospace",
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    color: palette().ink,
                  }}
                />
                <V2Button
                  testID="settings-local-ext-add-btn"
                  variant="secondary"
                  size="sm"
                  disabled={!localExtPathDraft().trim()}
                  onPress={handleAddLocalExtension}
                >
                  {settingsT("localExtensionAdd")}
                </V2Button>
              </View>

              <If when={localExtError() !== null}>
                <InlineBanner testID="settings-local-ext-error" tone="warn">
                  {localExtError() ?? ""}
                </InlineBanner>
              </If>

              <If when={localExtensions().length === 0}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("localExtensionEmpty")}
                </Text>
              </If>

              <Each of={localExtensions()} key={(entry) => entry.id}>
                {(entry) => (
                  <View
                    testID={`local-ext-row-${entry().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().canvas,
                    }}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                        {entry().label}
                      </Text>
                      <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
                        {entry().path}
                      </Text>
                    </View>
                    <V2Button
                      testID={`local-ext-remove-${entry().id}`}
                      variant="ghost"
                      size="xs"
                      onPress={() => handleRemoveLocalExtension(entry().id)}
                    >
                      {settingsT("localExtensionRemove")}
                    </V2Button>
                  </View>
                )}
              </Each>
            </View>

            {/* Card 3: Skills Catalog Grouped by Source Repo */}
            <View testID="settings-skills-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionSkills")}
                </Text>
                <CountBadge count={skills().length} />
              </View>

              <If when={skills().length === 0}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("skillsEmpty")}
                </Text>
              </If>

              <Each of={skillRepos()} key={(r) => r}>
                {(repo) => {
                  const repoSkills = () => skillsInRepo(repo());
                  return (
                    <View
                      testID={`settings-skill-repo-${repo()}`}
                      style={{
                        borderRadius: RADIUS.overlay,
                        borderWidth: 1,
                        borderColor: palette().border,
                        backgroundColor: palette().canvas,
                        padding: 10,
                        gap: 8,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            fontFamily: "monospace",
                            color: palette().ink,
                          }}
                        >
                          {/^https:\/\/github\.com\/gyoungwe\/drone\/?$/i.test(repo())
                            ? (language() === "zh" ? "内置科研技能" : "Built-in research skills")
                            : repo()}
                        </Text>
                        <CountBadge count={repoSkills().length} />
                      </View>

                      <Each of={repoSkills()} key={(sk) => sk.id}>
                        {(skill) => {
                          const isSelected = () => previewSkill()?.id === skill().id;
                          const isUpdating = () => updatingSkillId() === skill().id;
                          return (
                            <View
                              testID={`settings-skill-row-${skill().id}`}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                justifyContent: "space-between",
                                gap: 10,
                                paddingHorizontal: 10,
                                paddingVertical: 8,
                                borderRadius: RADIUS.control,
                                borderWidth: 1,
                                borderColor: isSelected() ? palette().ink : palette().border,
                                backgroundColor: palette().surface,
                              }}
                            >
                              <Button
                                testID={`settings-skill-select-${skill().id}`}
                                accessibilityLabel={skill().name}
                                onPress={() => handleSelectSkill(skill())}
                                style={{ flex: 1, gap: 3 }}
                              >
                                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                  <Text style={{ fontSize: 12, fontWeight: "600", fontFamily: "monospace", color: palette().ink }}>
                                    {skill().name}
                                  </Text>
                                  <MetaTag>{`v${skill().version}`}</MetaTag>
                                </View>
                                <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                                  {language() === "zh" ? skill().summaryZh : skill().summaryEn}
                                </Text>
                              </Button>

                              <If when={skill().updatable !== false}>
                                <V2Button
                                  testID={`settings-skill-update-${skill().id}`}
                                  variant="secondary"
                                  size="xs"
                                  busy={isUpdating()}
                                  disabled={isUpdating()}
                                  onPress={() => handleUpdateSkill(skill())}
                                >
                                  {isUpdating() ? settingsT("updatingButton") : settingsT("updateButton")}
                                </V2Button>
                              </If>
                              <If when={skill().updatable === false}>
                                <MetaTag tone="accent">{settingsT("upToDateBadge")}</MetaTag>
                              </If>
                            </View>
                          );
                        }}
                      </Each>
                    </View>
                  );
                }}
              </Each>

              {/* Inline Skill Summary Preview Fallback */}
              <If when={previewSkill() !== null}>
                <View
                  testID="settings-skill-preview"
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().borderStrong,
                    backgroundColor: palette().surfaceSubtle,
                    padding: 12,
                    gap: 6,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                      {`${settingsT("skillPreviewTitle")} · ${previewSkill()?.name ?? ""}`}
                    </Text>
                    <V2Button
                      testID="settings-skill-preview-close"
                      variant="ghost"
                      size="xs"
                      onPress={() => previewSkill.set(null)}
                    >
                      {settingsT("skillPreviewClose")}
                    </V2Button>
                  </View>
                  <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                    {previewSkill()?.summaryZh ?? ""}
                  </Text>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().ink }}>
                    {previewSkill()?.detailMarkdown ?? ""}
                  </Text>
                </View>
              </If>
            </View>

            {/* Card 4: External Tools & Assistants */}
            <View testID="settings-integrations-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionIntegrations")}
                </Text>
                <CountBadge count={integrations().filter((i) => i.enabled).length} />
              </View>

              <If when={integrations().length === 0}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("integrationsEmpty")}
                </Text>
              </If>

              <Each of={integrations()} key={(i) => i.id}>
                {(item) => (
                  <View
                    testID={`settings-integration-row-${item().id}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().border,
                      backgroundColor: palette().canvas,
                    }}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <MetaTag>{item().kind.toUpperCase()}</MetaTag>
                        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                          {item().name}
                        </Text>
                      </View>
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                        {item().detail}
                      </Text>
                    </View>
                    <Switch
                      testID={`settings-integration-switch-${item().id}`}
                      checked={item().enabled}
                      accessibilityLabel={item().name}
                      onCheckedChange={(checked) => handleToggleIntegration(item().id, checked)}
                    />
                  </View>
                )}
              </Each>
            </View>
          </View>
        </If>

        {/* TAB 3: Task Assistance & Sessions */}
        <If when={currentTab() === "fastbrain"}>
          <View testID="settings-tab-fastbrain" style={{ gap: 14 }}>
            {/* Card 1: Local Task Assistance */}
            <View testID="settings-section-fastbrain" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionFastBrain")}
                </Text>
                <StatusChip
                  testID="settings-fastbrain-status"
                  tone={isFastBrainEnabled() ? "ok" : "idle"}
                >
                  {isFastBrainEnabled()
                    ? settingsT("fastBrainOn") + (fastBrainLatencyMs() > 0 ? ` · ${fastBrainLatencyMs()}ms` : "")
                    : settingsT("fastBrainOff")}
                </StatusChip>
              </View>

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>
                      {settingsT("fastBrainLabel")}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("fastBrainDesc")}
                  </Text>
                </View>
                <Switch
                  testID="settings-fastbrain-switch"
                  checked={isFastBrainEnabled()}
                  accessibilityLabel={settingsT("fastBrainLabel")}
                  onCheckedChange={handleFastBrainToggle}
                />
              </View>
            </View>

            {/* Card 2: Session Preferences (NO dark mode!) */}
            <View testID="settings-section-session" style={sectionCardStyle()}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {settingsT("sectionSession")}
              </Text>

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                    {settingsT("autoCompactLabel")}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("autoCompactDesc")}
                  </Text>
                </View>
                <Switch
                  testID="settings-auto-compact-switch"
                  checked={autoCompact()}
                  accessibilityLabel={settingsT("autoCompactLabel")}
                  onCheckedChange={handleAutoCompactChange}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                  {settingsT("languageLabel")}
                </Text>
                <Segmented<Language>
                  testID="settings-language-segmented"
                  label={settingsT("languageLabel")}
                  fullWidth={true}
                  size="sm"
                  value={language()}
                  options={[
                    { value: "zh", label: settingsT("languageZh") },
                    { value: "en", label: settingsT("languageEn") },
                  ]}
                  onChange={handleLanguageChange}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                  {settingsT("permissionLabel")}
                </Text>
                <Segmented<DroneSettingsSnapshot["permissionMode"]>
                  testID="settings-permission-segmented"
                  label={settingsT("permissionLabel")}
                  fullWidth={true}
                  size="sm"
                  value={permissionMode()}
                  options={[
                    { value: "default", label: settingsT("permissionDefault") },
                    { value: "full", label: settingsT("permissionFull") },
                  ]}
                  onChange={handlePermissionChange}
                />
              </View>
            </View>
          </View>
        </If>

        {/* TAB 4: Link & Sync */}
        <If when={currentTab() === "sync"}>
          <View testID="settings-tab-sync" style={{ gap: 14 }}>
            {/* Knowledge Base WebDAV Sync */}
            <View testID="settings-webdav-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionWebdav")}
                </Text>
                <Switch
                  testID="settings-webdav-switch"
                  checked={webdavEnabled()}
                  accessibilityLabel={settingsT("webdavEnabledLabel")}
                  onCheckedChange={(checked) => {
                    webdavEnabled.set(checked);
                    webdavSaved.set(false);
                    webdavError.set(null);
                  }}
                />
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                  {settingsT("webdavUrlLabel")}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Input
                    testID="settings-webdav-url-input"
                    value={webdavUrl()}
                    placeholder={settingsT("webdavUrlPlaceholder")}
                    onChange={(e) => {
                      webdavUrl.set(e.value);
                      webdavSaved.set(false);
                      webdavError.set(null);
                    }}
                    onSubmit={handleSaveWebdav}
                    style={{
                      flex: 1,
                      height: 32,
                      paddingHorizontal: 10,
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().canvas,
                      color: palette().ink,
                      fontFamily: "monospace",
                      fontSize: 12,
                    }}
                  />
                  <V2Button
                    testID="settings-webdav-save-btn"
                    variant="primary"
                    size="sm"
                    onPress={handleSaveWebdav}
                  >
                    {settingsT("webdavSaveButton")}
                  </V2Button>
                </View>
              </View>

              <If when={webdavSaved()}>
                <InlineBanner testID="settings-webdav-saved-banner" tone="ok">
                  {settingsT("webdavSavedNotice")}
                </InlineBanner>
              </If>

              <If when={Boolean(webdavError())}>
                <InlineBanner testID="settings-webdav-error-banner" tone="err">
                  {webdavError() ?? ""}
                </InlineBanner>
              </If>
            </View>
          </View>
        </If>
      </Scroll>
    </View>
  );
}
