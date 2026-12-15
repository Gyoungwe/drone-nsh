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
import { MetaTag, Segmented, StatusChip } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { clampPct, formatBytes } from "./helpers";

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

export const updateCodeBoxStyle = () => ({
  backgroundColor: palette().canvas,
  borderRadius: RADIUS.control,
  borderWidth: 1,
  borderColor: palette().border,
  padding: 10,
  gap: 4,
});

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

export interface RollingStatusTagsProps {
  readonly status: UpdateStatusSnapshot;
  readonly isZh: boolean;
}

export function RollingStatusTags(props: RollingStatusTagsProps) {
  const activeSeq = () => props.status.activeSeq ?? 0;
  const shortSha = () => formatShortSha(props.status.activeCommitSha);
  const showRollingMeta = () => props.status.channel === "rolling" || activeSeq() > 0;

  return (
    <If when={showRollingMeta()}>
      <If when={activeSeq() > 0}>
        <MetaTag testID="updates-active-seq">
          {props.isZh ? `热更 #${activeSeq()}` : `Hot #${activeSeq()}`}
        </MetaTag>
      </If>
      <If when={Boolean(shortSha())}>
        <MetaTag testID="updates-active-sha">{shortSha()!}</MetaTag>
      </If>
      <If when={Boolean(props.status.uiHotApplied)}>
        <MetaTag testID="updates-ui-fullstack-tag">
          {props.isZh ? "含 UI + 后端" : "UI + Backend"}
        </MetaTag>
      </If>
    </If>
  );
}

export interface UpdateCheckDetailsBoxProps {
  readonly result: UpdateCheckResult;
  readonly isZh: boolean;
}

export function UpdateCheckDetailsBox(props: UpdateCheckDetailsBoxProps) {
  const shortSha = () => formatShortSha(props.result.latestCommitSha);
  const isRolling = () => props.result.channel === "rolling";

  return (
    <View
      testID="updates-check-details"
      style={{
        backgroundColor: palette().canvas,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        padding: 10,
        gap: 4,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
          {isRolling() && props.result.latestSeq
            ? `${props.isZh ? "主干热更" : "Rolling Hot"} #${props.result.latestSeq}`
            : `${props.isZh ? "最新版本" : "Latest"} ${formatUpdateVersion(props.result.latestVersion)}`}
        </Text>
        <StatusChip testID="updates-verify-chip" tone={props.result.verified ? "ok" : "warn"}>
          {props.result.verified ? (props.isZh ? "Ed25519 已验签" : "Ed25519 Verified") : (props.isZh ? "未验签警告" : "Unverified")}
        </StatusChip>
        <If when={Boolean(shortSha())}>
          <MetaTag testID="updates-latest-sha">{shortSha()!}</MetaTag>
        </If>
        <If when={Boolean(props.result.hasUiBundle)}>
          <MetaTag testID="updates-has-ui-bundle">
            {props.isZh ? "含 UI + 后端" : "UI + Backend"}
          </MetaTag>
        </If>
        <If when={Boolean(props.result.assetBytes)}>
          <MetaTag>{formatBytes(props.result.assetBytes ?? undefined)}</MetaTag>
        </If>
      </View>
      <If when={Boolean(props.result.reason)}>
        <Text testID="updates-check-reason" style={{ fontSize: 12, color: palette().warn, lineHeight: 18 }}>
          {props.result.reason}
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
  readonly progress: UpdateProgressEvent | null;
  readonly hotResult: HotUpdateApplyResult | null;
  readonly brewResult: HomebrewUpgradeResult | null;
}

export function UpdateActivityLogs(props: UpdateActivityLogsProps) {
  const brewOutput = () => {
    const r = props.brewResult;
    return r ? [r.stdout, r.stderr].filter((s) => Boolean(s && s.trim())).join("\n").trim() : "";
  };

  return (
    <>
      <If
        when={
          props.hotRunning ||
          (props.progress !== null && props.progress.stage !== "done" && props.progress.stage !== "error")
        }
      >
        <View testID="updates-progress-box" style={{ gap: 6 }}>
          <HorizonStreamBar
            active={true}
            progress={props.progress ? clampPct(props.progress.percent) / 100 : undefined}
            height={2}
          />
          <If when={props.progress !== null}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
              <Text style={{ fontSize: 11, color: palette().inkMuted }}>{props.progress!.message}</Text>
              <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${clampPct(props.progress!.percent)}%`}
              </Text>
            </View>
          </If>
        </View>
      </If>

      <If when={Boolean(props.hotResult?.steps?.length)}>
        <View testID="updates-hot-steps" style={updateCodeBoxStyle()}>
          <Each of={props.hotResult!.steps} key="index">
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
