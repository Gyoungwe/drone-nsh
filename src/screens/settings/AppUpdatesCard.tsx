import { effect, signal, Text, View } from "nsh";
import type {
  DroneClient,
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  InstallMethod,
  UpdateCheckResult,
  UpdateProgressEvent,
  UpdateStatusSnapshot,
} from "../../client";
import { language } from "../../i18n";
import { HorizonStreamBar } from "../../motion";
import { CardFrame, InlineBanner, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { clampPct, extractErrorMessage, formatBytes } from "./helpers";

export interface AppUpdatesCardProps {
  readonly client: DroneClient;
  readonly connected: boolean;
}

function formatVersion(version: string | null | undefined): string {
  if (!version) return "--";
  return version.startsWith("v") ? version : `v${version}`;
}

function installMethodLabel(method: InstallMethod, isZh: boolean): string {
  if (method === "homebrew-cask") return "Homebrew Cask";
  if (method === "dmg-portable") return isZh ? "便携版 DMG" : "Portable DMG";
  if (method === "windows-portable") return isZh ? "Windows 便携版" : "Windows Portable";
  return isZh ? "开发版" : "Development";
}

function formatCheckedAt(iso: string | null | undefined, isZh: boolean): string {
  if (!iso) return isZh ? "尚未检查" : "Never checked";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const codeBoxStyle = () => ({
  backgroundColor: palette().canvas,
  borderRadius: RADIUS.control,
  borderWidth: 1,
  borderColor: palette().border,
  padding: 10,
  gap: 4,
});

export function AppUpdatesCard(props: AppUpdatesCardProps) {
  const isZh = () => language() === "zh";
  const status = signal<UpdateStatusSnapshot | null>(null);
  const checkResult = signal<UpdateCheckResult | null>(null);
  const progress = signal<UpdateProgressEvent | null>(null);
  const hotResult = signal<HotUpdateApplyResult | null>(null);
  const brewResult = signal<HomebrewUpgradeResult | null>(null);
  const loading = signal(false);
  const action = signal<"check" | "hot" | "brew" | null>(null);
  const banner = signal<{ tone: "ok" | "warn" | "err" | "info"; title: string; detail?: string } | null>(null);
  let generation = 0;

  effect(() => {
    const client = props.client;
    const seq = ++generation;
    loading.set(false);
    action.set(null);
    status.set(null);
    checkResult.set(null);
    progress.set(null);
    hotResult.set(null);
    brewResult.set(null);
    banner.set(null);
    if (!props.connected || !client.updates) return;
    loading.set(true);
    void client.updates
      .status()
      .then((snap) => {
        if (seq !== generation) return;
        status.set(snap);
        if (snap.lastResult) checkResult.set(snap.lastResult);
      })
      .catch((err) => {
        if (seq === generation) {
          banner.set({
            tone: "err",
            title: extractErrorMessage(err, "读取版本与更新状态失败", "Failed to read update status"),
          });
        }
      })
      .finally(() => {
        if (seq === generation) loading.set(false);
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

  const handleCheck = async () => {
    if (!props.client.updates || action() !== null) return;
    const seq = generation;
    action.set("check");
    banner.set(null);
    progress.set(null);
    try {
      const res = await props.client.updates.check();
      if (seq !== generation) return;
      checkResult.set(res);
      status.update((prev) =>
        prev ? { ...prev, currentVersion: res.currentVersion, lastCheckedAt: res.checkedAt, lastResult: res } : prev,
      );
      if (!res.updateAvailable) {
        banner.set({
          tone: "ok",
          title: isZh()
            ? `当前已是最新版本 ${formatVersion(res.currentVersion)}`
            : `Already up to date (${formatVersion(res.currentVersion)})`,
        });
      }
    } catch (err) {
      if (seq === generation) {
        banner.set({ tone: "err", title: extractErrorMessage(err, "检查更新失败", "Failed to check for updates") });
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
        checkResult.set(res.status.lastResult);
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
      if (res.ok) {
        const slotLabel = res.activeSlot ?? (isZh() ? "默认槽位" : "default");
        banner.set({
          tone: "ok",
          title: isZh()
            ? `热更新已切换至 ${formatVersion(res.activeVersion)} · 槽位 ${slotLabel}`
            : `Hot update switched to ${formatVersion(res.activeVersion)} · Slot ${slotLabel}`,
          detail: res.restartRecommended
            ? isZh() ? "重启应用后将完整启用新版本资源。" : "Restart the app to complete loading the updated bundle."
            : undefined,
        });
      } else {
        banner.set({
          tone: "err",
          title: res.reason || (isZh() ? "签名热更新未能完成" : "Signed hot update did not complete"),
        });
      }
    } catch (err) {
      if (seq === generation) {
        banner.set({ tone: "err", title: extractErrorMessage(err, "执行签名热更新失败", "Failed to apply signed hot update") });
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
                ? `Homebrew 升级完成（${formatVersion(res.status?.currentVersion)}）`
                : `Homebrew upgrade complete (${formatVersion(res.status?.currentVersion)})`,
            }
          : {
              tone: "err",
              title:
                res.reason ||
                (isZh() ? `Homebrew 升级失败（退出码 ${res.exitCode}）` : `Homebrew upgrade failed (exit ${res.exitCode})`),
            },
      );
    } catch (err) {
      if (seq === generation) {
        banner.set({ tone: "err", title: extractErrorMessage(err, "Homebrew 升级失败", "Homebrew upgrade failed") });
      }
    } finally {
      if (seq === generation) action.set(null);
    }
  };

  const busy = () => action() !== null;
  const canHotUpdate = () => Boolean(checkResult()?.hotUpdateAvailable);
  const showBrewBtn = () => Boolean(status()?.installMethod === "homebrew-cask" || status()?.homebrewAvailable);
  const brewOutput = () => {
    const r = brewResult();
    return r ? [r.stdout, r.stderr].filter((s) => Boolean(s && s.trim())).join("\n").trim() : "";
  };
  const statusChipTone = () =>
    action() !== null ? "working" : checkResult()?.updateAvailable || status()?.restartRecommended ? "warn" : "ok";
  const statusChipLabel = () => {
    if (action() === "check") return isZh() ? "检查中" : "Checking";
    if (action() === "hot") return isZh() ? "热更新中" : "Updating";
    if (action() === "brew") return isZh() ? "升级中" : "Upgrading";
    if (checkResult()?.updateAvailable) {
      const ver = formatVersion(checkResult()!.latestVersion);
      return isZh() ? `发现 ${ver}` : `${ver} available`;
    }
    if (status()?.restartRecommended) return isZh() ? "待重启生效" : "Restart to apply";
    return isZh() ? "已是最新" : "Up to date";
  };

  return (
    <CardFrame
      testID="settings-updates-card"
      title={isZh() ? "版本与更新" : "Version & Updates"}
      trailing={<StatusChip testID="updates-status-chip" tone={statusChipTone()}>{statusChipLabel()}</StatusChip>}
    >
      <If when={!props.client.updates}>
        <Text style={{ fontSize: 12, color: palette().inkMuted }}>
          {isZh() ? "当前宿主未启用更新通道。" : "Update channel is unavailable on this host."}
        </Text>
      </If>

      <If when={Boolean(props.client.updates)}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
            <Text
              testID="updates-current-version"
              style={{ fontSize: 16, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}
            >
              {formatVersion(status()?.currentVersion)}
            </Text>
            <If when={Boolean(status())}>
              <MetaTag testID="updates-shell-version">
                {`${isZh() ? "宿主壳" : "Shell"} ${formatVersion(status()!.shellVersion)}`}
              </MetaTag>
              <MetaTag testID="updates-install-method">{installMethodLabel(status()!.installMethod, isZh())}</MetaTag>
              <MetaTag testID="updates-active-slot">
                {`${isZh() ? "槽位" : "Slot"} ${status()!.activeSlot ?? "--"}`}
              </MetaTag>
            </If>
          </View>
          <Text testID="updates-last-checked" style={{ fontSize: 11, color: palette().inkSubtle }}>
            {loading()
              ? isZh() ? "正在读取版本信息…" : "Loading version info..."
              : `${isZh() ? "上次检查：" : "Checked: "}${formatCheckedAt(status()?.lastCheckedAt, isZh())}`}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
          <V2Button testID="updates-check-btn" variant="secondary" size="sm" disabled={busy() || loading()} onPress={() => void handleCheck()}>
            {action() === "check" ? (isZh() ? "正在检查…" : "Checking...") : (isZh() ? "检查更新" : "Check for Updates")}
          </V2Button>
          <If when={canHotUpdate()}>
            <V2Button
              testID="updates-apply-hot-btn"
              variant="primary"
              size="sm"
              disabled={busy() || !checkResult()?.verified}
              onPress={() => void handleApplyHotUpdate()}
            >
              {action() === "hot" ? (isZh() ? "正在应用热更新…" : "Applying Hot Update...") : (isZh() ? "一键签名热更新" : "Apply Signed Hot Update")}
            </V2Button>
          </If>
          <If when={showBrewBtn()}>
            <V2Button testID="updates-upgrade-brew-btn" variant="secondary" size="sm" disabled={busy()} onPress={() => void handleUpgradeHomebrew()}>
              {action() === "brew" ? (isZh() ? "Homebrew 升级中…" : "Upgrading via Homebrew...") : (isZh() ? "Homebrew 一键升级" : "Upgrade via Homebrew")}
            </V2Button>
          </If>
        </View>

        <If when={action() === "hot" || (progress() !== null && progress()!.stage !== "done" && progress()!.stage !== "error")}>
          <View testID="updates-progress-box" style={{ gap: 6 }}>
            <HorizonStreamBar active={true} progress={progress() ? clampPct(progress()!.percent) / 100 : undefined} height={2} />
            <If when={progress() !== null}>
              <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <Text style={{ fontSize: 11, color: palette().inkMuted }}>{progress()!.message}</Text>
                <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${clampPct(progress()!.percent)}%`}
                </Text>
              </View>
            </If>
          </View>
        </If>

        <If when={checkResult() !== null && checkResult()!.updateAvailable}>
          <View testID="updates-check-details" style={codeBoxStyle()}>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                {`${isZh() ? "最新版本" : "Latest"} ${formatVersion(checkResult()!.latestVersion)}`}
              </Text>
              <StatusChip testID="updates-verify-chip" tone={checkResult()!.verified ? "ok" : "warn"}>
                {checkResult()!.verified ? (isZh() ? "Ed25519 已验签" : "Ed25519 Verified") : (isZh() ? "未验签警告" : "Unverified")}
              </StatusChip>
              <If when={Boolean(checkResult()!.assetBytes)}>
                <MetaTag>{formatBytes(checkResult()!.assetBytes ?? undefined)}</MetaTag>
              </If>
            </View>
            <If when={Boolean(checkResult()!.releaseNotes)}>
              <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>{checkResult()!.releaseNotes}</Text>
            </If>
          </View>
        </If>

        <If when={Boolean(hotResult()?.steps?.length)}>
          <View testID="updates-hot-steps" style={codeBoxStyle()}>
            <Each of={hotResult()!.steps} key="index">
              {(step) => (
                <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>{`• ${step()}`}</Text>
              )}
            </Each>
          </View>
        </If>

        <If when={Boolean(brewOutput())}>
          <View testID="updates-brew-output" style={codeBoxStyle()}>
            <If when={Boolean(brewResult()?.command?.length)}>
              <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                {`$ ${brewResult()!.command.join(" ")}`}
              </Text>
            </If>
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>{brewOutput()}</Text>
          </View>
        </If>

        <If when={banner() !== null}>
          <InlineBanner testID="updates-banner" tone={banner()!.tone} title={banner()!.title}>
            {banner()!.detail}
          </InlineBanner>
        </If>
      </If>
    </CardFrame>
  );
}
