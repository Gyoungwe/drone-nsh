import type { ModelInfo, StatusBarItem } from "../client";
import { modelRef, resolveModelContextWindow, withContextWindow } from "../client/model-options";
import { language, setLanguage, type Language } from "../i18n";
import type { OpsTabId } from "../screens/ops";
import type { SettingsTabId } from "../screens/settings";
import type { ShellRoute } from "../screens/shell";
import { pathTail } from "../text";
import {
  pickEnabledModelId,
  resolveAccountDisplayName,
  type DroneAppState,
} from "./app-helpers";
import type { AppClientSync } from "./use-app-client-sync";

export function createAppStatusBar(
  state: DroneAppState,
  sync: AppClientSync,
  nav: {
    readonly setRoute: (next: ShellRoute) => void;
    readonly openSquadron: (tab?: OpsTabId) => void;
    readonly openSettings: (tab?: SettingsTabId) => void;
  },
) {
  const activeModelLabel = (): string => {
    const curId = state.selectedModelId();
    const found = state
      .models()
      .find((m) => m.id === curId || `${m.provider}/${m.id}` === curId);
    return found?.label ?? curId;
  };

  const selectModel = (modelId: string) => {
    if (!modelId) {
      state.selectedModelId.set("");
      void state.client().settings.patch({ defaultModel: "" }).catch(() => {});
      return;
    }
    if (!state.models().some((m) => m.enabled && modelRef(m) === modelId)) return;
    state.selectedModelId.set(modelId);
    const configuredWindow = resolveModelContextWindow(state.models(), modelId);
    if (configuredWindow !== undefined && state.contextUsage().maxTokens !== configuredWindow) {
      state.contextUsage.set(withContextWindow(state.contextUsage(), configuredWindow));
    }
    void state.client().settings.patch({ defaultModel: modelId }).catch(() => {});
  };

  const handleModelsChanged = (nextModels: ModelInfo[]) => {
    sync.bumpModelsRefreshSeq();
    state.models.set(nextModels);
    state.squadronRevision.update((n) => n + 1);
    const curId = state.selectedModelId();
    const nextId = pickEnabledModelId(nextModels, curId);
    // Persist the fallback so a reconnect does not restore the unchecked model
    if (nextId !== curId) {
      selectModel(nextId);
    } else {
      const configuredWindow = resolveModelContextWindow(nextModels, nextId);
      if (configuredWindow !== undefined && state.contextUsage().maxTokens !== configuredWindow) {
        state.contextUsage.set(withContextWindow(state.contextUsage(), configuredWindow));
      }
    }
    const sid = state.activeSessionId();
    if (sid) {
      void sync.refreshSessionContext(sid, state.client());
    }
  };

  const applyLanguage = (lang: Language) => {
    setLanguage(lang);
    void state.client().settings.patch({ language: lang }).catch(() => {});
  };

  const toggleLanguage = () => {
    const next: Language = language() === "zh" ? "en" : "zh";
    applyLanguage(next);
  };

  const statusBarItems = (): StatusBarItem[] => {
    const isZh = language() === "zh";
    const proj = state.activeProject();
    const projShort = pathTail(proj?.cwd ?? state.displayCwd(state.activeCwd()));
    const projLabel = proj?.name ?? (projShort || (isZh ? "默认工作区" : "Default workspace"));

    const q = state.accountQuota();
    const resolvedAccount = resolveAccountDisplayName(q, state.loggedInAccountLabel());
    const hasQuotaNumbers =
      q !== null &&
      typeof q.fiveHourRemainingPct === "number" &&
      typeof q.sevenDayRemainingPct === "number";
    const quotaLabel = resolvedAccount
      ? hasQuotaNumbers
        ? isZh
          ? `账号 ${resolvedAccount} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`
          : `${resolvedAccount} · 5h ${q.fiveHourRemainingPct}% · 7d ${q.sevenDayRemainingPct}%`
        : isZh
          ? `账号 ${resolvedAccount}`
          : resolvedAccount
      : isZh
        ? "未登录"
        : "—";

    const allHosts = state.hosts();
    const onlineHosts = allHosts.filter((h) => h.online).length;
    const runningJobs = state.jobs().filter((j) => j.state === "running").length;
    const hpcLabel = isZh
      ? `HPC ${onlineHosts}/${allHosts.length} 在线 · ${runningJobs} 作业运行中`
      : `HPC ${onlineHosts}/${allHosts.length} online · ${runningJobs} running`;

    const fbOn = state.fastBrainEnabled();
    const latency = state.fastBrainLatencyMs() > 0 ? ` · ${state.fastBrainLatencyMs()}ms` : "";
    const fbLabel = state.needsJevKey()
      ? isZh
        ? "任务辅助待设置密钥"
        : "Task assistance needs a key"
      : fbOn
        ? isZh
          ? `任务辅助已开启${latency}`
          : `Task assistance enabled${latency}`
        : isZh
          ? "任务辅助已关闭"
          : "Task assistance disabled";

    return [
      {
        id: "project",
        align: "left",
        label: projLabel,
        detail: projShort ? `(${projShort})` : undefined,
        tone: "neutral",
        onPress: () => nav.setRoute("projects"),
        testID: "statusbar-project",
        maxWidth: 280,
      },
      {
        id: "quota",
        align: "left",
        label: quotaLabel,
        tone: "neutral",
        testID: "statusbar-quota",
        maxWidth: 420,
      },
      {
        id: "compute",
        align: "right",
        label: hpcLabel,
        tone: runningJobs > 0 ? "working" : onlineHosts > 0 ? "ok" : "warn",
        onPress: () => nav.openSquadron("compute"),
        testID: "statusbar-compute",
      },
      {
        id: "fastbrain",
        align: "right",
        label: fbLabel,
        tone: state.needsJevKey() ? "warn" : fbOn ? "ok" : "neutral",
        onPress: () => nav.openSettings("fastbrain"),
        testID: "statusbar-fastbrain",
      },
      {
        id: "language",
        align: "right",
        label: "中 / EN",
        tone: "neutral",
        onPress: toggleLanguage,
        testID: "statusbar-lang",
      },
    ];
  };

  return {
    activeModelLabel,
    selectModel,
    handleModelsChanged,
    applyLanguage,
    toggleLanguage,
    statusBarItems,
  };
}
