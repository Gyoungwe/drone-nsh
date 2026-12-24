import type { HomebrewUpgradeResult, UpdateChannel, UpdateCheckResult, UpdateStatusSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { compareSemver, formatUpdateError, type UpdateBannerCopy } from "./update-helpers";
import type { UpdateActionKind } from "./use-app-updates";

export function formatVersionTag(version: string | null | undefined): string {
  const trimmed = version?.trim();
  if (!trimmed) return "--";
  return trimmed.startsWith("v") ? trimmed : `v${trimmed}`;
}

/** Concise human-friendly last checked timestamp ("刚刚检查" / "10:05 检查"). */
export function formatConciseCheckedAt(iso: string | null | undefined, isZh: boolean, nowMs = Date.now()): string {
  if (!iso) return isZh ? "尚未检查" : "Never checked";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const diffMs = nowMs - d.getTime();
  if (diffMs >= 0 && diffMs < 60_000) return isZh ? "刚刚检查" : "Checked just now";
  const pad = (n: number) => String(n).padStart(2, "0");
  const hhmm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date(nowMs);
  const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
  if (sameDay) return isZh ? `${hhmm} 检查` : `Checked ${hhmm}`;
  return isZh ? `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm} 检查` : `Checked ${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hhmm}`;
}

/** Target client version for cold/shell upgrades (preferring the newer of latestVersion & minShellVersion). */
export function resolveTargetClientVersion(res: UpdateCheckResult | null): string | null {
  if (!res) return null;
  const latest = res.latestVersion?.trim() || null;
  const minShell = res.minShellVersion?.trim() || null;
  if (latest && minShell) {
    const cmp = compareSemver(latest, minShell);
    if (cmp !== null) return cmp >= 0 ? latest : minShell;
  }
  return minShell || latest;
}

/** One-sentence human explanation displayed beneath the channel segmented control. */
export function getChannelDescription(channel: UpdateChannel, isZh: boolean): string {
  if (channel === "rolling") {
    return isZh
      ? "自动跟随主干热更，界面与核心修复即时生效，大版本时提示升级客户端。"
      : "Follow main with instant UI and core hotfixes; prompts for a client upgrade on major releases.";
  }
  return isZh ? "仅在正式发版时提醒更新，适合追求稳定环境。" : "Notify only on official releases — best for a stable environment.";
}

export interface UpdatesStatusBadgeModel {
  readonly tone: StatusTone;
  readonly label: string;
}

export function resolveUpdatesStatusBadge(input: {
  readonly action: UpdateActionKind;
  readonly status: UpdateStatusSnapshot | null;
  readonly checkResult: UpdateCheckResult | null;
  readonly shellUpgradeNeeded: boolean;
  readonly coldUpgradeAvailable: boolean;
  readonly canHotUpdate: boolean;
  readonly checkWarning: boolean;
  readonly isZh: boolean;
}): UpdatesStatusBadgeModel {
  const { action, status, checkResult, shellUpgradeNeeded, coldUpgradeAvailable, canHotUpdate, checkWarning, isZh } = input;
  if (action === "check" || action === "channel") return { tone: "working", label: isZh ? "检查中" : "Checking" };
  if (action === "hot") return { tone: "working", label: isZh ? "热更新中" : "Updating" };
  if (action === "brew") return { tone: "working", label: isZh ? "升级中" : "Upgrading" };
  if (action === "restart") return { tone: "working", label: isZh ? "正在重启" : "Restarting" };
  if (shellUpgradeNeeded || coldUpgradeAvailable) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return { tone: "warn", label: isZh ? `需升级客户端至 ${target}` : `Upgrade client to ${target}` };
  }
  if (canHotUpdate) {
    if (checkResult && !checkResult.verified) return { tone: "warn", label: isZh ? "签名未通过" : "Unverified" };
    return { tone: "warn", label: isZh ? "有热更新" : "Hot update available" };
  }
  if (checkResult?.updateAvailable && !checkResult.verified) return { tone: "warn", label: isZh ? "签名未通过" : "Unverified" };
  if (status?.restartRecommended) return { tone: "warn", label: isZh ? "待重启生效" : "Restart to apply" };
  if (checkWarning) return { tone: "warn", label: isZh ? "检查受限" : "Check warning" };
  return { tone: "ok", label: isZh ? "已是最新" : "Up to date" };
}

export interface PrimaryCtaModel {
  readonly kind: "restart" | "brew" | "download" | "hot" | "idle";
  readonly testID: string;
  readonly label: string;
  readonly variant: "primary" | "secondary";
  readonly disabled: boolean;
  readonly busy: boolean;
}

