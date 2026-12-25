import { effect, openUrl, signal } from "nsh";
import {
  bindGlobalUpdatesClient, getGlobalUpdatesGeneration, setGlobalUpdateAction, useGlobalUpdates,
} from "../../app/use-global-updates";
import type { DroneClient, UpdateChannel, UpdatePreferencesPatch } from "../../client";
import { language } from "../../i18n";
import {
  buildHotUpdateBanner, buildRestartResultBanner, formatUpdateError,
  HOT_UPDATE_AUTO_RESTART_DELAY_MS, OFFICIAL_RELEASE_PREFIX,
  shouldAutoRestartAfterHotUpdate, validateOfficialReleaseUrl, type UpdateBannerCopy,
} from "./update-helpers";
import { buildHomebrewOutcomeBanner, formatVersionTag, resolveTargetClientVersion } from "./update-summary-model";

export type UpdateActionKind = "check" | "hot" | "brew" | "channel" | "restart" | null;
export type UpdateBannerState = UpdateBannerCopy;

/** Lightweight settings view adapter backed by the single global updates store. */
export function useAppUpdatesController(props: { readonly client: DroneClient; readonly connected: boolean }) {
  const u = useGlobalUpdates();
  const isZh = () => language() === "zh";
  const localBanner = signal<UpdateBannerState | null>(null);
  let hasBound = false;
  let prevConnected = false;
  let lastClient: DroneClient | null = null;
  let mounted = true;
  let autoRestartTimer: ReturnType<typeof setTimeout> | null = null;

  const clearAutoRestartTimer = (resetRestartAction = false) => {
    if (autoRestartTimer !== null) {
      clearTimeout(autoRestartTimer);
      autoRestartTimer = null;
      if (resetRestartAction && u.action() === "restart") setGlobalUpdateAction(null);
    }
  };

  effect(() => {
    const client = props.client;
    const connected = props.connected;
    const forceRefresh = hasBound && connected && prevConnected && client === lastClient;
    hasBound = true;
    prevConnected = connected;
    lastClient = client;
    mounted = true;
    if (forceRefresh) queueMicrotask(() => { if (mounted) localBanner.set(null); });
    const unbind = bindGlobalUpdatesClient(client, connected, { forceRefresh });
    return () => {
      mounted = false;
      clearAutoRestartTimer(true);
      unbind();
    };
  });

  const action = (): UpdateActionKind => {
    const a = u.action();
    return a === "check" || a === "hot" || a === "brew" || a === "channel" || a === "restart" ? a : null;
  };

  const banner = (): UpdateBannerState | null => {
    const b = localBanner();
    if (b) return b;
    const err = u.error();
    return err ? { tone: "err", title: err } : null;
  };

  const reloadStatus = () => { localBanner.set(null); u.reloadStatus(); };

  const handleCheck = async () => {
    localBanner.set(null);
    const res = await u.checkNow();
    if (!res) return;
    if (!res.updateAvailable) {
      localBanner.set(
        res.reason?.trim()
          ? { tone: "warn", title: formatUpdateError(res.reason, "检查更新受限", "Update check warning", isZh()) }
          : { tone: "ok", title: isZh() ? `当前已是最新版本 ${formatVersionTag(res.currentVersion)}` : `Already up to date (${formatVersionTag(res.currentVersion)})` },
      );
    }
  };

  const handleSetChannel = async (next: UpdateChannel) => { localBanner.set(null); await u.setChannel(next); };
  const handleSetPreferences = async (patch: UpdatePreferencesPatch) => { localBanner.set(null); await u.setPreferences(patch); };

  const runRestart = async (fromAuto: boolean) => {
    clearAutoRestartTimer();
    if (!fromAuto) localBanner.set(null);
    const res = await u.restartApp(fromAuto);
    if (res) localBanner.set(buildRestartResultBanner(res, isZh()));
    else if (u.error()) localBanner.set(null);
  };

  const handleApplyHotUpdate = async () => {
    clearAutoRestartTimer();
    localBanner.set(null);
    const seq = getGlobalUpdatesGeneration();
    const res = await u.applyHotUpdate();
    if (!res || !mounted || seq !== getGlobalUpdatesGeneration()) return;
    const autoRestart = shouldAutoRestartAfterHotUpdate(res);
    localBanner.set(buildHotUpdateBanner(res, isZh(), autoRestart));
    if (autoRestart) {
      setGlobalUpdateAction("restart");
      autoRestartTimer = setTimeout(() => {
        autoRestartTimer = null;
        if (!mounted || seq !== getGlobalUpdatesGeneration() || !props.connected || !props.client.updates) {
          if (seq === getGlobalUpdatesGeneration() && u.action() === "restart") setGlobalUpdateAction(null);
          return;
        }
        void runRestart(true);
      }, HOT_UPDATE_AUTO_RESTART_DELAY_MS);
    }
  };

  const handleUpgradeHomebrew = async () => {
    localBanner.set(null);
    const expectedTarget = resolveTargetClientVersion(u.checkResult());
    const res = await u.upgradeHomebrew();
    if (res) localBanner.set(buildHomebrewOutcomeBanner(res, expectedTarget, isZh()));
  };

  const openOfficialUrl = (raw: string | null | undefined, labelZh: string, labelEn: string) => {
    const safe = validateOfficialReleaseUrl(raw == null || raw === "" ? OFFICIAL_RELEASE_PREFIX : raw);
    if (!safe) {
      localBanner.set({
        tone: "err",
        title: isZh() ? `已拦截非官方${labelZh}链接` : `Blocked non-official ${labelEn} link`,
        detail: isZh() ? `出于安全考虑，请前往官方发布页手动下载：${OFFICIAL_RELEASE_PREFIX}` : `For safety, please open the official releases page: ${OFFICIAL_RELEASE_PREFIX}`,
      });
      return;
    }
    const seq = getGlobalUpdatesGeneration();
    void Promise.resolve().then(() => openUrl(safe)).then((res) => {
      if (seq === getGlobalUpdatesGeneration() && res && res.opened === false) {
        localBanner.set({ tone: "warn", title: isZh() ? `未能自动打开${labelZh}页面，请手动访问官方链接` : `Could not open ${labelEn} automatically; visit the official link`, detail: safe });
      }
    }).catch((err) => {
      if (seq === getGlobalUpdatesGeneration()) {
        localBanner.set({ tone: "err", title: formatUpdateError(err, `无法打开${labelZh}页面`, `Could not open ${labelEn} page`, isZh()), detail: safe });
      }
    });
  };

  const busy = () => u.action() !== null;
  const showBrewBtn = () => Boolean(u.snapshot()?.installMethod === "homebrew-cask" || u.snapshot()?.homebrewAvailable);
  const checkWarning = () => Boolean(u.checkResult() && !u.checkResult()!.updateAvailable && u.checkResult()!.reason?.trim());
  const hasUpdateToShow = () => {
    const st = u.stage();
    return st === "ready" || st === "cold-update-available" || st === "available" || Boolean(u.snapshot()?.restartRecommended);
  };

  return {
    isZh, status: u.snapshot, checkResult: u.checkResult, progress: u.progress,
    hotResult: u.hotResult, brewResult: u.brewResult, loading: u.loading,
    statusLoadFailed: u.statusLoadFailed, action, banner, busy,
    preferences: u.preferences, stage: u.stage, hasUpdateToShow, openModal: u.openModal,
    shellUpgradeNeeded: u.shellUpgradeNeeded, coldUpgradeAvailable: u.coldUpgradeAvailable,
    canHotUpdate: u.canHotUpdate, showBrewBtn, checkWarning,
    reloadStatus, handleCheck, handleSetChannel, handleSetPreferences,
    handleRestartApp: () => runRestart(false), handleApplyHotUpdate, handleUpgradeHomebrew, openOfficialUrl,
  };
}
