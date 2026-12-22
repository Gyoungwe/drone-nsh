import { effect, openUrl, signal } from "nsh";
import type {
  DroneClient,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  UpdateChannel,
  UpdateCheckResult,
  UpdateProgressEvent,
  UpdateStatusSnapshot,
} from "../../client";
import { language } from "../../i18n";
import {
  formatUpdateError,
  isShellUpgradeRequired,
  OFFICIAL_RELEASE_PREFIX,
  validateOfficialReleaseUrl,
} from "./update-helpers";
import { formatUpdateVersion } from "./UpdateChannelToggle";

export type UpdateActionKind = "check" | "hot" | "brew" | "channel" | "restart" | null;
export type UpdateBannerState = {
  tone: "ok" | "warn" | "err" | "info";
  title: string;
  detail?: string;
};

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
  let initialized = false;

  const loadStatus = (client: DroneClient, seq: number) => {
    if (!client.updates) return;
    loading.set(true);
    statusLoadFailed.set(false);
    void client.updates
      .status()
      .then((snap) => {
        if (seq !== generation) return;
        status.set(snap);
        if (snap.lastResult) checkResult.set(snap.lastResult);
      })
      .catch((err) => {
        if (seq === generation) {
          statusLoadFailed.set(true);
          banner.set({
            tone: "err",
            title: formatUpdateError(err, "读取版本与更新状态失败", "Failed to read update status", isZh()),
          });
        }
      })
      .finally(() => {
        if (seq === generation) loading.set(false);
      });
  };

  effect(() => {
    const client = props.client;
    const connected = props.connected;
    const seq = ++generation;
    const shouldReset = initialized;
    initialized = true;
    queueMicrotask(() => {
      if (seq !== generation) return;
      if (shouldReset) {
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
      if (!connected || !client.updates) return;
      loadStatus(client, seq);
    });
    return () => {
      generation++;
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
    if (!props.connected || !props.client.updates || loading()) return;
    banner.set(null);
    loadStatus(props.client, generation);
  };

  const handleCheck = async (skipBusyGuard = false) => {
    if (!props.client.updates || (!skipBusyGuard && action() !== null)) return;
    const seq = generation;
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
              ? `当前已是最新版本 ${formatUpdateVersion(res.currentVersion)}`
              : `Already up to date (${formatUpdateVersion(res.currentVersion)})`,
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
    if (!props.client.updates || action() !== null) return;
    const seq = generation;
    action.set("channel");
    banner.set(null);
    try {
      const snap = await props.client.updates.setUpdateChannel(next);
      if (seq !== generation) return;
      status.set(snap);
      checkResult.set(null);
      await handleCheck(true);
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "切换更新通道失败", "Failed to switch update channel", isZh()),
        });
        action.set(null);
      }
    }
  };

  const handleRestartApp = async () => {
    if (!props.client.updates || action() !== null) return;
    const seq = generation;
    action.set("restart");
    banner.set(null);
    try {
      const res = await props.client.updates.restartApp();
      if (seq !== generation) return;
      banner.set(
        res.ok
          ? { tone: "ok", title: isZh() ? "正在重启 Drone…" : "Restarting Drone...", detail: res.message || undefined }
          : {
              tone: "warn",
              title:
                res.message ||
                (isZh() ? "当前环境不支持自动重启，请手动重启应用生效。" : "Automatic restart is unavailable; please restart Drone manually."),
              detail: res.reason,
            },
      );
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "重启应用失败", "Failed to restart Drone", isZh()),
        });
      }
    } finally {
      if (seq === generation) action.set(null);
    }
  };

  const handleApplyHotUpdate = async () => {
    if (!props.client.updates || action() !== null) return;
    const seq = generation;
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
        const rawLast = res.status.lastResult;
        checkResult.set(
          res.ok && rawLast
            ? { ...rawLast, currentVersion: res.activeVersion, updateAvailable: false, hotUpdateAvailable: false }
            : rawLast,
        );
      } else {
        status.update((prev) =>
          prev
            ? { ...prev, currentVersion: res.activeVersion, activeSlot: res.activeSlot, highWaterSeq: res.highWaterSeq, restartRecommended: res.restartRecommended }
            : prev,
        );
        if (res.ok) {
          checkResult.update((prev) =>
            prev ? { ...prev, currentVersion: res.activeVersion, updateAvailable: false, hotUpdateAvailable: false } : prev,
          );
        }
      }
      if (!res.ok) {
        banner.set({
          tone: "err",
          title: formatUpdateError(res.reason, "签名热更新未能完成", "Signed hot update did not complete", isZh()),
        });
      } else if (res.uiSkippedReason?.trim()) {
        banner.set({
          tone: "warn",
          title: isZh()
            ? "后端已更新，界面包因占用暂跳过，请重启后复查"
            : "Backend updated; UI bundle was skipped while in use. Restart to retry.",
          detail: res.uiSkippedReason.trim(),
        });
      } else {
        banner.set({
          tone: "ok",
          title: isZh()
            ? `热更新已切换至 ${formatUpdateVersion(res.activeVersion)}`
            : `Hot update switched to ${formatUpdateVersion(res.activeVersion)}`,
          detail: res.restartRecommended
            ? isZh() ? "重启应用后将完整启用新版本资源。" : "Restart the app to complete loading the updated bundle."
            : undefined,
        });
      }
    } catch (err) {
      if (seq === generation) {
        banner.set({
          tone: "err",
          title: formatUpdateError(err, "执行签名热更新失败", "Failed to apply signed hot update", isZh()),
        });
      }
    } finally {
      if (seq === generation) action.set(null);
    }
  };

  const handleUpgradeHomebrew = async () => {
    if (!props.client.updates || action() !== null) return;
    const seq = generation;
    action.set("brew");
    banner.set(null);
    progress.set(null);
    brewResult.set(null);
    try {
      const res = await props.client.updates.upgradeHomebrew();
      if (seq !== generation) return;
      brewResult.set(res);
      if (res.status) {
        status.set(res.status);
        checkResult.set(res.status.lastResult);
      }
      banner.set(
        res.ok
          ? {
              tone: "ok",
              title: isZh()
                ? `Homebrew 升级完成（${formatUpdateVersion(res.status?.currentVersion)}）`
                : `Homebrew upgrade complete (${formatUpdateVersion(res.status?.currentVersion)})`,
            }
          : {
              tone: "err",
              title: res.reason
                ? formatUpdateError(res.reason, "Homebrew 升级失败", "Homebrew upgrade failed", isZh())
                : isZh() ? `Homebrew 升级失败（退出码 ${res.exitCode}）` : `Homebrew upgrade failed (exit ${res.exitCode})`,
            },
      );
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
    const candidate = raw?.trim() ? raw.trim() : OFFICIAL_RELEASE_PREFIX;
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
    void Promise.resolve(openUrl(safe)).catch((err) => {
      banner.set({
        tone: "err",
        title: formatUpdateError(err, `无法打开${labelZh}页面`, `Could not open ${labelEn} page`, isZh()),
        detail: safe,
      });
    });
  };

  const busy = () => action() !== null;
  const shellUpgradeNeeded = () => isShellUpgradeRequired(checkResult(), status()?.shellVersion);
  const coldUpgradeAvailable = () =>
    shellUpgradeNeeded() || Boolean(checkResult()?.updateAvailable && !checkResult()?.hotUpdateAvailable && checkResult()?.verified !== false);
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
