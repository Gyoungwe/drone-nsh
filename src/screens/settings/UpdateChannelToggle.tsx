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
import { HorizonStreamBar, TextShimmer } from "../../motion";
import { Fold, SlidingTabBar, SlidingTabPanel, StatusChip } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { clampPct, formatBytes } from "./helpers";
import { SettingsMetaLine, settingsInsetStyle } from "./SettingsSectionCard";
import { isOfficialColdReleaseWithoutHotManifest, sanitizeUpdateDiagnosticText } from "./update-helpers";
import { formatVersionTag, getChannelDescription } from "./update-summary-model";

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

export function formatShortSha(sha: string | null | undefined): string | null {
  if (!sha) return null;
  const trimmed = sha.trim();
  return trimmed ? trimmed.slice(0, 7) : null;
}

export function formatUpdateVersion(version: string | null | undefined): string {
  return formatVersionTag(version);
}

const denseSubtle = () => ({ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle });
const monoMuted = () => ({
  fontSize: TYPOGRAPHY.fontSize.dense,
  fontFamily: "monospace",
  color: palette().inkMuted,
});
export const updateCodeBoxStyle = () => ({ ...settingsInsetStyle(), padding: 10, gap: 4 });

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
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted }}>
          {props.isZh ? "更新方式" : "Update Channel"}
        </Text>
        <SlidingTabBar<UpdateChannel>
          testID="updates-channel-segmented"
          size="sm"
          ariaLabel={props.isZh ? "更新方式" : "Update Channel"}
          value={props.channel}
          onChange={(next) => {
            if (!props.disabled && next !== props.channel) props.onChange(next);
          }}
          tabs={[
            {
              id: "stable",
              label: props.isZh ? "发版更新（稳定版）" : "Release (Stable)",
              disabled: props.disabled,
              testID: "updates-channel-stable",
            },
            {
              id: "rolling",
              label: props.isZh ? "热更新（实时最新）" : "Hot Updates (Live)",
              disabled: props.disabled,
              testID: "updates-channel-rolling",
            },
          ]}
        />
      </View>
      <SlidingTabPanel tabKey={props.channel}>
        <Text
          testID="updates-channel-hint"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, lineHeight: 18 }}
        >
          {getChannelDescription(props.channel, props.isZh)}
        </Text>
      </SlidingTabPanel>
    </View>
  );
}

/** Rolling-channel facts tucked inside the Technical Details fold. */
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

  return (
    <View testID="updates-check-details" style={updateCodeBoxStyle()}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontWeight: "600",
            color: palette().ink,
            fontVariant: [...TYPOGRAPHY.tabularNums],
          }}
        >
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
          <Text testID="updates-latest-sha" style={denseSubtle()}>{`· ${shortSha()!}`}</Text>
        </If>
        <If when={Boolean(props.result.hasUiBundle)}>
          <Text testID="updates-has-ui-bundle" style={denseSubtle()}>
            {props.isZh ? "· 含 UI + 后端" : "· UI + Backend"}
          </Text>
        </If>
        <If when={Boolean(props.result.minShellVersion && props.result.verified)}>
          <Text testID="updates-min-shell" style={denseSubtle()}>
            {props.isZh
              ? `· 最低客户端 ${formatUpdateVersion(props.result.minShellVersion)}`
              : `· Requires ${formatUpdateVersion(props.result.minShellVersion)}`}
          </Text>
        </If>
        <If when={Boolean(props.result.assetBytes)}>
          <Text style={denseSubtle()}>{`· ${formatBytes(props.result.assetBytes ?? undefined)}`}</Text>
        </If>
      </View>
      <If when={Boolean(sanitizeUpdateDiagnosticText(props.result.releaseNotes, 600, true))}>
        <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, lineHeight: 17 }}>
          {sanitizeUpdateDiagnosticText(props.result.releaseNotes, 600, true)}
        </Text>
      </If>
    </View>
  );
}

export interface UpdateProgressRowProps {
  readonly hotRunning: boolean;
  readonly brewRunning?: boolean;
  readonly isZh?: boolean;
  readonly progress: UpdateProgressEvent | null;
}

