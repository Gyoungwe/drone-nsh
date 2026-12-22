import { Text, View } from "nsh";
import type {
  HomebrewUpgradeResult,
  HotUpdateApplyResult,
  InstallMethod,
  UpdateChannel,
  UpdateCheckResult,
  UpdateProgressEvent,
  UpdateStatusSnapshot,
} from "../../client";
import { HorizonStreamBar } from "../../motion";
import { Segmented, StatusChip } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { clampPct, formatBytes } from "./helpers";
import { settingsInsetStyle } from "./SettingsSectionCard";
import { isOfficialColdReleaseWithoutHotManifest } from "./update-helpers";

export function installMethodLabel(method: InstallMethod, isZh: boolean): string {
  if (method === "homebrew-cask") return "Homebrew Cask";
  if (method === "dmg-portable") return isZh ? "便携版 DMG" : "Portable DMG";
  if (method === "windows-portable") return isZh ? "Windows 便携版" : "Windows Portable";
  return isZh ? "开发版" : "Development";
}

export function formatCheckedAt(iso: string | null | undefined, isZh: boolean): string {
  if (!iso) return isZh ? "尚未检查" : "Never checked";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const metaText = () => ({ fontSize: 11, color: palette().inkSubtle });

export const updateCodeBoxStyle = () => ({ ...settingsInsetStyle(), padding: 10, gap: 4 });

export function formatShortSha(sha: string | null | undefined): string | null {
  if (!sha) return null;
  const trimmed = sha.trim();
  return trimmed ? trimmed.slice(0, 7) : null;
}

export function formatUpdateVersion(version: string | null | undefined): string {
  if (!version) return "--";
  return version.startsWith("v") ? version : `v${version}`;
}

export interface UpdateChannelToggleProps {
  readonly channel: UpdateChannel;
  readonly disabled: boolean;
  readonly isZh: boolean;
  readonly onChange: (next: UpdateChannel) => void;
}

export function UpdateChannelToggle(props: UpdateChannelToggleProps) {
  return (
    <View testID="updates-channel-section" style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
          {props.isZh ? "更新通道" : "Update Channel"}
        </Text>
        <Segmented<UpdateChannel>
          testID="updates-channel-segmented"
          size="sm"
          label={props.isZh ? "更新通道" : "Update Channel"}
          value={props.channel}
          onChange={(next) => {
            if (!props.disabled && next !== props.channel) props.onChange(next);
          }}
          options={[
            {
              value: "stable",
              label: props.isZh ? "稳定正式版" : "Stable Release",
              disabled: props.disabled,
              testID: "updates-channel-stable",
            },
            {
              value: "rolling",
              label: props.isZh ? "跟随主干（免发版热更）" : "Follow Main (Rolling)",
              disabled: props.disabled,
              testID: "updates-channel-rolling",
            },
          ]}
        />
      </View>
      <If when={props.channel === "rolling"}>
        <Text testID="updates-rolling-hint" style={{ fontSize: 11, color: palette().inkSubtle, lineHeight: 16 }}>
          {props.isZh
            ? "无需发大版，合入主干 2 分钟内即可热更 UI 与后端"
            : "No full release needed — hot-update UI & backend within 2 minutes of main merges."}
        </Text>
      </If>
    </View>
  );
}

/** Rolling-channel facts for the muted meta line (hot seq, commit, full-stack flag). */
export function rollingMetaItems(status: UpdateStatusSnapshot, isZh: boolean): { id: string; text: string }[] {
  const activeSeq = status.activeSeq ?? 0;
  if (status.channel !== "rolling" && activeSeq <= 0) return [];
  const items: { id: string; text: string }[] = [];
  if (activeSeq > 0) items.push({ id: "updates-active-seq", text: isZh ? `热更 #${activeSeq}` : `Hot #${activeSeq}` });
  const sha = formatShortSha(status.activeCommitSha);
  if (sha) items.push({ id: "updates-active-sha", text: sha });
  if (status.uiHotApplied) items.push({ id: "updates-ui-fullstack-tag", text: isZh ? "含 UI + 后端" : "UI + Backend" });
  return items;
}

export interface UpdateCheckDetailsBoxProps {
  readonly result: UpdateCheckResult;
  readonly isZh: boolean;
}

export function UpdateCheckDetailsBox(props: UpdateCheckDetailsBoxProps) {
  const shortSha = () => formatShortSha(props.result.latestCommitSha);
  const isRolling = () => props.result.channel === "rolling";
  const isOfficialCold = () => isOfficialColdReleaseWithoutHotManifest(props.result);
  const reasonText = () => {
    if (props.result.reason?.trim()) return props.result.reason.trim();
    if (!props.result.verified && !isOfficialCold()) {
      return props.isZh
        ? "签名校验未通过，出于安全考虑已禁用一键热更新，请稍后重试检查或前往官方发布页下载安装包。"
        : "Signature verification failed; one-click hot update is disabled for safety. Retry or download from the official release page.";
    }
    return null;
  };

  return (
    <View
      testID="updates-check-details"
      style={updateCodeBoxStyle()}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {isRolling() && props.result.latestSeq
            ? `${props.isZh ? "主干热更" : "Rolling Hot"} #${props.result.latestSeq}`
            : `${props.isZh ? "最新版本" : "Latest"} ${formatUpdateVersion(props.result.latestVersion)}`}
        </Text>
        <StatusChip
          testID="updates-verify-chip"
          tone={props.result.verified ? "ok" : isOfficialCold() ? "idle" : "warn"}
        >
          {props.result.verified
            ? (props.isZh ? "签名已验证" : "Signature verified")
            : isOfficialCold()
              ? (props.isZh ? "正式版安装包" : "Official release")
              : (props.isZh ? "未验签警告" : "Unverified")}
        </StatusChip>
        <If when={Boolean(shortSha())}>
          <Text testID="updates-latest-sha" style={metaText()}>{`· ${shortSha()!}`}</Text>
        </If>
        <If when={Boolean(props.result.hasUiBundle)}>
          <Text testID="updates-has-ui-bundle" style={metaText()}>
            {props.isZh ? "· 含 UI + 后端" : "· UI + Backend"}
          </Text>
        </If>
        <If when={Boolean(props.result.minShellVersion && props.result.verified && (props.result.shellUpgradeRequired || !props.result.hotUpdateAvailable))}>
          <Text testID="updates-min-shell" style={metaText()}>
            {props.isZh
              ? `· 最低客户端 ${formatUpdateVersion(props.result.minShellVersion)}`
              : `· Requires ${formatUpdateVersion(props.result.minShellVersion)}`}
          </Text>
        </If>
        <If when={Boolean(props.result.assetBytes)}>
          <Text style={metaText()}>{`· ${formatBytes(props.result.assetBytes ?? undefined)}`}</Text>
        </If>
      </View>
      <If when={Boolean(reasonText())}>
        <Text testID="updates-check-reason" style={{ fontSize: 12, color: palette().warn, lineHeight: 18 }}>
          {reasonText()!}
        </Text>
      </If>
      <If when={Boolean(props.result.releaseNotes)}>
        <Text style={{ fontSize: 12, color: palette().inkMuted, lineHeight: 18 }}>{props.result.releaseNotes}</Text>
      </If>
    </View>
  );
}

export interface UpdateActivityLogsProps {
  readonly hotRunning: boolean;
  readonly brewRunning?: boolean;
  readonly isZh?: boolean;
  readonly progress: UpdateProgressEvent | null;
  readonly hotResult: HotUpdateApplyResult | null;
  readonly brewResult: HomebrewUpgradeResult | null;
}

export function UpdateActivityLogs(props: UpdateActivityLogsProps) {
  const brewOutput = () => {
    const r = props.brewResult;
    return r ? [r.stdout, r.stderr].filter((s) => Boolean(s && s.trim())).join("\n").trim() : "";
  };
  const showProgress = () =>
    props.hotRunning ||
    Boolean(props.brewRunning) ||
    (props.progress !== null && props.progress.stage !== "done" && props.progress.stage !== "error");
  const progressMessage = () => {
    if (props.progress) return props.progress.message;
    if (props.brewRunning) {
      return (props.isZh ?? true)
        ? "正在通过 Homebrew 下载并升级客户端，请稍候…"
        : "Upgrading client via Homebrew, please wait...";
    }
    return null;
  };
  const hotLogLines = () => {
    const lines = [...(props.hotResult?.steps ?? [])];
    if (props.hotResult?.activeSlot) {
      lines.push(`slot: ${props.hotResult.activeSlot}`);
    }
    return lines;
  };

  return (
    <>
      <If when={showProgress()}>
        <View testID="updates-progress-box" style={{ gap: 6 }}>
          <HorizonStreamBar
            active={true}
            progress={props.progress ? clampPct(props.progress.percent) / 100 : undefined}
            height={2}
          />
          <If when={Boolean(progressMessage())}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>{progressMessage()!}</Text>
              <If when={props.progress !== null}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${clampPct(props.progress!.percent)}%`}
                </Text>
              </If>
            </View>
          </If>
        </View>
      </If>

      <If when={hotLogLines().length > 0}>
        <View testID="updates-hot-steps" style={updateCodeBoxStyle()}>
          <Each of={hotLogLines()} key="index">
            {(step) => (
              <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>{`• ${step()}`}</Text>
            )}
          </Each>
        </View>
      </If>

      <If when={Boolean(brewOutput())}>
        <View testID="updates-brew-output" style={updateCodeBoxStyle()}>
          <If when={Boolean(props.brewResult?.command?.length)}>
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
              {`$ ${props.brewResult!.command.join(" ")}`}
            </Text>
          </If>
          <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>{brewOutput()}</Text>
        </View>
      </If>
    </>
  );
}
