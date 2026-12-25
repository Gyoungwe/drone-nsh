import { openUrl, signal, Text, View } from "nsh";
import { useGlobalUpdates } from "../../app/use-global-updates";
import { language } from "../../i18n";
import { CloseButton, EditorialModal, InlineBanner, ScrollArea, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { MarkdownBody } from "../conversation/MarkdownBody";
import { sanitizeBotDocPreviewMarkdown } from "../ops/doc-preview";
import { stripControlAndAnsiText } from "../settings/local-embed-model";
import { OFFICIAL_RELEASE_PREFIX, sanitizeUpdateDiagnosticText, validateOfficialReleaseUrl } from "../settings/update-helpers";
import {
  buildHomebrewOutcomeBanner, formatVersionTag, getHomebrewReleaseUrl,
  isHomebrewUpgradeVerified, resolveTargetClientVersion,
} from "../settings/update-summary-model";
import { UpdateProgressRow } from "../settings/UpdateChannelToggle";

const MAX_CHANGELOG_CHARS = 16_000;

interface ModalNoticeState {
  readonly tone: "warn" | "err" | "info" | "ok";
  readonly title: string;
  readonly detail?: string;
  readonly showDownloadFallback?: boolean;
}

export function SoftwareUpdateModal() {
  const u = useGlobalUpdates();
  const isZh = () => language() === "zh";
  const localNotice = signal<ModalNoticeState | null>(null);
  const snap = () => u.snapshot();
  const check = () => u.checkResult();
  const stage = () => u.stage();
  const isRolling = () => (snap()?.channel ?? check()?.channel) === "rolling";
  const busy = () => u.action() !== null;
  const rpcDisabled = () => busy() || !u.connected();
  const activeSessions = () => snap()?.activeSessionsCount ?? 0;
  const isHomebrew = () => Boolean(snap()?.installMethod === "homebrew-cask" || snap()?.homebrewAvailable);
  const isColdOrBrew = () => stage() === "cold-update-available" || u.action() === "brew";

  const versionArrowText = () => {
    const fromVer = formatVersionTag(snap()?.runningVersion ?? snap()?.currentVersion ?? check()?.currentVersion);
    const toVer = formatVersionTag(snap()?.stagedVersion ?? resolveTargetClientVersion(check()) ?? check()?.latestVersion ?? snap()?.currentVersion);
    const runSeq = snap()?.runningSeq ?? 0;
    const toSeq = snap()?.stagedSeq ?? check()?.latestSeq ?? 0;
    if (isRolling() && toSeq > 0) return `${runSeq > 0 ? `${fromVer} (#${runSeq})` : fromVer} → ${toVer} (#${toSeq})`;
    return `${fromVer} → ${toVer}`;
  };

  const countBadge = () => {
    const entries = snap()?.changelogEntries ?? check()?.changelogEntries;
    const n = Array.isArray(entries) ? entries.length : 0;
    if (n <= 1) return null;
    return isRolling() ? (isZh() ? `含 ${n} 次推送` : `${n} builds`) : (isZh() ? `含 ${n} 个版本` : `${n} releases`);
  };

  const notesMarkdown = () => {
    const s = snap(); const c = check();
    const preferred = isZh() ? (s?.notesZh || c?.notesZh || s?.notesEn || c?.notesEn) : (s?.notesEn || c?.notesEn || s?.notesZh || c?.notesZh);
    const raw = (preferred || s?.changelogMarkdown || c?.changelogMarkdown || c?.releaseNotes || "").trim();
    if (!raw) return isZh() ? "### 更新说明\n- 包含稳定性改进与体验优化。" : "### What's New\n- Includes stability improvements and experience refinements.";
    const capped = raw.length > MAX_CHANGELOG_CHARS ? `${raw.slice(0, MAX_CHANGELOG_CHARS - 1)}…` : raw;
    const cleaned = stripControlAndAnsiText(capped, true).replace(/\p{Cf}/gu, "");
    return sanitizeBotDocPreviewMarkdown(cleaned) || (isZh() ? "### 更新说明\n- 包含稳定性改进与体验优化。" : "### What's New\n- Includes stability improvements and experience refinements.");
  };

  const handleClose = () => { localNotice.set(null); u.clearError(); u.closeModal(); };

  const openOfficialLink = (rawUrl: string | null | undefined) => {
    localNotice.set(null);
    const safe = validateOfficialReleaseUrl(rawUrl || OFFICIAL_RELEASE_PREFIX);
    if (!safe) {
      localNotice.set({
        tone: "err",
        title: isZh() ? "已拦截非官方下载链接" : "Blocked non-official download link",
        detail: isZh() ? `出于安全考虑，请前往官方发布页下载：${OFFICIAL_RELEASE_PREFIX}` : `For safety, please download from the official releases page: ${OFFICIAL_RELEASE_PREFIX}`,
      });
      return;
    }
    void Promise.resolve().then(() => openUrl(safe)).then((res) => {
      if (res && res.opened === false) {
        localNotice.set({ tone: "warn", title: isZh() ? "未能自动打开下载页面，请手动访问官方发布页。" : "Could not open download page; please visit the official releases page.", detail: safe });
      }
    }).catch(() => {
      localNotice.set({ tone: "warn", title: isZh() ? "未能自动打开下载页面，请手动访问官方发布页。" : "Could not open download page; please visit the official releases page.", detail: safe });
    });
  };

  const handleDownloadInstaller = () => openOfficialLink(check()?.downloadUrl || getHomebrewReleaseUrl(u.brewResult()) || check()?.releaseUrl || OFFICIAL_RELEASE_PREFIX);

  const handleRestart = async () => {
    localNotice.set(null);
    const res = await u.restartApp();
    if (res && !res.ok) {
      const safeMsg = sanitizeUpdateDiagnosticText(res.message, 200);
      const safeReason = sanitizeUpdateDiagnosticText(res.reason, 200);
      localNotice.set({
        tone: "warn",
        title: res.method === "unsupported"
          ? (isZh() ? "当前为开发运行模式，请手动退出并重新打开应用以完成更新。" : "Development mode does not support automatic restart; please reopen Drone manually.")
          : (safeMsg || (isZh() ? "未能自动重启，请手动重启应用生效。" : "Could not restart automatically; please restart Drone manually.")),
        detail: safeReason || undefined,
      });
    }
  };

  const handleBrewUpgrade = async () => {
    localNotice.set(null);
    const target = resolveTargetClientVersion(check());
    const res = await u.upgradeHomebrew();
    if (res && !isHomebrewUpgradeVerified(res, target)) {
      localNotice.set(buildHomebrewOutcomeBanner(res, target, isZh()));
    }
  };

  return (
    <EditorialModal
      testID="software-update-modal"
      open={u.modalOpen()}
      title={isZh() ? "软件更新" : "Software Update"}
      size="md"
      onClose={handleClose}
      headerTrailing={
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <StatusChip testID="update-modal-channel-chip" tone={isRolling() ? "working" : "ok"}>
            {isRolling() ? (isZh() ? "滚动预览" : "Rolling Preview") : (isZh() ? "正式版" : "Release")}
          </StatusChip>
          <CloseButton testID="update-modal-close-btn" accessibilityLabel={isZh() ? "关闭软件更新弹窗" : "Close software update modal"} onPress={handleClose} />
        </View>
      }
      footer={
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <V2Button testID="update-modal-skip-btn" variant="ghost" size="sm" disabled={rpcDisabled()} onPress={() => void u.skipCurrentUpdate()}>
            {isZh() ? "跳过此版本" : "Skip This Version"}
          </V2Button>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <V2Button testID="update-modal-later-btn" variant="secondary" size="sm" disabled={u.action() === "restart"} onPress={handleClose}>
              {isZh() ? "稍后" : "Later"}
            </V2Button>
            <If when={stage() === "ready" || stage() === "restarting"}>
              <V2Button testID="update-modal-restart-btn" variant="primary" size="sm" busy={u.action() === "restart"} disabled={rpcDisabled()} onPress={() => void handleRestart()}>
                {u.action() === "restart" ? (isZh() ? "正在重启…" : "Restarting…") : (isZh() ? "立即重启更新" : "Restart to Update")}
              </V2Button>
            </If>
            <If when={isColdOrBrew() && isHomebrew()}>
              <V2Button testID="update-modal-brew-btn" variant="primary" size="sm" busy={u.action() === "brew"} disabled={rpcDisabled()} onPress={() => void handleBrewUpgrade()}>
                {u.action() === "brew" ? (isZh() ? "正在升级…" : "Upgrading…") : (isZh() ? "Homebrew 一键升级" : "Upgrade via Homebrew")}
              </V2Button>
            </If>
            <If when={stage() === "cold-update-available" && !isHomebrew()}>
              <V2Button testID="update-modal-download-installer-btn" variant="primary" size="sm" disabled={busy()} onPress={handleDownloadInstaller}>
                {isZh() ? "下载新版安装包" : "Download Installer"}
              </V2Button>
            </If>
            <If when={stage() === "available" || (stage() === "downloading" && u.action() !== "brew")}>
              <V2Button testID="update-modal-download-btn" variant="primary" size="sm" busy={u.action() === "hot"} disabled={rpcDisabled()} onPress={() => void u.applyHotUpdate()}>
                {isZh() ? "下载并准备更新" : "Download Update"}
              </V2Button>
            </If>
          </View>
        </View>
      }
    >
      <View testID="update-modal-version-row" style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <Text testID="update-modal-version-arrow" style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontFamily: "monospace", fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {versionArrowText()}
        </Text>
        <If when={Boolean(countBadge())}>
          <Text testID="update-modal-count-badge" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, backgroundColor: palette().paperTint, borderRadius: RADIUS.tag, paddingHorizontal: 7, paddingVertical: 2 }}>
            {countBadge()!}
          </Text>
        </If>
      </View>

      <ScrollArea testID="update-modal-changelog-scroll" style={{ maxHeight: 300, borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().paperTint, padding: 12 }}>
        <MarkdownBody testID="update-modal-changelog-md" markdown={notesMarkdown()} onLinkPress={(e) => openOfficialLink(e.url)} />
      </ScrollArea>

      <If when={stage() === "ready" || stage() === "restarting"}>
        <View testID="update-modal-ready-hint" style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().okSurface, paddingHorizontal: 10, paddingVertical: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok, lineHeight: 18 }}>
            {isZh() ? "新版本已在后台就绪，确认后约 1–2 秒重启生效 · 点「稍后」将在下次退出应用后自动生效" : "Ready in background — restarts in ~1–2 seconds, or click Later to apply next time you quit."}
          </Text>
        </View>
      </If>

      <If when={isColdOrBrew()}>
        <View testID="update-modal-cold-hint" style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().infoSurface, paddingHorizontal: 10, paddingVertical: 8 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {isZh() ? "本次更新包含原生桌面体验改进，需升级客户端安装包。" : "This update includes native desktop improvements and requires upgrading the app installer."}
          </Text>
        </View>
      </If>

      <If when={activeSessions() > 0}>
        <InlineBanner
          testID="update-modal-active-sessions"
          tone="warn"
          title={isZh() ? `当前有 ${activeSessions()} 个进行中研究会话，重启前将自动保存进度，重启后可一键续接` : `${activeSessions()} active research session(s) running — progress will be saved automatically before restarting`}
        />
      </If>

      <UpdateProgressRow hotRunning={u.action() === "hot"} brewRunning={u.action() === "brew"} isZh={isZh()} progress={u.progress()} />

      <If when={Boolean(localNotice())}>
        <InlineBanner
          testID="update-modal-notice"
          tone={localNotice()!.tone}
          title={localNotice()!.title}
          actions={
            localNotice()!.showDownloadFallback ? (
              <V2Button testID="update-modal-brew-fallback-btn" variant="secondary" size="xs" disabled={busy()} onPress={handleDownloadInstaller}>
                {isZh() ? "下载新版安装包" : "Download Installer"}
              </V2Button>
            ) : undefined
          }
        >
          {localNotice()!.detail}
        </InlineBanner>
      </If>
      <If when={!localNotice() && Boolean(u.error())}>
        <InlineBanner testID="update-modal-error" tone="err" title={u.error()!} />
      </If>
    </EditorialModal>
  );
}
