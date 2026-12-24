import { signal } from "nsh";
import type { AuthorizeProviderOptions, DroneClient, ModelInfo, ProviderAuthInfo } from "../../client";
import { modelRef, providerTitle } from "../../client/model-options";
import { language } from "../../i18n";
import { formatAuthErrorMessage } from "./auth-helpers";
import { extractErrorMessage } from "./helpers";
import { createOAuthInlineController } from "./provider-auth-flow";
import { settingsT } from "./strings";

export interface ProviderTestResult {
  readonly provider: string;
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly message: string;
}

export interface SyncNotice {
  readonly provider: string;
  readonly added: number;
  readonly total: number;
}

export interface ProviderActionsDeps {
  readonly client: () => DroneClient;
  readonly defaultModel: () => string;
  readonly translationModel: () => string;
  readonly enabledModelRefs: () => readonly string[];
  readonly onProvidersChange: (next: ProviderAuthInfo[]) => void;
  readonly onModelsChange: (next: ModelInfo[]) => void;
  readonly onDefaultModelChange: (ref: string) => void;
  readonly onTranslationModelChange: (ref: string) => void;
  readonly expandProvider: (providerId: string) => void;
  /** Fired after login or logout with the refreshed provider list so App status bar syncs immediately. */
  readonly onAuthChanged?: (providers: ProviderAuthInfo[], action: "login" | "logout") => void;
}