export function UpdateProgressRow(props: UpdateProgressRowProps) {
  const showProgress = () =>
    props.hotRunning ||
    Boolean(props.brewRunning) ||
    (props.progress !== null && props.progress.stage !== "done" && props.progress.stage !== "error");
  const progressMessage = () => {
    if (props.progress) {
      const safe = sanitizeUpdateDiagnosticText(props.progress.message, 180);
      if (safe) return safe;
    }
    if (props.brewRunning) {
      return (props.isZh ?? true)
        ? "正在通过 Homebrew 下载并升级客户端，请稍候…"
        : "Upgrading client via Homebrew, please wait...";
    }
    return null;
  };

  return (
    <If when={showProgress()}>
      <View testID="updates-progress-box" style={{ gap: 6 }}>
        <HorizonStreamBar
          active={true}
          progress={props.progress ? clampPct(props.progress.percent) / 100 : undefined}
          height={2}
        />
        <If when={Boolean(progressMessage())}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <TextShimmer
              active={true}
              text={progressMessage()!}
              style={{ flex: 1, minWidth: 0 }}
              textStyle={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted }}
            />
            <If when={props.progress !== null}>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.dense,
                  fontWeight: "600",
                  color: palette().ink,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {`${clampPct(props.progress!.percent)}%`}
              </Text>
            </If>
          </View>
        </If>
      </View>
    </If>
  );
}

export interface UpdateTechnicalDetailsFoldProps {
  readonly status: UpdateStatusSnapshot | null;
  readonly checkResult: UpdateCheckResult | null;
  readonly hotResult: HotUpdateApplyResult | null;
  readonly brewResult: HomebrewUpgradeResult | null;
  readonly isZh: boolean;
}

export function UpdateTechnicalDetailsFold(props: UpdateTechnicalDetailsFoldProps) {
  const brewOutput = () => {
    const r = props.brewResult;
    if (!r) return "";
    const joined = [r.stdout, r.stderr].filter((s) => Boolean(s && s.trim())).join("\n").trim();
    return sanitizeUpdateDiagnosticText(joined, 1200, true);
  };
  const hotLogLines = () => {
    const raw = [...(props.hotResult?.steps ?? [])];
    if (props.hotResult?.activeSlot) raw.push(`slot: ${props.hotResult.activeSlot}`);
    return raw.map((line) => sanitizeUpdateDiagnosticText(line, 240)).filter(Boolean);
  };

  return (
    <Fold
      testID="updates-tech-details-fold"
      triggerTestID="updates-tech-details-trigger"
      summary={props.isZh ? "技术详情" : "Technical Details"}
      defaultOpen={false}
      compactCaret={true}
      contentStyle={{ paddingTop: 6, gap: 8 }}
    >
      <If when={Boolean(props.status)}>
        <SettingsMetaLine
          testID="updates-meta-line"
          items={[
            {
              id: "updates-shell-version",
              text: `${props.isZh ? "客户端" : "Client"} ${formatUpdateVersion(props.status!.shellVersion)}`,
            },
            {
              id: "updates-install-method",
              text: installMethodLabel(props.status!.installMethod, props.isZh),
            },
            {
              id: "updates-active-slot",
              text: `${props.isZh ? "运行版本" : "Active"} ${formatUpdateVersion(props.status!.currentVersion)}`,
            },
            ...rollingMetaItems(props.status!, props.isZh),
          ]}
        />
      </If>

      <If when={props.checkResult !== null}>
        <UpdateCheckDetailsBox result={props.checkResult!} isZh={props.isZh} />
      </If>

      <If when={hotLogLines().length > 0}>
        <View testID="updates-hot-steps" style={updateCodeBoxStyle()}>
          <Each of={hotLogLines()} key="index">
            {(step) => <Text style={monoMuted()}>{`• ${step()}`}</Text>}
          </Each>
        </View>
      </If>

      <If when={Boolean(brewOutput()) || Boolean(props.brewResult?.command?.length)}>
        <View testID="updates-brew-output" style={updateCodeBoxStyle()}>
          <If when={Boolean(props.brewResult?.command?.length)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontFamily: "monospace", color: palette().inkSubtle }}>
              {`$ ${props.brewResult!.command.join(" ")}`}
            </Text>
          </If>
          <If when={Boolean(brewOutput())}>
            <Text style={monoMuted()}>{brewOutput()}</Text>
          </If>
        </View>
      </If>
    </Fold>
  );
}
