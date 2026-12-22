import { batch } from "nsh";
import type {
  AccountQuotaSnapshot,
  ContextUsageSnapshot,
  DroneClient,
  ModelInfo,
} from "../client";
import {
  connectedModels,
  DEFAULT_CONTEXT_WINDOW,
  resolveModelContextWindow,
  withContextWindow,
} from "../client/model-options";
import {
  extractLoggedInAccountLabel,
  pickEnabledModelId,
  type DroneAppState,
} from "./app-helpers";

/**
 * Coordinates model catalog, OAuth account label, and subscription quota refreshes
 * with generation counters so stale RPC responses never overwrite a newer account state.
 */
export function createAuthAndModelSync(
  state: DroneAppState,
  isDisposed: () => boolean,
) {
  let modelsRefreshSeq = 0;
  let accountLabelSeq = 0;
  let quotaRefreshSeq = 0;

  const resolveCurrentContextWindow = (
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): number => resolveModelContextWindow(modelList, modelRefOrId) ?? DEFAULT_CONTEXT_WINDOW;

  const createEmptyContextUsage = (
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): ContextUsageSnapshot => ({
    usedTokens: 0,
    maxTokens: resolveCurrentContextWindow(modelList, modelRefOrId),
    ratio: 0,
  });

  const normalizeAppContextUsage = (
    usage: ContextUsageSnapshot,
    modelList: readonly ModelInfo[] = state.models(),
    modelRefOrId: string = state.selectedModelId(),
  ): ContextUsageSnapshot => {
    if (Number.isFinite(usage.maxTokens) && usage.maxTokens > 0) return usage;
    return withContextWindow(usage, resolveCurrentContextWindow(modelList, modelRefOrId));
  };

  const setAccountQuota = (next: AccountQuotaSnapshot | null) => {
    quotaRefreshSeq += 1;
    state.accountQuota.set(next);
  };

  const setLoggedInAccountLabel = (label: string) => {
    accountLabelSeq += 1;
    state.loggedInAccountLabel.set(label);
  };

  const refreshQuota = async (activeClient: DroneClient, force = false) => {
    const reqSeq = ++quotaRefreshSeq;
    const read = activeClient.statusBar?.quota;
    if (!read) {
      if (!isDisposed() && state.client() === activeClient && reqSeq === quotaRefreshSeq) {
        state.accountQuota.set(null);
      }
      return;
    }
    try {
      const snap = await read.call(activeClient.statusBar, force ? true : undefined);
      if (isDisposed() || state.client() !== activeClient || reqSeq !== quotaRefreshSeq) return;
      state.accountQuota.set(snap);
    } catch {
      if (!isDisposed() && state.client() === activeClient && reqSeq === quotaRefreshSeq) {
        state.accountQuota.set(null);
      }
    }
  };

  const refreshModels = async (activeClient: DroneClient) => {
    const reqModelsSeq = ++modelsRefreshSeq;
    const reqAccountSeq = ++accountLabelSeq;
    try {
      const modelsP = Promise.resolve().then(() => activeClient.settings.listModels()).catch(() => null);
      const providersP = Promise.resolve().then(() => activeClient.settings.listProviders()).catch(() => null);
      const settingsP = Promise.resolve().then(() => activeClient.settings.get()).catch(() => null);

      const providers = await providersP;
      if (isDisposed() || state.client() !== activeClient) return;
      if (providers && reqAccountSeq === accountLabelSeq) {
        const oauthAccount = extractLoggedInAccountLabel(providers);
        const hasOAuth = providers.some((p) => p.connected && p.authKind !== "api-key");
        batch(() => {
          state.loggedInAccountLabel.set(oauthAccount);
          if (!hasOAuth) {
            quotaRefreshSeq += 1;
            state.accountQuota.set(null);
          }
        });
      }

      const [rawModels, settingsSnap] = await Promise.all([modelsP, settingsP]);
      if (
        isDisposed() ||
        state.client() !== activeClient ||
        reqModelsSeq !== modelsRefreshSeq ||
        !rawModels ||
        !providers
      ) {
        return;
      }
      const modelList = connectedModels(rawModels, providers);
      batch(() => {
        state.models.set(modelList);
        const preferred = state.selectedModelId() || settingsSnap?.defaultModel || "";
        const nextModelId = pickEnabledModelId(modelList, preferred);
        state.selectedModelId.set(nextModelId);
        const configuredWindow = resolveModelContextWindow(modelList, nextModelId);
        if (
          configuredWindow !== undefined &&
          state.contextUsage().usedTokens === 0 &&
          !state.contextUsage().breakdown
        ) {
          state.contextUsage.set(withContextWindow(state.contextUsage(), configuredWindow));
        }
      });
    } catch {
      // Keep the last snapshot on transient read errors.
    }
  };

  const handleAuthChanged = (activeClient: DroneClient) => {
    void refreshModels(activeClient);
    void refreshQuota(activeClient, true);
  };

  return {
    createEmptyContextUsage,
    normalizeAppContextUsage,
    setAccountQuota,
    setLoggedInAccountLabel,
    refreshQuota,
    refreshModels,
    handleAuthChanged,
    nextModelsSeq: () => ++modelsRefreshSeq,
    getModelsRefreshSeq: () => modelsRefreshSeq,
    bumpModelsRefreshSeq: () => {
      modelsRefreshSeq += 1;
    },
    nextAccountLabelSeq: () => ++accountLabelSeq,
    getAccountLabelSeq: () => accountLabelSeq,
    nextQuotaSeq: () => ++quotaRefreshSeq,
    getQuotaRefreshSeq: () => quotaRefreshSeq,
  };
}
