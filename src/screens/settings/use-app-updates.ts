import { effect, openUrl, signal } from "nsh";
import type { DroneClient, HomebrewUpgradeResult, HotUpdateApplyResult, UpdateChannel, UpdateCheckResult, UpdateProgressEvent, UpdateStatusSnapshot } from "../../client";
import { language } from "../../i18n";
import { buildHotUpdateBanner, buildRestartResultBanner, clearAppliedCheckResult, compareSemver, formatUpdateError, HOT_UPDATE_AUTO_RESTART_DELAY_MS, isOfficialColdReleaseWithoutHotManifest, isShellUpgradeRequired, OFFICIAL_RELEASE_PREFIX, shouldAutoRestartAfterHotUpdate, validateOfficialReleaseUrl, type UpdateBannerCopy } from "./update-helpers";
import { buildHomebrewOutcomeBanner, formatVersionTag, isHomebrewUpgradeVerified, resolveHomebrewInstalledVersion, resolveTargetClientVersion } from "./update-summary-model";

export type UpdateActionKind = "check" | "hot" | "brew" | "channel" | "restart" | null;
export type UpdateBannerState = UpdateBannerCopy;

/** Stateful controller for AppUpdatesCard (keeps view component concise and < 400 lines). */
export function useAppUpdatesController(props: {
  readonly client: DroneClient;
  readonly connected: boolean;
}) {
  const isZh = () => language() === "zh";
  const status = signal<UpdateStatusSnapshot | null>(null);
  const checkResult = signal<UpdateCheckResult | null>(null);
  const progress = signal<UpdateProgressEvent | null>(null);
  const hotResult = signal<HotUpdateApplyResult | null>(null);
  const brewResult = signal<HomebrewUpgradeResult | null>(null);
  const loading = signal(false);
  const statusLoadFailed = signal(false);
  const action = signal<UpdateActionKind>(null);
  const banner = signal<UpdateBannerState | null>(null);
  let generation = 0;
  let statusSeq = 0;
  let initialized = false;
  let restartingGen: number | null = null;
  let autoRestartTimer: ReturnType<typeof setTimeout> | null = null;
  const clearAutoRestartTimer = () => {
    if (autoRestartTimer !== null) {
      clearTimeout(autoRestartTimer);
      autoRestartTimer = null;
    }
  };

  const loadStatus = (client: DroneClient, seq: number) => {
    if (!client.updates) return;
    const reqSeq = ++statusSeq;
    loading.set(true);
    statusLoadFailed.set(false);
    void client.updates
      .status()
      .then((snap) => {
        if (seq !== generation || reqSeq !== statusSeq) return;
        status.set(snap);
        checkResult.set(snap.lastResult ?? null);
      })
      .catch((err) => {
        if (seq === generation && reqSeq === statusSeq) {
          statusLoadFailed.set(true);
          banner.set({
            tone: "err",
            title: formatUpdateError(err, "读取版本与更新状态失败", "Failed to read update status", isZh()),
          });
        }
      })
      .finally(() => {
        if (seq === generation && reqSeq === statusSeq) loading.set(false);
      });
  };

  effect(() => {
    const client = props.client;
    const connected = props.connected;
    const seq = ++generation;
    statusSeq++;
    const shouldReset = initialized;
    initialized = true;
    queueMicrotask(() => {
      if (seq !== generation) return;
      if (shouldReset) {
        clearAutoRestartTimer();
        loading.set(false);
        statusLoadFailed.set(false);
        action.set(null);
        status.set(null);
        checkResult.set(null);
        progress.set(null);
        hotResult.set(null);
        brewResult.set(null);
        banner.set(null);
      }
      if (!connected || !client.updates || action() !== null) return;
      loadStatus(client, seq);
    });
    return () => {
      clearAutoRestartTimer();
      generation++;
      statusSeq++;
    };
  });

  effect(() => {
    const client = props.client;
    if (!props.connected || !client.events?.subscribe) return;
    return client.events.subscribe((event) => {
      if (event.type === "update_progress") progress.set(event);
    });
  });

  const reloadStatus = () => {
    if (!props.connected || !props.client.updates || loading() || action() !== null) return;
    banner.set(null);
    loadStatus(props.client, generation);
  };

  const handleCheck = async (skipBusyGuard = false) => {
    if (!props.connected || !props.client.updates || (!skipBusyGuard && (action() !== null || loading()))) return;
    const seq = generation;
    statusSeq++;
    action.set("check");
    banner.set(null);
    progress.set(null);
    try {
      if (status() === null) {
        try {
          const snap = await props.client.updates.status();
          if (seq !== generation) return;
          status.set(snap);
          statusLoadFailed.set(false);
        } catch {
          // Continue to check() so callers still get concrete error or update info.
        }
      }
      const res = await props.client.updates.check();
      if (seq !== generation) return;
      checkResult.set(res);
      status.update((prev) =>
        prev
          ? {
              ...prev,
              currentVersion: res.currentVersion,
              channel: res.channel ?? prev.channel,
              lastCheckedAt: res.checkedAt,
              lastResult: res,
            }
          : prev,
      );
      if (!res.updateAvailable) {
        if (res.reason?.trim()) {
          banner.set({
            tone: "warn",
            title: formatUpdateError(res.reason, "检查更新受限", "Update check warning", isZh()),
          });
        } else {
          banner.set({
            tone: "ok",
            title: isZh()
              ? `当前已是最新版本 ${formatVersionTag(res.currentVersion)}`
              : `Already up to date (${formatVersionTag(res.currentVersion)})`,
          });
        }
      }
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "检查更新失败", "Failed to check for updates", isZh()),
        });
      }
    } finally {
      if (seq === generation) action.set(null);
    }
  };

  const handleSetChannel = async (next: UpdateChannel) => {
    if (!props.connected || !props.client.updates || action() !== null || loading()) return;
    const seq = generation;
    statusSeq++;
    action.set("channel");
    banner.set(null);
    try {
      const snap = await props.client.updates.setUpdateChannel(next);
      if (seq !== generation) return;
      status.set(snap);
      statusLoadFailed.set(false);
      checkResult.set(null);
      await handleCheck(true);
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "切换更新通道失败", "Failed to switch update channel", isZh()),
        });
      }
    } finally {
      if (seq === generation && action() === "channel") action.set(null);
    }
  };

  const runRestartApp = async (fromAutoRestart: boolean) => {
    const seq = generation;
    const wrongState = fromAutoRestart ? action() !== "restart" : action() !== null;
    if (!props.connected || !props.client.updates || restartingGen === seq || wrongState) return;
    clearAutoRestartTimer();
    restartingGen = seq;
    action.set("restart");
    if (!fromAutoRestart) banner.set(null);
    try {
      const res = await props.client.updates.restartApp();
      if (seq !== generation) return;
      banner.set(buildRestartResultBanner(res, isZh()));
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "重启应用失败", "Failed to restart Drone", isZh()),
        });
      }
    } finally {
      if (restartingGen === seq) restartingGen = null;
      if (seq === generation) action.set(null);
    }
  };
  const handleRestartApp = () => runRestartApp(false);

  const handleApplyHotUpdate = async () => {
    if (!props.connected || !props.client.updates || action() !== null || !canHotUpdate() || !checkResult()?.verified) return;
    clearAutoRestartTimer();
    const seq = generation;
    statusSeq++;
    action.set("hot");
    banner.set(null);
    progress.set(null);
    hotResult.set(null);
    try {
      const res = await props.client.updates.applyHotUpdate();
      if (seq !== generation) return;
      hotResult.set(res);
      if (res.status) {
        status.set(res.status);
        checkResult.set(res.ok ? clearAppliedCheckResult(res.status.lastResult, res.activeVersion) : res.status.lastResult);
      } else {
        status.update((prev) =>
          prev
            ? { ...prev, currentVersion: res.activeVersion, activeSlot: res.activeSlot, highWaterSeq: res.highWaterSeq, restartRecommended: res.restartRecommended }
            : prev,
        );
        if (res.ok) checkResult.update((prev) => clearAppliedCheckResult(prev, res.activeVersion));
      }
      const autoRestart = shouldAutoRestartAfterHotUpdate(res);
      banner.set(buildHotUpdateBanner(res, isZh(), autoRestart));
      if (autoRestart) {
        action.set("restart");
        autoRestartTimer = setTimeout(() => {
          autoRestartTimer = null;
          if (seq !== generation || !props.connected || !props.client.updates) {
            if (seq === generation && action() === "restart") action.set(null);
            return;
          }
          void runRestartApp(true);
        }, HOT_UPDATE_AUTO_RESTART_DELAY_MS);
      }
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "执行签名热更新失败", "Failed to apply signed hot update", isZh()),
        });
      }
    } finally {
      if (seq === generation && action() === "hot") action.set(null);
    }
  };

  const handleUpgradeHomebrew = async () => {
    if (!props.connected || !props.client.updates || action() !== null) return;
    const seq = generation;
    statusSeq++;
    action.set("brew");
    banner.set(null);
    progress.set(null);
    brewResult.set(null);
    try {
      const expectedTarget = resolveTargetClientVersion(checkResult());
      const res = await props.client.updates.upgradeHomebrew();
      if (seq !== generation) return;
      brewResult.set(res);
      const actuallyUpgraded = isHomebrewUpgradeVerified(res, expectedTarget);
      const installed = resolveHomebrewInstalledVersion(res);
      if (res.status) {
        const needsRestart = actuallyUpgraded && Boolean(installed && (compareSemver(installed, res.status.shellVersion) ?? 0) > 0);
        status.set(needsRestart ? { ...res.status, restartRecommended: true } : res.status);
        if (actuallyUpgraded) {
          const cleared = clearAppliedCheckResult(res.status.lastResult ?? checkResult(), installed ?? res.status.currentVersion);
          checkResult.set(cleared ? { ...cleared, minShellVersion: null } : null);
        } else {
          checkResult.set(checkResult() ?? res.status.lastResult);
        }
      } else if (actuallyUpgraded && installed) {
        const cleared = clearAppliedCheckResult(checkResult(), installed);
        checkResult.set(cleared ? { ...cleared, minShellVersion: null } : null);
      }
      banner.set(buildHomebrewOutcomeBanner(res, expectedTarget, isZh()));
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "Homebrew 升级失败", "Homebrew upgrade failed", isZh()),
        });
      }
    } finally {
      if (seq === generation) action.set(null);
    }
  };

  const openOfficialUrl = (raw: string | null | undefined, labelZh: string, labelEn: string) => {
    const candidate = raw == null || raw === "" ? OFFICIAL_RELEASE_PREFIX : raw;
    const safe = validateOfficialReleaseUrl(candidate);
    if (!safe) {
      banner.set({
        tone: "err",
        title: isZh() ? `已拦截非官方${labelZh}链接` : `Blocked non-official ${labelEn} link`,
        detail: isZh()
          ? `出于安全考虑，请前往官方发布页手动下载：${OFFICIAL_RELEASE_PREFIX}`
          : `For safety, please open the official releases page: ${OFFICIAL_RELEASE_PREFIX}`,
      });
      return;
    }
    const seq = generation;
    void Promise.resolve()
      .then(() => openUrl(safe))
      .then((res) => {
        if (seq === generation && res && res.opened === false) {
          banner.set({
            tone: "warn",
            title: isZh() ? `未能自动打开${labelZh}页面，请手动访问官方链接` : `Could not open ${labelEn} automatically; visit the official link`,
            detail: safe,
          });
        }
      })
      .catch((err) => {
        if (seq !== generation) return;
        banner.set({
          tone: "err",
          title: formatUpdateError(err, `无法打开${labelZh}页面`, `Could not open ${labelEn} page`, isZh()),
          detail: safe,
        });
      });
  };

  const busy = () => action() !== null;
  const shellUpgradeNeeded = () => isShellUpgradeRequired(checkResult(), status()?.shellVersion ?? checkResult()?.currentVersion);
  const coldUpgradeAvailable = () => {
    const res = checkResult();
    if (!res) return false;
    return (
      shellUpgradeNeeded() ||
      Boolean(
        res.updateAvailable &&
          !res.hotUpdateAvailable &&
          (res.verified || isOfficialColdReleaseWithoutHotManifest(res)),
      )
    );
  };
  const canHotUpdate = () => Boolean(checkResult()?.hotUpdateAvailable) && !shellUpgradeNeeded();
  const showBrewBtn = () => Boolean(status()?.installMethod === "homebrew-cask" || status()?.homebrewAvailable);
  const showDownloadBtn = () => !showBrewBtn() && coldUpgradeAvailable();
  const showReleaseBtn = () => coldUpgradeAvailable() && (showDownloadBtn() || Boolean(checkResult()?.releaseUrl));
  const checkWarning = () => Boolean(checkResult() && !checkResult()!.updateAvailable && checkResult()!.reason?.trim());

  return {
    isZh,
    status,
    checkResult,
    progress,
    hotResult,
    brewResult,
    loading,
    statusLoadFailed,
    action,
    banner,
    busy,
    shellUpgradeNeeded,
    coldUpgradeAvailable,
    canHotUpdate,
    showBrewBtn,
    showDownloadBtn,
    showReleaseBtn,
    checkWarning,
    reloadStatus,
    handleCheck,
    handleSetChannel,
    handleRestartApp,
    handleApplyHotUpdate,
    handleUpgradeHomebrew,
    openOfficialUrl,
  };
}
