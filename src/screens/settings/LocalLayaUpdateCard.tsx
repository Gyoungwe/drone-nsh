import { signal, Text, View } from "nsh";
import type { DroneClient, LocalLayaStatusView, LocalLayaUpdateCheckResult } from "../../client";
import { language } from "../../i18n";
import {
  Fold,
  InlineBanner,
  StatusChip,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  clampPct,
  formatBytes,
  type NormalizedLocalLayaStatus,
} from "./helpers";
import { settingsDividerStyle, SettingsMetaLine, settingsInsetStyle } from "./SettingsSectionCard";
import { settingsT as t } from "./strings";

export type LocalLayaActionKind = "install" | "cancel" | "check-update" | "apply-update" | "other";

export interface LocalLayaUpdateCardProps {
  readonly client: DroneClient;
  readonly localLaya: NormalizedLocalLayaStatus | null;
  readonly layaState: string;
  readonly layaAction: LocalLayaActionKind | null;
  readonly layaBusy: boolean;
  readonly layaUpdateCheck: LocalLayaUpdateCheckResult | null;
  readonly layaNotice: { tone: "ok" | "err"; text: string } | null;
  readonly layaError: string | null;
  readonly testing: boolean;
  readonly onRunLayaAction: (
    kind: LocalLayaActionKind,
    fn: (() => Promise<LocalLayaStatusView>) | undefined,
    zhFallback: string,
    enFallback: string,
    successNotice?: { zh: string; en: string },
  ) => Promise<void>;
  readonly onCheckLayaUpdate: () => Promise<void>;
  readonly onTestConnection: () => Promise<void>;
}