/** State and RPC handlers behind the 模型 page: browser loopback OAuth, sign-out, probes, upstream sync, model config. */
export function createProviderActions(deps: ProviderActionsDeps) {
  const isZh = () => language() === "zh";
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

  let defaultModelSeq = 0;
  let translationModelSeq = 0;
  const expandProvider = deps.expandProvider;
  const enabledModelOpts = () => deps.enabledModelRefs().map((value) => ({ value }));

  const oauth = createOAuthInlineController({
    client: deps.client,
    onCancelled: () => {
      busyProvider.set(null);
      busyAction.set(null);
    },
  });

  const handleDefaultModelChange = (ref: string) => {
    if (!enabledModelOpts().some((o) => o.value === ref)) return;
    const prev = deps.defaultModel();
    const seq = ++defaultModelSeq;
    statusNotice.set(null);
    deps.onDefaultModelChange(ref);
    void deps.client().settings.patch({ defaultModel: ref }).catch((err) => {
      if (seq !== defaultModelSeq) return;
      deps.onDefaultModelChange(prev);
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "保存默认模型失败", "Failed to save default model"),
      });
    });
  };

  const handleTranslationModelChange = (ref: string) => {
    if (!enabledModelOpts().some((o) => o.value === ref)) return;
    const prev = deps.translationModel();
    const seq = ++translationModelSeq;
    statusNotice.set(null);
    deps.onTranslationModelChange(ref);
    void deps.client().settings.patch({ translationModel: ref }).catch((err) => {
      if (seq !== translationModelSeq) return;
      deps.onTranslationModelChange(prev);
      statusNotice.set({
        tone: "err",
        text: extractErrorMessage(err, "保存文献翻译模型失败", "Failed to save translation model"),
      });
    });
  };

  const handleAuthorize = async (provider: ProviderAuthInfo, options?: AuthorizeProviderOptions) => {
    if (busyProvider() === provider.provider && busyAction() === "authorize") return;
    const client = deps.client();
    const authorizeProvider = client.settings.authorizeProvider;
    if (!authorizeProvider) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持直接授权该供应商。" : "Provider authorization is unavailable in this host.",
      });
      return;
    }
    if (provider.authKind === "oauth") {
      expandProvider(provider.provider);
    }
    const seq = oauth.begin(provider, options);
    busyProvider.set(provider.provider);
    busyAction.set("authorize");
    statusNotice.set(null);
    try {
      const result = options
        ? await authorizeProvider.call(client.settings, provider.provider, provider.authKind, options)
        : await authorizeProvider.call(client.settings, provider.provider, provider.authKind);
      if (!oauth.isCurrent(seq)) return;
      if (result && "ok" in result && result.ok === false) {
        statusNotice.set({
          tone: "err",
          text: formatAuthErrorMessage(result.message, "供应商授权未完成", "Provider authorization failed"),
        });
        return;
      }
      const [refreshedProviders, refreshedModels] = await Promise.all([
        client.settings.listProviders(),
        client.settings.listModels(),
      ]);
      if (!oauth.isCurrent(seq)) return;
      deps.onProvidersChange(refreshedProviders);
      deps.onModelsChange(refreshedModels);
      deps.onAuthChanged?.(refreshedProviders, "login");
      expandProvider(provider.provider);
      statusNotice.set({
        tone: "ok",
        text: settingsT("providerLoggedIn", { provider: providerTitle(provider.provider, provider.label) }),
      });
    } catch (err) {
      if (!oauth.isCurrent(seq)) return;
      statusNotice.set({
        tone: "err",
        text: formatAuthErrorMessage(err, "供应商授权未完成", "Provider authorization failed"),
      });
    } finally {
      if (oauth.isCurrent(seq)) {
        oauth.reset();
        busyProvider.set(null);
        busyAction.set(null);
      }
    }
  };

  const handleConfirmLogout = async () => {
    const target = logoutTarget();
    if (!target) return;
    logoutTarget.set(null);
    const client = deps.client();
    const logoutProvider = client.settings.logoutProvider;
    if (!logoutProvider) {
      statusNotice.set({
        tone: "err",
        text: isZh() ? "当前后台暂不支持登出操作。" : "Provider sign-out is unavailable in this host.",
      });
      return;
    }
    const seq = oauth.bump();
    busyProvider.set(target.provider);
    busyAction.set("logout");
    statusNotice.set(null);
    try {
      const result = await logoutProvider.call(client.settings, target.provider);
      if (!oauth.isCurrent(seq)) return;
      if (result && typeof result === "object" && !Array.isArray(result) && "ok" in result && result.ok === false) {
        const msg = "message" in result ? (result as { message?: unknown }).message : undefined;
        statusNotice.set({
          tone: "err",
          text: formatAuthErrorMessage(msg, "登出供应商失败", "Failed to sign out provider"),
        });
        return;
      }
      const [refreshedProviders, refreshedModels] = await Promise.all([
        client.settings.listProviders(),
        client.settings.listModels(),
      ]);
      if (!oauth.isCurrent(seq)) return;
      deps.onProvidersChange(refreshedProviders);
      deps.onModelsChange(refreshedModels);
      deps.onAuthChanged?.(refreshedProviders, "logout");
      statusNotice.set({
        tone: "ok",
        text: settingsT("providerLoggedOut", { provider: providerTitle(target.provider, target.label) }),
      });
    } catch (err) {
      if (!oauth.isCurrent(seq)) return;
      statusNotice.set({
        tone: "err",
        text: formatAuthErrorMessage(err, "登出供应商失败", "Failed to sign out provider"),
      });
    } finally {
      if (oauth.isCurrent(seq)) {
        busyProvider.set(null);
        busyAction.set(null);
      }
    }
  };

  const handleTestProvider = async (providerId: string) => {
    testingProvider.set(providerId);
    testResult.set(null);
    statusNotice.set(null);
    expandProvider(providerId);
    try {
      const res = await deps.client().settings.testProvider(providerId);
      testResult.set({ provider: providerId, ok: res.ok, latencyMs: res.latencyMs, message: res.message });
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
    expandProvider(providerId);
    try {
      const res = await deps.client().settings.syncUpstreamModels(providerId);
      deps.onModelsChange(res.models);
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
      const next = await deps.client().settings.toggleModelEnabled(modelRef(m), !(m.enabled === true));
      deps.onModelsChange(next);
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
    const configureModel = deps.client().settings.configureModel;
    if (!configureModel) {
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
      const next = await configureModel.call(deps.client().settings, modelRef(m), {
        contextWindow: Math.round(parsed),
        supportsVision: visionDraft(),
      });
      deps.onModelsChange(next);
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

  const handleSwitchOAuthMode = async (manualCallback: boolean) => {
    const active = oauth.inlineAuth();
    if (!active) return;
    const provider = active.provider;
    const cancelSeq = await oauth.cancel();
    if (!oauth.isCurrent(cancelSeq)) return;
    void handleAuthorize(provider, { manualCallback, openBrowser: true });
  };

  return {
    busyProvider,
    busyAction,
    testingProvider,
    testResult,
    syncingProvider,
    syncNotice,
    logoutTarget,
    statusNotice,
    editingModelRef,
    ctxDraft,
    visionDraft,
    savingModel,
    inlineAuth: oauth.inlineAuth,
    promptDraft: oauth.promptDraft,
    promptError: oauth.promptError,
    handleDefaultModelChange,
    handleTranslationModelChange,
    handleAuthorize,
    handleCancelAuth: () => void oauth.cancel(),
    handleSubmitAuthPrompt: (overrideValue?: string) => void oauth.submitPrompt(overrideValue),
    handleSwitchOAuthMode: (manualCallback: boolean) => void handleSwitchOAuthMode(manualCallback),
    handleConfirmLogout,
    handleTestProvider,
    handleSyncUpstream,
    handleToggleModel,
    openModelEditor,
    saveModelConfig,
  };
}

export type ProviderActions = ReturnType<typeof createProviderActions>;
