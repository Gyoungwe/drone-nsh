import { Text, View } from "nsh";
import type { DroneClient } from "../../client";
import { InlineBanner, StatusChip, V2Button } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { SettingsMetaLine, SettingsSectionCard } from "./SettingsSectionCard";
import { formatShellUpgradeBanner } from "./update-helpers";
import {
  formatCheckedAt,
  formatUpdateVersion,
  installMethodLabel,
  rollingMetaItems,
  UpdateActivityLogs,
  UpdateChannelToggle,
  UpdateCheckDetailsBox,
} from "./UpdateChannelToggle";
import { useAppUpdatesController } from "./use-app-updates";

export interface AppUpdatesCardProps {
  readonly client: DroneClient;
  readonly connected: boolean;
}

export function AppUpdatesCard(props: AppUpdatesCardProps) {
  const c = useAppUpdatesController(props);
  const isZh = c.isZh;

  const statusChipTone = () =>
    c.busy()
      ? "working"
      : c.checkResult()?.updateAvailable ||
          c.shellUpgradeNeeded() ||
          c.status()?.restartRecommended ||
          c.checkWarning()
        ? "warn"
        : "ok";

  const statusChipLabel = () => {
    const act = c.action();
    if (act === "check" || act === "channel") return isZh() ? "检查中" : "Checking";
    if (act === "hot") return isZh() ? "热更新中" : "Updating";
    if (act === "brew") return isZh() ? "升级中" : "Upgrading";
    if (act === "restart") return isZh() ? "正在重启" : "Restarting";
    if (c.shellUpgradeNeeded()) return isZh() ? "需升级客户端" : "Upgrade client";
    if (c.checkResult()?.updateAvailable) {
      const res = c.checkResult()!;
      if (res.channel === "rolling" && res.latestSeq) {
        return isZh() ? `发现热更 #${res.latestSeq}` : `Hot #${res.latestSeq}`;
      }
      const ver = formatUpdateVersion(res.latestVersion);
      return isZh() ? `发现 ${ver}` : `${ver} available`;
    }
    if (c.status()?.restartRecommended) return isZh() ? "待重启生效" : "Restart to apply";
    if (c.checkWarning()) return isZh() ? "检查受限" : "Check warning";
    return isZh() ? "已是最新" : "Up to date";
  };

  return (
    <SettingsSectionCard
      testID="settings-updates-card"
      title={isZh() ? "版本与更新" : "Version & Updates"}
      trailing={<StatusChip testID="updates-status-chip" tone={statusChipTone()}>{statusChipLabel()}</StatusChip>}
    >
      <If when={!props.client.updates}>
        <Text style={{ fontSize: 12, color: palette().inkMuted }}>
          {isZh() ? "当前环境未启用更新功能。" : "Updates are unavailable in this environment."}
        </Text>
      </If>

      <If when={Boolean(props.client.updates)}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <Text
              testID="updates-current-version"
              style={{ fontSize: 16, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
            >
              {formatUpdateVersion(c.status()?.currentVersion)}
            </Text>
            <If when={Boolean(c.status())}>
              <SettingsMetaLine
                testID="updates-meta-line"
                items={[
                  { id: "updates-shell-version", text: `${isZh() ? "客户端版本" : "Client"} ${formatUpdateVersion(c.status()!.shellVersion)}` },
                  { id: "updates-install-method", text: installMethodLabel(c.status()!.installMethod, isZh()) },
                  { id: "updates-active-slot", text: `${isZh() ? "运行版本" : "Active"} ${formatUpdateVersion(c.status()!.currentVersion)}` },
                  ...rollingMetaItems(c.status()!, isZh()),
                ]}
              />
            </If>
          </View>
          <Text testID="updates-last-checked" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {c.loading()
              ? isZh() ? "正在读取版本信息…" : "Loading version info..."
              : `${isZh() ? "上次检查：" : "Checked: "}${formatCheckedAt(c.status()?.lastCheckedAt, isZh())}`}
          </Text>
        </View>

        <UpdateChannelToggle
          channel={c.status()?.channel ?? "stable"}
          disabled={!props.connected || c.busy() || c.loading()}
          isZh={isZh()}
          onChange={(next) => void c.handleSetChannel(next)}
        />

        <If when={c.shellUpgradeNeeded() && c.checkResult() !== null}>
          <InlineBanner
            testID="updates-shell-upgrade-banner"
            tone="warn"
            title={formatShellUpgradeBanner(c.checkResult()!, c.status()?.shellVersion, isZh()).title}
          >
            {formatShellUpgradeBanner(c.checkResult()!, c.status()?.shellVersion, isZh()).detail}
          </InlineBanner>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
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
          <If when={c.canHotUpdate()}>
            <V2Button
              testID="updates-apply-hot-btn"
              variant="primary"
              size="sm"
              busy={c.action() === "hot"}
              disabled={!props.connected || c.busy() || !c.checkResult()?.verified}
              onPress={() => void c.handleApplyHotUpdate()}
            >
              {isZh() ? "一键签名热更新" : "Apply Signed Hot Update"}
            </V2Button>
          </If>
          <If when={Boolean(c.status()?.restartRecommended)}>
            <V2Button
              testID="updates-restart-btn"
              variant="primary"
              size="sm"
              busy={c.action() === "restart"}
              disabled={!props.connected || c.busy()}
              onPress={() => void c.handleRestartApp()}
            >
              {c.action() === "restart"
                ? isZh() ? "正在重启…" : "Restarting…"
                : isZh() ? "立即重启生效" : "Restart Now to Apply"}
            </V2Button>
          </If>
          <If when={c.showBrewBtn()}>
            <V2Button
              testID="updates-upgrade-brew-btn"
              variant={c.coldUpgradeAvailable() ? "primary" : "secondary"}
              size="sm"
              busy={c.action() === "brew"}
              disabled={!props.connected || c.busy()}
              onPress={() => void c.handleUpgradeHomebrew()}
            >
              {isZh() ? "Homebrew 一键升级" : "Upgrade via Homebrew"}
            </V2Button>
          </If>
          <If when={c.showDownloadBtn()}>
            <V2Button
              testID="updates-download-shell-btn"
              variant="primary"
              size="sm"
              disabled={c.busy()}
              onPress={() => c.openOfficialUrl(c.checkResult()?.downloadUrl || c.checkResult()?.releaseUrl, "安装包", "installer")}
            >
              {isZh() ? "下载新版安装包" : "Download Installer"}
            </V2Button>
          </If>
          <If when={c.showReleaseBtn()}>
            <V2Button
              testID="updates-open-release-btn"
              variant="secondary"
              size="sm"
              disabled={c.busy()}
              onPress={() => c.openOfficialUrl(c.checkResult()?.releaseUrl, "发布说明", "release notes")}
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

        <If when={c.checkResult() !== null && (c.checkResult()!.updateAvailable || Boolean(c.checkResult()!.reason) || c.shellUpgradeNeeded())}>
          <UpdateCheckDetailsBox result={c.checkResult()!} isZh={isZh()} />
        </If>

        <UpdateActivityLogs
          hotRunning={c.action() === "hot"}
          brewRunning={c.action() === "brew"}
          isZh={isZh()}
          progress={c.progress()}
          hotResult={c.hotResult()}
          brewResult={c.brewResult()}
        />

        <If when={c.banner() !== null}>
          <InlineBanner testID="updates-banner" tone={c.banner()!.tone} title={c.banner()!.title}>
            {c.banner()!.detail}
          </InlineBanner>
        </If>
      </If>
    </SettingsSectionCard>
  );
}
