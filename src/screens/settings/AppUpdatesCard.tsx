import { Text, View } from "nsh";
import type { DroneClient } from "../../client";
import { InlineBanner, StatusChip, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { SettingsSectionCard } from "./SettingsSectionCard";
import {
  formatShellUpgradeBanner,
  isOfficialColdReleaseWithoutHotManifest,
  OFFICIAL_RELEASE_PREFIX,
  sanitizeUpdateDiagnosticText,
} from "./update-helpers";
import {
  formatConciseCheckedAt,
  formatVersionTag,
  getHomebrewReleaseUrl,
  resolvePrimaryCta,
  resolveUpdatesStatusBadge,
} from "./update-summary-model";
import {
  UpdateChannelToggle,
  UpdateProgressRow,
  UpdateTechnicalDetailsFold,
} from "./UpdateChannelToggle";
import { UpdatePreferencesRow } from "./UpdatePreferencesRow";
import { useAppUpdatesController } from "./use-app-updates";

export interface AppUpdatesCardProps {
  readonly client: DroneClient;
  readonly connected: boolean;
}

export function AppUpdatesCard(props: AppUpdatesCardProps) {
  const c = useAppUpdatesController(props);
  const isZh = c.isZh;

  const badge = () =>
    resolveUpdatesStatusBadge({
      action: c.action(),
      status: c.status(),
      checkResult: c.checkResult(),
      shellUpgradeNeeded: c.shellUpgradeNeeded(),
      coldUpgradeAvailable: c.coldUpgradeAvailable(),
      canHotUpdate: c.canHotUpdate(),
      checkWarning: c.checkWarning(),
      isZh: isZh(),
    });

  const primaryCta = () =>
    resolvePrimaryCta({
      connected: props.connected,
      busy: c.busy(),
      action: c.action(),
      status: c.status(),
      checkResult: c.checkResult(),
      shellUpgradeNeeded: c.shellUpgradeNeeded(),
      coldUpgradeAvailable: c.coldUpgradeAvailable(),
      canHotUpdate: c.canHotUpdate(),
      showBrewBtn: c.showBrewBtn(),
      isZh: isZh(),
    });

  const unverifiedWarning = (): string | null => {
    const res = c.checkResult();
    if (!res || !res.updateAvailable || res.verified || isOfficialColdReleaseWithoutHotManifest(res)) {
      return null;
    }
    return (
      sanitizeUpdateDiagnosticText(res.reason, 220) ||
      (isZh()
        ? "签名校验未通过，出于安全考虑已禁用一键热更新，请稍后重试检查或前往官方发布页下载安装包。"
        : "Signature verification failed; one-click hot update is disabled for safety. Retry or download from the official release page.")
    );
  };

  const handlePrimaryPress = () => {
    const kind = primaryCta().kind;
    if (kind === "restart") void c.handleRestartApp();
    else if (kind === "brew") void c.handleUpgradeHomebrew();
    else if (kind === "download") {
      c.openOfficialUrl(
        c.checkResult()?.downloadUrl || c.checkResult()?.releaseUrl,
        "安装包",
        "installer",
      );
    } else if (kind === "hot") {
      void c.handleApplyHotUpdate();
    }
  };

  const showReleaseLink = () => !unverifiedWarning();

  return (
    <SettingsSectionCard
      testID="settings-updates-card"
      title={isZh() ? "版本与更新" : "Version & Updates"}
    >
      <If when={!props.client.updates}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
          {isZh() ? "当前环境未启用更新功能。" : "Updates are unavailable in this environment."}
        </Text>
      </If>

      <If when={Boolean(props.client.updates)}>
        {/* Top Status Row: Current Version + Single Concise Badge + Last Checked Time */}
        <View
          testID="updates-status-row"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <Text
              testID="updates-current-version"
              style={{
                fontSize: TYPOGRAPHY.fontSize.lg,
                fontWeight: "600",
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {`${isZh() ? "当前版本" : "Current"} ${formatVersionTag(c.status()?.runningVersion ?? c.status()?.currentVersion)}`}
            </Text>
            <StatusChip testID="updates-status-chip" tone={badge().tone}>
              {badge().label}
            </StatusChip>
          </View>
          <Text
            testID="updates-last-checked"
            style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}
          >
            {c.loading()
              ? isZh() ? "正在读取版本信息…" : "Loading version info…"
              : formatConciseCheckedAt(c.status()?.lastCheckedAt, isZh())}
          </Text>
        </View>

        {/* Update Channel Switcher + 1-sentence human explanation */}
        <UpdateChannelToggle
          channel={c.status()?.channel ?? "stable"}
          disabled={!props.connected || c.busy() || c.loading()}
          isZh={isZh()}
          onChange={(next) => void c.handleSetChannel(next)}
        />

        {/* Background Auto-Download & Check Interval Preferences */}
        <UpdatePreferencesRow
          preferences={c.preferences()}
          disabled={!props.connected || c.busy() || c.loading()}
          isZh={isZh()}
          onChange={(patch) => void c.handleSetPreferences(patch)}
        />

        {/* Calm shell-upgrade guidance when minShellVersion > current shell */}
        <If when={c.shellUpgradeNeeded() && c.checkResult() !== null}>
          <InlineBanner
            testID="updates-shell-upgrade-banner"
            tone="warn"
            title={formatShellUpgradeBanner(c.checkResult()!, c.status()?.shellVersion, isZh()).title}
          >
            {formatShellUpgradeBanner(c.checkResult()!, c.status()?.shellVersion, isZh()).detail}
          </InlineBanner>
        </If>

        {/* Calm security warning when signature verification fails */}
        <If when={Boolean(unverifiedWarning())}>
          <InlineBanner
            testID="updates-check-reason"
            tone="warn"
            title={isZh() ? "签名校验未通过" : "Signature verification failed"}
          >
            {unverifiedWarning()!}
          </InlineBanner>
        </If>

        {/* Single Primary CTA + Secondary Actions */}
        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <V2Button
            testID={primaryCta().testID}
            variant={primaryCta().variant}
            size="sm"
            busy={primaryCta().busy}
            disabled={primaryCta().disabled}
            onPress={handlePrimaryPress}
          >
            {primaryCta().label}
          </V2Button>

          <V2Button
            testID="updates-check-btn"
            variant="secondary"
            size="sm"
            busy={c.action() === "check"}
            disabled={!props.connected || c.busy() || c.loading()}
            onPress={() => void c.handleCheck()}
          >
            {isZh() ? "检查更新" : "Check for Updates"}
          </V2Button>

          <If when={c.hasUpdateToShow()}>
            <V2Button
              testID="updates-view-notes-btn"
              variant="secondary"
              size="sm"
              disabled={c.busy()}
              onPress={c.openModal}
            >
              {isZh() ? "查看更新内容" : "View What's New"}
            </V2Button>
          </If>

          <If when={showReleaseLink()}>
            <V2Button
              testID="updates-open-release-btn"
              variant="ghost"
              size="sm"
              icon="external-link"
              disabled={c.busy()}
              onPress={() =>
                c.openOfficialUrl(
                  c.checkResult()?.releaseUrl || OFFICIAL_RELEASE_PREFIX,
                  "发布说明",
                  "release notes",
                )
              }
            >
              {isZh() ? "查看发布说明" : "Release Notes"}
            </V2Button>
          </If>

          <If when={c.statusLoadFailed() && c.status() === null}>
            <V2Button
              testID="updates-retry-status-btn"
              variant="secondary"
              size="sm"
              busy={c.loading()}
              disabled={!props.connected || c.busy() || c.loading()}
              onPress={c.reloadStatus}
            >
              {isZh() ? "重试读取" : "Retry"}
            </V2Button>
          </If>
        </View>

        {/* Live progress bar while hot-updating or upgrading */}
        <UpdateProgressRow
          hotRunning={c.action() === "hot"}
          brewRunning={c.action() === "brew"}
          isZh={isZh()}
          progress={c.progress()}
        />

        {/* Action result banner (with direct Release download fallback on Homebrew non-success) */}
        <If when={c.banner() !== null}>
          <InlineBanner
            testID="updates-banner"
            tone={c.banner()!.tone}
            title={c.banner()!.title}
            actions={
              c.banner()!.showDownloadFallback ? (
                <V2Button
                  testID="updates-brew-fallback-download-btn"
                  variant="secondary"
                  size="xs"
                  disabled={c.busy()}
                  onPress={() =>
                    c.openOfficialUrl(
                      c.checkResult()?.downloadUrl ||
                        getHomebrewReleaseUrl(c.brewResult()) ||
                        c.checkResult()?.releaseUrl ||
                        OFFICIAL_RELEASE_PREFIX,
                      "安装包",
                      "installer",
                    )
                  }
                >
                  {isZh() ? "前往下载安装包" : "Download Installer"}
                </V2Button>
              ) : undefined
            }
          >
            {c.banner()!.detail}
          </InlineBanner>
        </If>

        {/* Collapsed Technical Details Fold (default closed) */}
        <UpdateTechnicalDetailsFold
          status={c.status()}
          checkResult={c.checkResult()}
          hotResult={c.hotResult()}
          brewResult={c.brewResult()}
          isZh={isZh()}
        />
      </If>
    </SettingsSectionCard>
  );
}