export function resolvePrimaryCta(input: {
  readonly connected: boolean;
  readonly busy: boolean;
  readonly action: UpdateActionKind;
  readonly status: UpdateStatusSnapshot | null;
  readonly checkResult: UpdateCheckResult | null;
  readonly shellUpgradeNeeded: boolean;
  readonly coldUpgradeAvailable: boolean;
  readonly canHotUpdate: boolean;
  readonly showBrewBtn: boolean;
  readonly isZh: boolean;
}): PrimaryCtaModel {
  const { connected, busy, action, status, checkResult, shellUpgradeNeeded, coldUpgradeAvailable, canHotUpdate, showBrewBtn, isZh } = input;
  if (status?.restartRecommended || action === "restart") {
    return {
      kind: "restart",
      testID: "updates-restart-btn",
      label: action === "restart" ? (isZh ? "正在重启…" : "Restarting…") : (isZh ? "立即重启生效" : "Restart to Apply"),
      variant: "primary",
      disabled: !connected || busy,
      busy: action === "restart",
    };
  }
  if (shellUpgradeNeeded || coldUpgradeAvailable) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return showBrewBtn
      ? { kind: "brew", testID: "updates-upgrade-brew-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: !connected || busy, busy: action === "brew" }
      : { kind: "download", testID: "updates-download-shell-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: busy, busy: false };
  }
  if (canHotUpdate) {
    return { kind: "hot", testID: "updates-apply-hot-btn", label: isZh ? "一键热更新" : "One-Click Hot Update", variant: "primary", disabled: !connected || busy || !checkResult?.verified, busy: action === "hot" };
  }
  return { kind: "idle", testID: "updates-primary-idle-btn", label: isZh ? "已是最新版本" : "Up to Date", variant: "secondary", disabled: true, busy: false };
}

/** Detects Homebrew non-upgrade / stale-Tap conditions so we NEVER show a fake green success banner. */
export function isHomebrewTapNotSynced(res: HomebrewUpgradeResult, expectedTargetVersion: string | null | undefined): boolean {
  const installed = res.status?.shellVersion || res.status?.currentVersion;
  const cmp = expectedTargetVersion ? compareSemver(installed, expectedTargetVersion) : null;
  if (cmp !== null && cmp < 0) return true;
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}\n${res.reason ?? ""}`;
  return /not upgrading|already installed|tap.*not.*sync|尚未同步/i.test(combined) && (!res.ok || (cmp !== null && cmp < 0));
}

export function buildHomebrewOutcomeBanner(res: HomebrewUpgradeResult, expectedTargetVersion: string | null | undefined, isZh: boolean): UpdateBannerCopy {
  const target = expectedTargetVersion ? formatVersionTag(expectedTargetVersion) : null;
  const installed = formatVersionTag(res.status?.shellVersion || res.status?.currentVersion);
  const tapNotSynced = isHomebrewTapNotSynced(res, expectedTargetVersion);
  if (res.ok && !tapNotSynced) {
    return { tone: "ok", title: isZh ? `Homebrew 升级完成（${installed}）` : `Homebrew upgrade complete (${installed})` };
  }
  if (tapNotSynced) {
    return {
      tone: "warn",
      title: target
        ? isZh ? `Homebrew Tap 尚未同步到 ${target}，可稍后重试或直接下载安装包` : `Homebrew Tap has not synced to ${target} yet. Retry later or download the installer.`
        : isZh ? "Homebrew 尚未检测到新版本，可稍后重试或直接下载安装包" : "Homebrew has not detected the new version yet. Retry later or download the installer.",
      detail: isZh ? `当前已安装版本仍为 ${installed}，可点击右侧按钮前往官方发布页下载安装包。` : `Installed version is still ${installed}. Use the button to download directly from Releases.`,
      showDownloadFallback: true,
    };
  }
  return {
    tone: "warn",
    title: res.reason ? formatUpdateError(res.reason, "Homebrew 升级未完成", "Homebrew upgrade did not complete", isZh) : isZh ? `Homebrew 升级未完成（退出码 ${res.exitCode}）` : `Homebrew upgrade did not complete (exit ${res.exitCode})`,
    detail: isZh ? "可展开下方「技术详情」查看命令输出，或直接前往发布页下载安装包。" : "Expand Technical Details below for command output, or download the installer directly.",
    showDownloadFallback: true,
  };
}
