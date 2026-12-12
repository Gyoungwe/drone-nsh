import { connectedModels, modelRef } from "../../client/model-options";
import { openUrl } from "nsh";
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
  if (!host || (host.includes(":") && !/^\[[0-9a-f:.]+\]$/i.test(host))) return "invalid";
  return null;
}
import { settingsT } from "./strings";

export type SettingsTabId =
  "providers" | "skills" | "mcp" | "connections" | "models" | "extensions" | "fastbrain" | "sync";

export interface ExtensionsSettingsScreenProps {
  client: DroneClient;
  connectionState: ConnectionState;
  activeTab?: SettingsTabId;
  onTabChange?: (tab: SettingsTabId) => void;
  fastBrainEnabled?: boolean;
  onFastBrainChange?: (enabled: boolean) => void;
  onDefaultModelChange?: (ref: string) => void;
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
  if (!tokens) return language() === "zh" ? "自动" : "Auto";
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

export function ExtensionsSettingsScreen(props: ExtensionsSettingsScreenProps) {
  const internalTab = signal<SettingsTabId>(props.activeTab ?? "providers");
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
      client.settings.listSkills().catch(() => []),
      client.settings.listIntegrations().catch(() => []),
      client.extensions?.listBuiltin().catch(() => []) ?? Promise.resolve([]),
      client.extensions?.listLocal().catch(() => []) ?? Promise.resolve([]),
      client.statusBar?.quota().catch(() => null) ?? null,
    ])
      .then(([snapshot, modelList, providerList, skillList, integrationList, builtin, local, quotaSnap]) => {
        if (cancelled) return;
        const connected = connectedModels(modelList, providerList);
        models.set(connected);
        providers.set(providerList);
        skills.set(skillList);
        integrations.set(integrationList);
        defaultModel.set(
          connected.some((m) => m.enabled && modelRef(m) === snapshot.defaultModel)
            ? snapshot.defaultModel
            : (connected.filter((m) => m.enabled).map(modelRef)[0] ?? ""),
        );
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
        builtinExtensions.set(builtin.filter((ext) => !/harness/i.test(ext.name)));
        localExtensions.set(local.filter((ext) => !/harness/i.test(ext.label ?? "")));
        quota.set(quotaSnap);
      })
      .catch(() => {
        if (!cancelled) unavailable();
      });

    return () => {
      cancelled = true;
    };
  });

  const zh = () => language() === "zh";
  const notice = signal("");
  const servers = () => integrations().filter((i) => i.kind === "mcp");
  const tools = signal<{ id: string; rows: { name: string; exposure: string }[] } | null>(null);
  const connectors = signal<{ id: string; name: string; connected: boolean }[]>([]);
  const editing = signal("");
  const context = signal("");
  const unavailable = () =>
    notice.set(zh() ? "操作未完成，请检查连接或后台版本。" : "Check your connection and backend version.");
  const run = (action: () => Promise<void>) => {
    notice.set("");
    void action().catch(unavailable);
  };
  const applyModels = (list: ModelInfo[]) => {
    const next = connectedModels(list, providers());
    models.set(next);
    props.onModelsChanged?.(next);
    const enabled = next.filter((m) => m.enabled === true);
    if (!enabled.some((m) => modelRef(m) === defaultModel())) {
      defaultModel.set(enabled[0] ? modelRef(enabled[0]) : "");
    }
  };
  const toggleExtension = (id: string, enabled: boolean) =>
    run(async () => {
      await props.client.settings.setExtensionEnabled!(id, enabled);
      builtinExtensions.set(builtinExtensions().map((e) => (e.id === id ? { ...e, enabled } : e)));
      localExtensions.set(localExtensions().map((e) => (e.id === id ? { ...e, enabled } : e)));
    });
  const repoUrl = (repo: string) => {
    const slug = repo
      .replace(/^https:\/\/github\.com\//i, "")
      .replace(/\/$/, "")
      .replace(/\.git$/, "");
    return /^[\w.-]+\/[\w.-]+$/.test(slug) ? "https://github.com/" + slug : "";
  };
  effect(() => {
    const client = props.client;
    const tab = currentTab();
    notice.set("");
    if (tab !== "connections") return;
    let stale = false;
    void client.settings
      .listConnectors?.()
      .then((rows) => {
        if (!stale) connectors.set(rows);
      })
      .catch(() => {
        if (!stale) notice.set(zh() ? "当前后台尚未提供账号连接。" : "Account connections unavailable.");
      });
    return () => {
      stale = true;
    };
  });

  const tabs = (): UnderlineTabItem<SettingsTabId>[] => [
    { id: "providers", label: zh() ? "供应商" : "Providers" },
    { id: "models", label: settingsT("tabModels") },
    { id: "extensions", label: settingsT("tabExtensions") },
    { id: "skills", label: zh() ? "技能" : "Skills" },
    { id: "mcp", label: "MCP" },
    { id: "connections", label: zh() ? "连接" : "Accounts" },
    { id: "fastbrain", label: settingsT("tabFastBrain") },
    { id: "sync", label: settingsT("tabSync") },
  ];

  const providerKeys = () => [...new Set(models().map((m) => m.provider))];
  const primaryProviderKey = (): string => defaultModel().split("/")[0] || providers()[0]?.provider || "";

  const modelsForProvider = (provider: string): ModelInfo[] => models().filter((m) => m.provider === provider);

  const enabledModelOptions = (): SelectOption[] =>
    models()
      .filter((m) => m.enabled === true)
      .map((m) => ({
        value: `${m.provider}/${m.id}`,
        label: `${m.label} (${formatContextWindow(m.contextWindow)})`,
        group: m.provider,
      }));

  const openRepo = signal("");
  const repoName = (source: string) => {
    const slug = repoUrl(source).replace("https://github.com/", "");
    if (slug) return slug;
    if (source === "auto") return zh() ? "自动发现" : "Discovered";
    if (source === "user") return zh() ? "个人技能" : "Personal";
    if (source === "project") return zh() ? "项目技能" : "Project";
    return source.split("/").filter(Boolean).pop() || source;
  };
  const skillRepos = (): string[] => {
    const repos: string[] = [];
    for (const sk of skills()) {
      if (!repos.includes(sk.repo)) repos.push(sk.repo);
    }
    return repos;
  };

  const skillsInRepo = (repo: string): SkillCatalogEntry[] => skills().filter((sk) => sk.repo === repo);

  // Handlers
  const handleToggleModel = (model: ModelInfo) => {
    const nextEnabled = model.enabled !== true;
    const activeClient = props.client;
    void activeClient.settings
      .toggleModelEnabled(modelRef(model), nextEnabled)
      .then((updated) => {
        if (props.client !== activeClient) return;
        applyModels(updated);
      })
      .catch(unavailable);
  };

  const handleTestProvider = (provider: string) => {
    const activeClient = props.client;
    testingProvider.set(provider);
    void activeClient.settings
      .testProvider(provider)
      .then((res) => {
        if (props.client === activeClient)
          testResult.set({
            provider,
            ...res,
            message: res.ok
              ? language() === "zh"
                ? `${provider} 连通正常`
                : `${provider} is available`
              : actionError(res, "请检查模型服务的账号授权。", "Check your model provider authorization."),
          });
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
    if (!providers().some((p) => p.connected && p.provider === provider)) return;
    const activeClient = props.client;
    syncingProvider.set(provider);
    void activeClient.settings
      .syncUpstreamModels(provider)
      .then(async (res) => {
        if (props.client !== activeClient) return;
        // Older hosts enable new discoveries by default. Keep new entries opt-in.
        const known = new Set(models().map(modelRef));
        let list = res.models;
        for (const m of res.models) {
          if (m.provider === provider && m.enabled && !known.has(modelRef(m))) {
            list = await activeClient.settings.toggleModelEnabled(modelRef(m), false);
          }
        }
        if (props.client !== activeClient) return;
        applyModels(list);
        syncNotice.set({ provider, added: res.added, total: res.total });
      })
      .catch(unavailable)
      .finally(() => {
        if (props.client === activeClient && syncingProvider() === provider) {
          syncingProvider.set(null);
        }
      });
  };

  const handleDefaultModelChange = (next: string) => {
    defaultModel.set(next);
    if (props.onDefaultModelChange) props.onDefaultModelChange(next);
    else void props.client.settings.patch({ defaultModel: next }).catch(unavailable);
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
        builtinExtensions.set(builtinExtensions().map((item) => (item.id === updated.id ? updated : item)));
      })
      .catch(unavailable)
      .finally(() => {
        if (props.client === activeClient && updatingExtId() === ext.id) {
          updatingExtId.set(null);
        }
      });
  };

  const handleAddLocalExtension = () => {
    const raw = localExtPathDraft().trim();
    if (!raw) return;
    if (raw.includes("\0") || !(raw.startsWith("/") || raw.startsWith("~/")) || raw.split("/").includes("..")) {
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
        language() === "zh" ? `扩展已加载：${normalized}` : `Extension already loaded: ${normalized}`,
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
            localExtError.set(
              actionError(
                err,
                "请检查扩展文件夹和读取权限。",
                "Check the extension folder and read permissions.",
              ),
            );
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
      .catch(unavailable)
      .finally(() => {
        if (props.client === activeClient && updatingSkillId() === skill.id) {
          updatingSkillId.set(null);
        }
      });
  };

  const handleToggleIntegration = (id: string, enabled: boolean) => {
    void props.client.settings
      .toggleIntegration(id, enabled)
      .then((updated) => {
        integrations.set(integrations().map((item) => (item.id === updated.id ? updated : item)));
      })
      .catch(unavailable);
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
        webdavError.set(
          actionError(err, "同步设置未保存，请重试。", "Could not save sync settings. Try again."),
        );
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
        <If when={Boolean(notice())}>
          <InlineBanner tone="warn" title={notice()} />
        </If>
        <If when={currentTab() === "providers"}>
          <View testID="settings-tab-providers" style={{ gap: 12 }}>
            {/* Card 1: Account & Subscription Quota + Provider Auth */}
            <View testID="settings-account-quota-card" style={sectionCardStyle()}>
              <If when={Boolean(quota())}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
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
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          color: palette().ink,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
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
                        style={{
                          fontSize: 11,
                          fontWeight: "600",
                          color: palette().ink,
                          fontVariant: [...TYPOGRAPHY.tabularNums],
                        }}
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
                  {(prov) => {
                    const provKey = () => prov().provider;
                    const isPrimary = () => provKey() === primaryProviderKey();
                    const isTesting = () => testingProvider() === provKey();
                    const isSyncing = () => syncingProvider() === provKey();
                    return (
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
                        </View>
                        <StatusChip tone={prov().connected ? "ok" : "idle"}>
                          {prov().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                        </StatusChip>

                        <V2Button
                          size="xs"
                          variant="secondary"
                          onPress={() =>
                            run(async () => {
                              const updated = await props.client.settings.authorizeProvider!(
                                provKey(),
                                prov().authKind,
                              );
                              providers.set(
                                providers().map((p) => (p.provider === updated.provider ? updated : p)),
                              );
                              applyModels(await props.client.settings.listModels());
                            })
                          }
                        >
                          {prov().authKind === "oauth"
                            ? zh()
                              ? "登录"
                              : "Sign in"
                            : zh()
                              ? "设置密钥"
                              : "API key"}
                        </V2Button>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <V2Button
                            testID={
                              isPrimary() ? "settings-test-provider-btn" : `settings-test-provider-${provKey()}`
                            }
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
                            disabled={isSyncing() || !prov().connected}
                            onPress={() => handleSyncUpstream(provKey())}
                          >
                            {isSyncing() ? settingsT("syncingUpstreamButton") : settingsT("syncUpstreamButton")}
                          </V2Button>
                        </View>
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
                    <Text
                      style={{ fontSize: 12, color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
                    >
                      {testResult()?.message ?? ""}
                    </Text>
                  </InlineBanner>
                </If>

                <If when={Boolean(syncNotice())}>
                  <InlineBanner testID={`settings-sync-banner-${syncNotice()?.provider}`} tone="ok">
                    {settingsT("syncResultText", {
                      provider: syncNotice()?.provider ?? "",
                      added: syncNotice()?.added ?? 0,
                      total: syncNotice()?.total ?? 0,
                    })}
                  </InlineBanner>
                </If>
              </View>
            </View>
          </View>
        </If>
        <If when={currentTab() === "models"}>
          <View testID="settings-tab-models" style={{ gap: 14 }}>
            <View testID="settings-section-model" style={sectionCardStyle()}>
              <View
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
              >
                <View style={{ gap: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                    {settingsT("sectionModel")}
                  </Text>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                    {settingsT("modelSelectionHint")}
                  </Text>
                </View>
                <CountBadge count={models().filter((m) => m.enabled === true).length} />
              </View>

              <Select
                testID="settings-model-select"
                label={settingsT("modelLabel")}
                placeholder={settingsT("modelPlaceholder")}
                size="sm"
                value={defaultModel() || null}
                options={enabledModelOptions()}
                onChange={handleDefaultModelChange}
              />

              <If when={models().length === 0}>
                <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                  {zh() ? "请先接入供应商并同步模型。" : "Connect a provider and sync its models."}
                </Text>
              </If>
              <Each of={providerKeys()} key={(k) => k}>
                {(provKey) => {
                  const groupModels = () => modelsForProvider(provKey());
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
                      <View
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                      >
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
                        <Text
                          style={{
                            fontSize: 11,
                            color: palette().inkSubtle,
                            fontVariant: [...TYPOGRAPHY.tabularNums],
                          }}
                        >
                          {`${groupModels().filter((m) => m.enabled === true).length}/${groupModels().length}`}
                        </Text>
                      </View>

                      <Each of={groupModels()} key={modelRef}>
                        {(model) => (
                          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
                            <Button
                              testID={`settings-model-toggle-${model().id}`}
                              selected={model().enabled === true}
                              accessibilityLabel={model().label}
                              onPress={() => handleToggleModel(model())}
                              style={{ flex: 1, paddingVertical: 6 }}
                            >
                              <Text style={{ color: palette().ink, fontSize: 13 }}>
                                {(model().enabled ? "☑  " : "☐  ") + model().label}
                              </Text>
                            </Button>
                            <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                              {zh() ? "图片" : "Vision"}
                            </Text>
                            <Switch
                              accessibilityLabel={model().label + " Vision"}
                              checked={Boolean(model().supportsVision)}
                              onCheckedChange={(supportsVision) =>
                                run(async () => {
                                  applyModels(
                                    await props.client.settings.configureModel!(modelRef(model()), {
                                      supportsVision,
                                    }),
                                  );
                                })
                              }
                            />
                            <If when={editing() !== modelRef(model())}>
                              <V2Button
                                size="xs"
                                variant="secondary"
                                onPress={() => {
                                  context.set(String(model().contextWindow || ""));
                                  editing.set(modelRef(model()));
                                }}
                              >
                                {(zh() ? "上下文 " : "Context ") + formatContextWindow(model().contextWindow)}
                              </V2Button>
                            </If>
                            <If when={editing() === modelRef(model())}>
                              <Input
                                value={context()}
                                onChange={(e) => context.set(e.value)}
                                style={{ width: 90, height: 30 }}
                                accessibilityLabel={zh() ? "上下文窗口" : "Context tokens"}
                              />
                              <V2Button
                                size="xs"
                                disabled={!/^[1-9][0-9]{0,8}$/.test(context())}
                                onPress={() =>
                                  run(async () => {
                                    applyModels(
                                      await props.client.settings.configureModel!(modelRef(model()), {
                                        contextWindow: Number(context()),
                                      }),
                                    );
                                    editing.set("");
                                  })
                                }
                              >
                                {zh() ? "保存" : "Save"}
                              </V2Button>
                              <V2Button size="xs" variant="ghost" onPress={() => editing.set("")}>
                                {zh() ? "取消" : "Cancel"}
                              </V2Button>
                            </If>
                          </View>
                        )}
                      </Each>
                    </View>
                  );
                }}
              </Each>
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
                options={enabledModelOptions()}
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
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 6,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              fontWeight: "600",
                              fontFamily: "monospace",
                              color: palette().ink,
                            }}
                          >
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
                          <Text style={{ fontSize: 11, color: palette().inkMuted }}>{ext().description}</Text>
                        </If>
                        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
                          <Switch
                            checked={ext().enabled}
                            accessibilityLabel={extensionName(ext().name)}
                            onCheckedChange={(enabled) => toggleExtension(ext().id, enabled)}
                          />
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
                      <Text
                        style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}
                      >
                        {entry().label}
                      </Text>
                      <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
                        {entry().path}
                      </Text>
                    </View>

                    <Switch
                      checked={entry().enabled}
                      accessibilityLabel={entry().label}
                      onCheckedChange={(enabled) => toggleExtension(entry().id, enabled)}
                    />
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
          </View>
        </If>
        <If when={currentTab() === "skills"}>
          <View testID="settings-tab-skills">
            <View testID="settings-skills-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionSkills")}
                </Text>
                <CountBadge count={skills().length} />
              </View>

              <If when={skills().length === 0}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{settingsT("skillsEmpty")}</Text>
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
                      <View
                        style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}
                      >
                        <Button testID={"settings-repo-toggle-" + repo()} style={{flex:1, flexDirection:"row", gap:8}}
                          onPress={() => openRepo.set(openRepo() === repo() ? "" : repo())}>
                          <Text style={{color:palette().inkMuted}}>{openRepo() === repo() ? "▾" : "▸"}</Text>
                          <Text style={{fontSize:13, fontWeight:"600", color:palette().ink}}>{repoName(repo())}</Text>
                        </Button>
                        <If when={Boolean(repoUrl(repo()))}>
                          <V2Button
                            variant="ghost"
                            size="xs"
                            onPress={() =>
                              run(async () => {
                                const result = await openUrl(repoUrl(repo()));
                                if (!result.opened) unavailable();
                              })
                            }
                          >
                            {zh() ? "仓库 ↗" : "Repository ↗"}
                          </V2Button>
                        </If>
                        <CountBadge count={repoSkills().length} />
                      </View>

                      <Each of={openRepo() === repo() ? repoSkills() : []} key={(sk) => sk.id}>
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
                                  <Text
                                    style={{
                                      fontSize: 12,
                                      fontWeight: "600",
                                      fontFamily: "monospace",
                                      color: palette().ink,
                                    }}
                                  >
                                    {skill().name}
                                  </Text>
                                  <If when={Boolean(skill().version)}>
                                    <MetaTag>{`v${skill().version.slice(0, 10)}`}</MetaTag>
                                  </If>
                                </View>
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
          </View>
        </If>
        <If when={currentTab() === "mcp"}>
          <View testID="settings-tab-mcp">
            <View testID="settings-integrations-card" style={sectionCardStyle()}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {zh() ? "MCP 服务器" : "MCP servers"}
                </Text>
                <CountBadge count={servers().filter((i) => i.enabled).length} />

                <V2Button
                  size="sm"
                  onPress={() =>
                    run(async () => {
                      const server = await props.client.settings.addMcpServer!();
                      integrations.set([...integrations(), server]);
                    })
                  }
                >
                  {zh() ? "添加服务器" : "Add server"}
                </V2Button>
              </View>

              <If when={servers().length === 0}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {settingsT("integrationsEmpty")}
                </Text>
              </If>

              <Each of={servers()} key={(i) => i.id}>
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
                      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{item().detail}</Text>
                    </View>

                    <V2Button
                      size="xs"
                      variant="secondary"
                      onPress={() =>
                        run(async () => {
                          tools.set({
                            id: item().id,
                            rows: await props.client.settings.listMcpTools!(item().id),
                          });
                        })
                      }
                    >
                      {zh() ? "查看工具" : "Tools"}
                    </V2Button>
                    <V2Button
                      size="xs"
                      variant="ghost"
                      onPress={() =>
                        run(async () => {
                          await props.client.settings.removeMcpServer!(item().id);
                          integrations.set(integrations().filter((row) => row.id !== item().id));
                          tools.set(null);
                        })
                      }
                    >
                      {zh() ? "移除" : "Remove"}
                    </V2Button>
                    <Switch
                      testID={`settings-integration-switch-${item().id}`}
                      checked={item().enabled}
                      accessibilityLabel={item().name}
                      onCheckedChange={(checked) => handleToggleIntegration(item().id, checked)}
                    />
                  </View>
                )}
              </Each>

              <If when={Boolean(tools())}>
                <Text>{(tools()?.id ?? "") + (zh() ? " · 工具 / 暴露方式" : " · Tools / Exposure")}</Text>
                <Each of={tools()?.rows ?? []} key={(t) => t.name}>
                  {(t) => <Text>{t().name + " · " + t().exposure}</Text>}
                </Each>
              </If>
            </View>
          </View>
        </If>
        <If when={currentTab() === "connections"}>
          <View testID="settings-tab-connections" style={sectionCardStyle()}>
            <Text style={{ fontWeight: "600", color: palette().ink }}>{zh() ? "外部账号" : "Accounts"}</Text>
            <If when={connectors().length === 0 && !notice()}>
              <Text style={{ color: palette().inkMuted }}>
                {zh() ? "暂无可连接的账号" : "No accounts available"}
              </Text>
            </If>
            <Each of={connectors()} key={(c) => c.id}>
              {(c) => (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Text style={{ flex: 1 }}>{c().name}</Text>
                  <StatusChip tone={c().connected ? "ok" : "idle"}>
                    {c().connected ? settingsT("authConnected") : settingsT("authDisconnected")}
                  </StatusChip>
                  <V2Button
                    size="sm"
                    onPress={() =>
                      run(async () => {
                        await props.client.settings.authorizeConnector!(c().id);
                        connectors.set(await props.client.settings.listConnectors!());
                      })
                    }
                  >
                    {zh() ? "授权" : "Authorize"}
                  </V2Button>
                </View>
              )}
            </Each>
          </View>
        </If>
        {/* TAB 3: Task Assistance & Sessions */}
        <If when={currentTab() === "fastbrain"}>
          <View testID="settings-tab-fastbrain" style={{ gap: 14 }}>
            {/* Card 1: Local Task Assistance */}
            <View testID="settings-section-fastbrain" style={sectionCardStyle()}>
              <View
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {settingsT("sectionFastBrain")}
                </Text>
                <StatusChip testID="settings-fastbrain-status" tone={isFastBrainEnabled() ? "ok" : "idle"}>
                  {isFastBrainEnabled()
                    ? settingsT("fastBrainOn") +
                      (fastBrainLatencyMs() > 0 ? ` · ${fastBrainLatencyMs()}ms` : "")
                    : settingsT("fastBrainOff")}
                </StatusChip>
              </View>

              <View
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().ink }}>
                      {settingsT("fastBrainLabel")}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{settingsT("fastBrainDesc")}</Text>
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

              <View
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}
              >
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
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{settingsT("languageLabel")}</Text>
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
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{settingsT("permissionLabel")}</Text>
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
              <View
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}
              >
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
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{settingsT("webdavUrlLabel")}</Text>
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
