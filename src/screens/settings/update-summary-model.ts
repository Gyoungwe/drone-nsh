import type { HomebrewUpgradeResult, UpdateChannel, UpdateCheckResult, UpdateStatusSnapshot } from "../../client";
import type { StatusTone } from "../../primitives";
import { compareSemver, formatUpdateError, isValidForwardUpdate, resolveRunningFloorVersion, type UpdateBannerCopy } from "./update-helpers";
import type { UpdateActionKind } from "./use-app-updates";

export function formatVersionTag(version: string | null | undefined): string {
  const trimmed = version?.trim();
  if (!trimmed) return "--";
  return `v${trimmed.replace(/^v/i, "")}`;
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
    if (compareSemver(latest, latest) !== null) return latest;
    if (compareSemver(minShell, minShell) !== null) return minShell;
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

/** True only when a staged/restart-ready update is strictly forward relative to the running version. */
export function hasValidStagedUpdate(
  status: UpdateStatusSnapshot | null,
  checkResult: UpdateCheckResult | null,
): boolean {
  if (!status) return false;
  const hasStagedSlot = Boolean(status.stagedSlot?.trim());
  const rawStagedVer = status.stagedVersion;
  const stagedVer = rawStagedVer?.trim() || null;
  if (hasStagedSlot && !stagedVer) return false;
  if (rawStagedVer != null && !stagedVer) return false;
  const isRolling = (status.channel ?? checkResult?.channel) === "rolling";
  const runningVer = resolveRunningFloorVersion(status.runningVersion, status.shellVersion, status.currentVersion);
  const runningSeq = status.runningSeq ?? 0;
  if (stagedVer) {
    if (!status.restartRecommended && !hasStagedSlot) return false;
    return isValidForwardUpdate(runningVer, runningSeq, stagedVer, status.stagedSeq ?? 0, isRolling);
  }
  return Boolean(status.restartRecommended);
}

function hasValidColdUpdate(
  status: UpdateStatusSnapshot | null,
  checkResult: UpdateCheckResult | null,
  coldUpgradeAvailable: boolean,
): boolean {
  if (!coldUpgradeAvailable || !checkResult) return false;
  const coldTarget = resolveTargetClientVersion(checkResult);
  const runningVer = resolveRunningFloorVersion(status?.runningVersion, status?.shellVersion, status?.currentVersion, checkResult.currentVersion);
  const isRolling = (status?.channel ?? checkResult.channel) === "rolling";
  return isValidForwardUpdate(runningVer, status?.runningSeq ?? 0, coldTarget, 0, isRolling);
}

function hasValidHotUpdate(
  status: UpdateStatusSnapshot | null,
  checkResult: UpdateCheckResult | null,
  canHotUpdate: boolean,
): boolean {
  if (!canHotUpdate || !checkResult) return false;
  const targetVer = checkResult.latestVersion?.trim();
  if (!targetVer) return false;
  const floorVer = status?.runningVersion?.trim()
    ? resolveRunningFloorVersion(status.runningVersion, status.shellVersion, status.currentVersion, checkResult.currentVersion)
    : resolveRunningFloorVersion(status?.currentVersion, checkResult.currentVersion) ?? status?.shellVersion?.trim() ?? null;
  const isRolling = (status?.channel ?? checkResult.channel) === "rolling";
  return isValidForwardUpdate(floorVer, status?.runningSeq ?? 0, targetVer, checkResult.latestSeq ?? 0, isRolling);
}

/** True when a cold-shell upgrade target strictly supersedes any staged hot update (one-step jump). */
export function isColdUpgradeSupersedingStaged(
  status: UpdateStatusSnapshot | null,
  checkResult: UpdateCheckResult | null,
  coldUpgradeAvailable: boolean,
): boolean {
  if (!hasValidColdUpdate(status, checkResult, coldUpgradeAvailable)) return false;
  if (!hasValidStagedUpdate(status, checkResult)) return true;
  const coldTarget = resolveTargetClientVersion(checkResult);
  const stagedVer = status?.stagedVersion?.trim() || null;
  if (!stagedVer || !coldTarget) return false;
  const cmp = compareSemver(coldTarget, stagedVer);
  return cmp !== null && cmp > 0;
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
  const coldAvail = shellUpgradeNeeded || coldUpgradeAvailable;
  const validStaged = hasValidStagedUpdate(status, checkResult);
  const validCold = hasValidColdUpdate(status, checkResult, coldAvail);
  const validHot = hasValidHotUpdate(status, checkResult, canHotUpdate);
  if (isColdUpgradeSupersedingStaged(status, checkResult, coldAvail)) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return { tone: "warn", label: isZh ? `需升级客户端至 ${target}` : `Upgrade client to ${target}` };
  }
  if (validStaged) return { tone: "warn", label: isZh ? "待重启生效" : "Restart to apply" };
  if (validCold) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return { tone: "warn", label: isZh ? `需升级客户端至 ${target}` : `Upgrade client to ${target}` };
  }
  if (validHot) {
    if (checkResult && !checkResult.verified) return { tone: "warn", label: isZh ? "签名未通过" : "Unverified" };
    return { tone: "warn", label: isZh ? "有热更新" : "Hot update available" };
  }
  if (checkResult?.updateAvailable && !checkResult.verified) return { tone: "warn", label: isZh ? "签名未通过" : "Unverified" };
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
  const coldAvail = shellUpgradeNeeded || coldUpgradeAvailable;
  const validStaged = hasValidStagedUpdate(status, checkResult);
  const validCold = hasValidColdUpdate(status, checkResult, coldAvail);
  const validHot = hasValidHotUpdate(status, checkResult, canHotUpdate);
  if (action === "restart") {
    return {
      kind: "restart",
      testID: "updates-restart-btn",
      label: isZh ? "正在重启…" : "Restarting…",
      variant: "primary",
      disabled: !connected || busy,
      busy: true,
    };
  }
  if (isColdUpgradeSupersedingStaged(status, checkResult, coldAvail)) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return showBrewBtn
      ? { kind: "brew", testID: "updates-upgrade-brew-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: !connected || busy, busy: action === "brew" }
      : { kind: "download", testID: "updates-download-shell-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: busy, busy: false };
  }
  if (validStaged) {
    return {
      kind: "restart",
      testID: "updates-restart-btn",
      label: isZh ? "立即重启生效" : "Restart to Apply",
      variant: "primary",
      disabled: !connected || busy,
      busy: false,
    };
  }
  if (validCold) {
    const target = formatVersionTag(resolveTargetClientVersion(checkResult));
    return showBrewBtn
      ? { kind: "brew", testID: "updates-upgrade-brew-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: !connected || busy, busy: action === "brew" }
      : { kind: "download", testID: "updates-download-shell-btn", label: isZh ? `升级客户端至 ${target}` : `Upgrade Client to ${target}`, variant: "primary", disabled: busy, busy: false };
  }
  if (validHot) {
    return { kind: "hot", testID: "updates-apply-hot-btn", label: isZh ? "一键热更新" : "One-Click Hot Update", variant: "primary", disabled: !connected || busy || !checkResult?.verified, busy: action === "hot" };
  }
  return { kind: "idle", testID: "updates-primary-idle-btn", label: isZh ? "已是最新版本" : "Up to Date", variant: "secondary", disabled: true, busy: false };
}

export type HomebrewUpgradeResultWithMeta = HomebrewUpgradeResult & {
  readonly installedVersion?: string | null;
  readonly targetVersion?: string | null;
  readonly releaseUrl?: string | null;
  readonly tapNotSynced?: boolean;
};

const NOT_UPGRADED_RE = /not upgrading|already installed|tap.*not.*sync|尚未同步/i;

export function getHomebrewReleaseUrl(res: HomebrewUpgradeResult | null | undefined): string | null {
  const url = (res as HomebrewUpgradeResultWithMeta | null | undefined)?.releaseUrl;
  return typeof url === "string" && url.length > 0 ? url : null;
}

export function resolveHomebrewInstalledVersion(res: HomebrewUpgradeResult): string | null {
  const ext = res as HomebrewUpgradeResultWithMeta;
  const fromField = ext.installedVersion?.trim();
  if (fromField) return fromField;
  return res.status?.shellVersion?.trim() || res.status?.currentVersion?.trim() || null;
}

function resolveHomebrewTargetVersion(
  res: HomebrewUpgradeResult,
  expectedTargetVersion: string | null | undefined,
): string | null {
  const ext = res as HomebrewUpgradeResultWithMeta;
  const expected = expectedTargetVersion?.trim() || null;
  const reported = ext.targetVersion?.trim() || null;
  if (expected && reported) {
    const cmp = compareSemver(expected, reported);
    if (cmp !== null) return cmp >= 0 ? expected : reported;
    if (compareSemver(expected, expected) !== null) return expected;
    if (compareSemver(reported, reported) !== null) return reported;
  }
  return expected || reported;
}

/** Detects Homebrew non-upgrade / stale-Tap conditions so we NEVER show a fake green success banner. */
export function isHomebrewTapNotSynced(res: HomebrewUpgradeResult, expectedTargetVersion: string | null | undefined): boolean {
  const ext = res as HomebrewUpgradeResultWithMeta;
  if (ext.tapNotSynced === true) return true;
  if (ext.tapNotSynced === false && !res.ok) return false;
  const installed = resolveHomebrewInstalledVersion(res);
  const target = resolveHomebrewTargetVersion(res, expectedTargetVersion);
  const cmp = installed && target ? compareSemver(installed, target) : null;
  if (cmp !== null && cmp < 0) return res.ok || res.exitCode === 0;
  if (ext.tapNotSynced === false && res.ok && cmp !== null && cmp >= 0) return false;
  const combined = `${res.stdout ?? ""}\n${res.stderr ?? ""}\n${res.reason ?? ""}`;
  return NOT_UPGRADED_RE.test(combined);
}

/** Strict verification gate: true ONLY when ok AND installed version is valid semver proven >= target. */
export function isHomebrewUpgradeVerified(res: HomebrewUpgradeResult, expectedTargetVersion: string | null | undefined): boolean {
  if (!res.ok || isHomebrewTapNotSynced(res, expectedTargetVersion)) return false;
  const installed = resolveHomebrewInstalledVersion(res);
  if (!installed || compareSemver(installed, installed) === null) return false;
  const target = resolveHomebrewTargetVersion(res, expectedTargetVersion);
  if (!target) return true;
  const cmp = compareSemver(installed, target);
  return cmp !== null && cmp >= 0;
}

export function buildHomebrewOutcomeBanner(res: HomebrewUpgradeResult, expectedTargetVersion: string | null | undefined, isZh: boolean): UpdateBannerCopy {
  const targetRaw = resolveHomebrewTargetVersion(res, expectedTargetVersion);
  const target = targetRaw ? formatVersionTag(targetRaw) : null;
  const installedRaw = resolveHomebrewInstalledVersion(res);
  const installed = formatVersionTag(installedRaw);
  const tapNotSynced = isHomebrewTapNotSynced(res, expectedTargetVersion);
  if (isHomebrewUpgradeVerified(res, expectedTargetVersion)) {
    const running = res.status?.shellVersion?.trim() || null;
    const needsRestart = Boolean(installedRaw && running && (compareSemver(installedRaw, running) ?? 0) > 0);
    return {
      tone: "ok",
      title: isZh ? `Homebrew 升级完成（${installed}）` : `Homebrew upgrade complete (${installed})`,
      detail: needsRestart
        ? isZh ? "新版客户端已安装，请点击「立即重启生效」启动新版本。" : "The new client is installed. Click Restart to Apply to launch it."
        : undefined,
    };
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
  if (res.ok) {
    return {
      tone: "warn",
      title: target
        ? isZh ? `未能确认 Homebrew 已升级至 ${target}，可稍后重试或直接下载安装包` : `Could not verify Homebrew upgraded to ${target}. Retry later or download the installer.`
        : isZh ? "未能核验 Homebrew 升级后的版本号，请检查详情或直接下载安装包" : "Could not verify the installed version after Homebrew upgrade.",
      detail: isZh ? "可展开下方「技术详情」查看命令输出，或直接前往发布页下载安装包。" : "Expand Technical Details below for command output, or download the installer directly.",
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