export function LocalLayaUpdateCard(props: LocalLayaUpdateCardProps) {
  const isZh = () => language() === "zh";
  const techDetailsOpen = signal(false);
  const layaSourceLabel = () => {
    const src = props.localLaya?.source;
    if (src === "local") return isZh() ? "本地自训" : "Local Custom";
    if (src === "huggingface") return isZh() ? "HF 公开版" : "HF Public";
    return null;
  };

  const readyMetaItems = () => {
    const laya = props.localLaya;
    const items: { id?: string; text: string }[] = [];
    if (layaSourceLabel() !== null) items.push({ id: "laya-source-tag", text: layaSourceLabel()! });
    if (laya?.installedVersion) items.push({ id: "laya-version-tag", text: `v${laya.installedVersion}` });
    return items;
  };

  const hasTechDetails = () =>
    Boolean(props.localLaya?.installedSha256Short || props.localLaya?.dir);

  return (
    <View
      testID="settings-local-laya-panel"
      style={{ ...settingsInsetStyle(), gap: 10 }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <StatusChip
            testID="laya-status-chip"
            tone={
              props.layaState === "ready"
                ? "ok"
                : props.layaState === "downloading"
                  ? "working"
                  : props.layaState === "error"
                    ? "err"
                    : "idle"
            }
          >
            {props.layaState === "ready"
              ? t("layaReadyBadge")
              : props.layaState === "downloading"
                ? t("layaDownloadingBadge")
                : props.layaState === "error"
                  ? t("layaErrorBadge")
                  : t("layaNotInstalledBadge")}
          </StatusChip>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {props.localLaya?.modelId ?? "drone-laya-zh-en-v1"}
          </Text>
        </View>
      </View>

      {/* Not Installed / Error */}
      <If when={props.layaState === "not_installed" || props.layaState === "error"}>
        <View style={{ gap: 8 }}>
          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
            {t("layaModelHint")}
          </Text>
          <If when={Boolean(props.localLaya?.error)}>
            <InlineBanner tone="err" title={props.localLaya!.error!} />
          </If>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <V2Button
              testID="laya-install-btn"
              variant="primary"
              size="sm"
              disabled={props.layaBusy}
              onPress={() =>
                void props.onRunLayaAction(
                  "install",
                  props.client.settings.installLocalLaya,
                  "启动本地模型下载失败",
                  "Failed to start HuggingFace download",
                )
              }
            >
              {t("layaInstallBtn")}
            </V2Button>
            <V2Button
              testID="laya-import-btn"
              variant="secondary"
              size="sm"
              disabled={props.layaBusy}
              onPress={() =>
                void props.onRunLayaAction(
                  "other",
                  () =>
                    props.client.settings.importLocalLayaDir
                      ? props.client.settings.importLocalLayaDir()
                      : Promise.reject(new Error("importLocalLayaDir unavailable")),
                  "导入本地模型目录失败",
                  "Failed to import local model folder",
                )
              }
            >
              {t("layaImportBtn")}
            </V2Button>
          </View>
        </View>
      </If>

      {/* Downloading with real-time progress bar */}
      <If when={props.layaState === "downloading"}>
        <View testID="laya-download-progress" style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
              {props.localLaya?.fileName ?? "model.gguf"}
            </Text>
            <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {`${clampPct(props.localLaya?.percent ?? 0)}%${
                props.localLaya?.totalBytes
                  ? ` · ${formatBytes(props.localLaya?.downloadedBytes)} / ${formatBytes(props.localLaya?.totalBytes)}`
                  : ""
              }`}
            </Text>
          </View>
          <View style={{ height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().border, overflow: "hidden" }}>
            <View
              style={{
                height: 6,
                width: `${clampPct(props.localLaya?.percent ?? 0)}%`,
                backgroundColor: palette().primary,
                borderRadius: RADIUS.pill,
              }}
            />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <V2Button
              testID="laya-cancel-btn"
              variant="secondary"
              size="xs"
              disabled={props.layaAction === "cancel"}
              onPress={() =>
                void props.onRunLayaAction(
                  "cancel",
                  props.client.settings.cancelLocalLayaInstall,
                  "取消下载失败",
                  "Failed to cancel download",
                )
              }
            >
              {t("layaCancelBtn")}
            </V2Button>
          </View>
        </View>
      </If>

      {/* Ready */}
      <If when={props.layaState === "ready"}>
        <View style={{ gap: 8 }}>
          <SettingsMetaLine testID="laya-meta-line" items={readyMetaItems()} />
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <If when={Boolean(props.client.settings.checkLocalLayaUpdate)}>
              <V2Button
                testID="laya-check-update-btn"
                variant="secondary"
                size="xs"
                busy={props.layaAction === "check-update"}
                disabled={props.layaBusy}
                onPress={() => void props.onCheckLayaUpdate()}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <UiIcon name="refresh-cw" size={11} color={palette().inkMuted} />
                  <Text style={{ fontSize: 11, color: palette().ink }}>
                    {props.layaAction === "check-update"
                      ? (isZh() ? "检查中…" : "Checking…")
                      : (isZh() ? "检查 / 更新模型" : "Check / Update model")}
                  </Text>
                </View>
              </V2Button>
            </If>
            <If when={Boolean(props.client.settings.importLocalLayaDir)}>
              <V2Button
                testID="laya-update-local-btn"
                variant="secondary"
                size="xs"
                disabled={props.layaBusy}
                onPress={() =>
                  void props.onRunLayaAction(
                    "other",
                    () =>
                      props.client.settings.importLocalLayaDir
                        ? props.client.settings.importLocalLayaDir()
                        : Promise.reject(new Error("importLocalLayaDir unavailable")),
                    "更新本地自训权重失败",
                    "Failed to switch local model weights",
                    {
                      zh: "已原地更新本地自训权重并热重载。",
                      en: "Switched local custom weights and hot-reloaded.",
                    },
                  )
                }
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <UiIcon name="folder-open" size={11} color={palette().inkMuted} />
                  <Text style={{ fontSize: 11, color: palette().ink }}>
                    {isZh() ? "更新本地权重" : "Update local weights"}
                  </Text>
                </View>
              </V2Button>
            </If>
            <V2Button
              testID="fastbrain-test-btn"
              variant="secondary"
              size="xs"
              disabled={props.testing || props.layaBusy}
              onPress={() => void props.onTestConnection()}
            >
              {props.testing ? t("fastBrainTestingBtn") : t("fastBrainTestBtn")}
            </V2Button>
            <V2Button
              testID="laya-uninstall-btn"
              variant="ghost"
              size="sm"
              icon="trash-2"
              disabled={props.layaBusy}
              onPress={() =>
                void props.onRunLayaAction(
                  "other",
                  props.client.settings.uninstallLocalLaya,
                  "卸载本地模型失败",
                  "Failed to uninstall local model",
                )
              }
            >
              {t("layaUninstallBtn")}
            </V2Button>
          </View>

          <If when={hasTechDetails()}>
            <Fold
              testID="laya-tech-details-fold"
              triggerTestID="laya-tech-details-trigger"
              borderless
              open={techDetailsOpen()}
              onToggle={() => techDetailsOpen.set(!techDetailsOpen())}
              header={
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {isZh() ? "技术详情" : "Technical details"}
                </Text>
              }
            >
              <View testID="laya-tech-details-body" style={{ gap: 4, paddingTop: 4, paddingLeft: 14 }}>
                <If when={Boolean(props.localLaya?.installedSha256Short)}>
                  <Text
                    testID="laya-sha-tag"
                    style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkMuted }}
                  >
                    {`sha256:${props.localLaya?.installedSha256Short ?? ""}`}
                  </Text>
                </If>
                <If when={Boolean(props.localLaya?.dir)}>
                  <Text
                    testID="laya-dir"
                    style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", color: palette().inkSubtle }}
                  >
                    {props.localLaya?.dir ?? ""}
                  </Text>
                </If>
              </View>
            </Fold>
          </If>

          {/* Update available comparison panel */}
          <If when={Boolean(props.layaUpdateCheck?.updateAvailable)}>
            <View
              testID="laya-update-available-panel"
              style={{
                ...settingsDividerStyle(),
                gap: 8,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <View style={{ gap: 2, flex: 1, minWidth: 180 }}>
                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                    {isZh() ? "发现新版 Laya 公开权重" : "New public Laya model available"}
                  </Text>
                  <Text
                    testID="laya-update-diff-text"
                    style={{
                      fontSize: 11,
                      fontFamily: "monospace",
                      color: palette().inkMuted,
                    }}
                  >
                    {`${props.layaUpdateCheck!.currentVersion ? `v${props.layaUpdateCheck!.currentVersion}` : "-"}${
                      props.layaUpdateCheck!.currentSha256Short ? ` (${props.layaUpdateCheck!.currentSha256Short})` : ""
                    } → ${props.layaUpdateCheck!.latestVersion ? `v${props.layaUpdateCheck!.latestVersion}` : "-"}${
                      props.layaUpdateCheck!.latestSha256Short ? ` (${props.layaUpdateCheck!.latestSha256Short})` : ""
                    }`}
                  </Text>
                  <If when={Boolean(props.layaUpdateCheck!.releaseNotes)}>
                    <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                      {props.layaUpdateCheck!.releaseNotes!}
                    </Text>
                  </If>
                </View>
                <If when={Boolean(props.client.settings.updateLocalLaya)}>
                  <V2Button
                    testID="laya-apply-update-btn"
                    variant="primary"
                    size="xs"
                    busy={props.layaAction === "apply-update"}
                    disabled={props.layaBusy}
                    onPress={() =>
                      void props.onRunLayaAction(
                        "apply-update",
                        props.client.settings.updateLocalLaya,
                        "更新本地 Laya 模型失败",
                        "Failed to update local Laya model",
                        {
                          zh: "已原子更新本地 Laya 权重并完成热重启。",
                          en: "Updated local Laya weights and hot-restarted.",
                        },
                      )
                    }
                  >
                    {props.layaAction === "apply-update"
                      ? (isZh() ? "正在更新…" : "Updating…")
                      : (isZh() ? "立即更新模型" : "Update model now")}
                  </V2Button>
                </If>
              </View>
            </View>
          </If>

          <If when={props.layaNotice !== null}>
            <InlineBanner
              testID="laya-update-notice"
              tone={props.layaNotice!.tone}
              title={props.layaNotice!.text}
            />
          </If>
        </View>
      </If>

      <If when={props.layaError !== null}>
        <InlineBanner
          testID="laya-error-banner"
          tone="err"
          title={props.layaError!}
        />
      </If>
    </View>
  );
}
