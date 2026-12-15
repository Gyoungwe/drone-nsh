import type { ViewRef } from "nsh";
import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, FastBrainStatus, LocalLayaStatusView, LocalLayaUpdateCheckResult } from "../../client";
import { language } from "../../i18n";
import {
  fieldStyle,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  StatusChip,
  UiIcon,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  clampPct,
  extractErrorMessage,
  formatBytes,
  normalizeLocalLayaStatus,
  type NormalizedLocalLayaStatus,
} from "./helpers";
import { settingsT as t } from "./strings";
import { TaskAssistanceAdvancedFold } from "./TaskAssistanceAdvancedFold";

type Choice = NonNullable<FastBrainStatus["mode"]> | "off";

export function TaskAssistance(props: {
  client: DroneClient;
  connected: boolean;
  onStatusChange?: (status: FastBrainStatus) => void;
}) {
  const keyError = signal<ViewRef | null>(null);
  const status = signal<FastBrainStatus | null>(null);
  const localLaya = signal<NormalizedLocalLayaStatus | null>(null);
  const busy = signal(false);
  const layaAction = signal<"install" | "cancel" | "check-update" | "apply-update" | "other" | null>(null);
  const layaBusy = () => layaAction() !== null;
  const layaUpdateCheck = signal<LocalLayaUpdateCheckResult | null>(null);
  const layaNotice = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const testing = signal(false);
  const testResult = signal<{ tone: "ok" | "err"; text: string } | null>(null);
  const error = signal<"read" | "write" | "empty" | null>(null);
  const layaError = signal<string | null>(null);
  const retry = signal(0);
  let generation = 0;

  const accept = (result: FastBrainStatus, seq = generation) => {
    const next: FastBrainStatus = { ...result };
    status.set(next);
    if (result.localLaya) {
      localLaya.set(normalizeLocalLayaStatus(result.localLaya));
    } else if (result.mode === "local" && !localLaya() && props.client.settings.getLocalLayaStatus) {
      void props.client.settings
        .getLocalLayaStatus()
        .then((laya) => {
          if (seq === generation) localLaya.set(normalizeLocalLayaStatus(laya));
        })
        .catch(() => {});
    }
    props.onStatusChange?.(next);
  };

  effect(() => {
    retry();
    const client = props.client;
    const seq = ++generation;
    status.set(null);
    busy.set(false);
    error.set(null);
    layaError.set(null);
    layaUpdateCheck.set(null);
    layaNotice.set(null);
    testResult.set(null);
    if (!props.connected) return;
    void client.settings
      .getFastBrain()
      .then((result) => {
        if (seq !== generation) return;
        accept(result);
        if (!result.localLaya && client.settings.getLocalLayaStatus) {
          void client.settings
            .getLocalLayaStatus()
            .then((laya) => {
              if (seq === generation) localLaya.set(normalizeLocalLayaStatus(laya));
            })
            .catch((err) => {
              if (seq === generation) {
                layaError.set(extractErrorMessage(err, "读取本地模型状态失败", "Failed to read local model status"));
              }
            });
        }
      })
      .catch(() => {
        if (seq === generation) error.set("read");
      });
    return () => {
      generation++;
    };
  });

  // Subscribe to real-time local_laya_progress events
  effect(() => {
    const client = props.client;
    if (!props.connected || !client.events?.subscribe) return;
    const unsub = client.events.subscribe((event) => {
      if (event.type !== "local_laya_progress") return;
      if (event.status) {
        localLaya.set(normalizeLocalLayaStatus(event.status));
        return;
      }
      localLaya.update((prev) =>
        normalizeLocalLayaStatus({
          installed: prev?.installed ?? false,
          state: event.state ?? prev?.state ?? "downloading",
          modelId: prev?.modelId ?? "drone-laya-zh-en-v1",
          dir: prev?.dir,
          repoId: prev?.repoId ?? "Gyoungwe/drone-laya-zh-en-v1",
          fileName: event.fileName ?? prev?.fileName,
          percent: event.percent ?? prev?.percent,
          downloadedBytes: event.downloadedBytes ?? prev?.downloadedBytes,
          totalBytes: event.totalBytes ?? prev?.totalBytes,
          error: event.error,
        }),
      );
    });
    return () => unsub();
  });

  const update = (request: Promise<FastBrainStatus>) => {
    const seq = generation;
    busy.set(true);
    error.set(null);
    testResult.set(null);
    void request
      .then((result) => {
        if (seq === generation) accept(result);
      })
      .catch(() => {
        // A provider error can contain credential material. Never render it.
        if (seq === generation) error.set("write");
      })
      .finally(() => {
        if (seq === generation) busy.set(false);
      });
  };

  const choose = (choice: Choice) => {
    const mode = choice === "off" ? null : choice;
    if (busy() || !status()?.installed || status()?.mode === mode) return;
    update(props.client.settings.setFastBrainMode(mode));
  };

  const handleJevModelChange = (model: string) => {
    if (!props.client.settings.setFastBrainModel || busy()) return;
    update(props.client.settings.setFastBrainModel(model));
  };

  const handleTestConnection = async () => {
    if (!props.client.settings.testFastBrain || testing()) return;
    testing.set(true);
    testResult.set(null);
    try {
      const res = await props.client.settings.testFastBrain();
      const text = res.message || res.detail || `${res.latencyMs} ms`;
      testResult.set({
        tone: res.ok ? "ok" : "err",
        text,
      });
    } catch (err) {
      testResult.set({
        tone: "err",
        text: extractErrorMessage(err, "任务辅助连接测试失败", "Task assistance test failed"),
      });
    } finally {
      testing.set(false);
    }
  };

  const runLayaAction = async (
    kind: "install" | "cancel" | "check-update" | "apply-update" | "other",
    action: (() => Promise<LocalLayaStatusView>) | undefined,
    fallbackZh: string,
    fallbackEn: string,
    successNotice?: { zh: string; en: string },
  ) => {
    if (!action) {
      layaError.set(extractErrorMessage("", fallbackZh, fallbackEn));
      return;
    }
    const seq = generation;
    layaAction.set(kind);
    layaError.set(null);
    layaNotice.set(null);
    try {
      const next = await action();
      if (seq !== generation) return;
      const normalized = normalizeLocalLayaStatus(next);
      if (normalized) localLaya.set(normalized);
      if (kind === "apply-update" || kind === "other") {
        layaUpdateCheck.set(null);
      }
      if (successNotice) {
        layaNotice.set({
          tone: "ok",
          text: language() === "zh" ? successNotice.zh : successNotice.en,
        });
      }
    } catch (err) {
      if (seq !== generation) return;
      const code = (err as { code?: unknown } | null)?.code;
      if (code !== "CANCELLED") {
        layaError.set(extractErrorMessage(err, fallbackZh, fallbackEn));
      }
    } finally {
      if (seq === generation && layaAction() === kind) layaAction.set(null);
    }
  };

  const handleCheckLayaUpdate = async () => {
    const check = props.client.settings.checkLocalLayaUpdate;
    if (!check || layaBusy()) return;
    const seq = generation;
    layaAction.set("check-update");
    layaError.set(null);
    layaNotice.set(null);
    try {
      const res = await check();
      if (seq !== generation) return;
      layaUpdateCheck.set(res);
      if (!res.updateAvailable) {
        const ver = res.currentVersion ? ` v${res.currentVersion}` : "";
        const sha = res.currentSha256Short ? ` (${res.currentSha256Short})` : "";
        layaNotice.set({
          tone: "ok",
          text:
            language() === "zh"
              ? `当前本地 Laya 模型已是最新版本${ver}${sha}。`
              : `Local Laya model is already up to date${ver}${sha}.`,
        });
      }
    } catch (err) {
      if (seq !== generation) return;
      layaError.set(
        extractErrorMessage(err, "检查本地 Laya 模型更新失败", "Failed to check local Laya model updates"),
      );
    } finally {
      if (seq === generation && layaAction() === "check-update") layaAction.set(null);
    }
  };

  const isZh = () => language() === "zh";
  const layaSourceLabel = () => {
    const src = localLaya()?.source;
    if (src === "local") return isZh() ? "本地自训" : "Local Custom";
    if (src === "huggingface") return isZh() ? "HF 公开版" : "HF Public";
    return null;
  };

  const needsKey = () => status()?.mode === "jev" && !status()?.keySet;
  const hint = () => ({ fontSize: 12, color: palette().inkMuted, lineHeight: 18 });
  const layaState = () => localLaya()?.state ?? (localLaya()?.installed ? "ready" : "not_installed");
  const jevModelOptions = () =>
    (status()?.availableModels ?? []).map((m) => ({ value: m, label: m }));

  return (
    <View testID="settings-fastbrain-card" style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: palette().ink }}>{t("sectionFastBrain")}</Text>
        <If when={status()?.installed}>
          <StatusChip testID="settings-fastbrain-status" tone={needsKey() ? "warn" : status()?.mode ? "ok" : "idle"}>
            {needsKey() ? t("assistanceKeyNeeded") : status()?.mode ? t("fastBrainOn") : t("fastBrainOff")}
          </StatusChip>
        </If>
      </View>

      <If when={!status() && !error()}>
        <Text style={hint()}>{t("assistanceLoading")}</Text>
      </If>

      <If when={status()?.installed === false}>
        <Text testID="assistance-missing" style={hint()}>{t("assistanceMissing")}</Text>
      </If>

      <If when={status()?.installed}>
        <Text style={hint()}>{t("fastBrainDesc")}</Text>
        <View style={{ alignSelf: "flex-start" }}>
          <Segmented<Choice>
            testID="assistance-mode"
            label={t("sectionFastBrain")}
            value={status()?.mode ?? "off"}
            onChange={choose}
            options={[
              { value: "off", label: t("assistanceOff"), disabled: busy() },
              { value: "local", label: t("assistanceLocal"), disabled: busy() },
              { value: "jev", label: t("assistanceJev"), disabled: busy() },
            ]}
          />
        </View>

        {/* Local Model (Laya) HuggingFace One-Click Install / Progress / Ready Panel */}
        <If when={status()?.mode === "local"}>
          <View
            testID="settings-local-laya-panel"
            style={{
              backgroundColor: palette().surface,
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              padding: 12,
              gap: 10,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <StatusChip
                  testID="laya-status-chip"
                  tone={
                    layaState() === "ready"
                      ? "ok"
                      : layaState() === "downloading"
                        ? "working"
                        : layaState() === "error"
                          ? "err"
                          : "idle"
                  }
                >
                  {layaState() === "ready"
                    ? t("layaReadyBadge")
                    : layaState() === "downloading"
                      ? t("layaDownloadingBadge")
                      : layaState() === "error"
                        ? t("layaErrorBadge")
                        : t("layaNotInstalledBadge")}
                </StatusChip>
                <MetaTag>{localLaya()?.modelId ?? "drone-laya-zh-en-v1"}</MetaTag>
              </View>
            </View>

            {/* Not Installed / Error */}
            <If when={layaState() === "not_installed" || layaState() === "error"}>
              <View style={{ gap: 8 }}>
                <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                  {t("layaModelHint")}
                </Text>
                <If when={Boolean(localLaya()?.error)}>
                  <InlineBanner tone="err" title={localLaya()!.error!} />
                </If>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <V2Button
                    testID="laya-install-btn"
                    variant="primary"
                    size="sm"
                    disabled={layaBusy()}
                    onPress={() =>
                      void runLayaAction(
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
                    disabled={layaBusy()}
                    onPress={() =>
                      void runLayaAction(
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
            <If when={layaState() === "downloading"}>
              <View testID="laya-download-progress" style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkMuted }}>
                    {localLaya()?.fileName ?? "model.gguf"}
                  </Text>
                  <Text style={{ fontSize: 11, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                    {`${clampPct(localLaya()?.percent ?? 0)}%${
                      localLaya()?.totalBytes
                        ? ` · ${formatBytes(localLaya()?.downloadedBytes)} / ${formatBytes(localLaya()?.totalBytes)}`
                        : ""
                    }`}
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: RADIUS.pill, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
                  <View
                    style={{
                      height: 6,
                      width: `${clampPct(localLaya()?.percent ?? 0)}%`,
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
                    disabled={layaAction() === "cancel"}
                    onPress={() =>
                      void runLayaAction(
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
            <If when={layaState() === "ready"}>
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <If when={layaSourceLabel() !== null}>
                    <MetaTag testID="laya-source-tag" tone="accent">
                      {layaSourceLabel()!}
                    </MetaTag>
                  </If>
                  <If when={Boolean(localLaya()?.installedVersion)}>
                    <MetaTag testID="laya-version-tag">
                      {`v${localLaya()!.installedVersion!}`}
                    </MetaTag>
                  </If>
                  <If when={Boolean(localLaya()?.installedSha256Short)}>
                    <MetaTag testID="laya-sha-tag">
                      {`sha256:${localLaya()!.installedSha256Short!}`}
                    </MetaTag>
                  </If>
                </View>
                <If when={Boolean(localLaya()?.dir)}>
                  <Text style={{ fontSize: 11, fontFamily: "monospace", color: palette().inkSubtle }}>
                    {localLaya()!.dir!}
                  </Text>
                </If>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <If when={Boolean(props.client.settings.checkLocalLayaUpdate)}>
                    <V2Button
                      testID="laya-check-update-btn"
                      variant="secondary"
                      size="xs"
                      busy={layaAction() === "check-update"}
                      disabled={layaBusy()}
                      onPress={() => void handleCheckLayaUpdate()}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        <UiIcon name="refresh-cw" size={11} color={palette().inkMuted} />
                        <Text style={{ fontSize: 11, color: palette().ink }}>
                          {layaAction() === "check-update"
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
                      disabled={layaBusy()}
                      onPress={() =>
                        void runLayaAction(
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
                    disabled={testing() || layaBusy()}
                    onPress={() => void handleTestConnection()}
                  >
                    {testing() ? t("fastBrainTestingBtn") : t("fastBrainTestBtn")}
                  </V2Button>
                  <V2Button
                    testID="laya-uninstall-btn"
                    variant="ghost"
                    size="xs"
                    disabled={layaBusy()}
                    onPress={() =>
                      void runLayaAction(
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

                {/* Update available comparison panel */}
                <If when={Boolean(layaUpdateCheck()?.updateAvailable)}>
                  <View
                    testID="laya-update-available-panel"
                    style={{
                      borderRadius: RADIUS.control,
                      borderWidth: 1,
                      borderColor: palette().borderStrong,
                      backgroundColor: palette().surfaceSubtle,
                      padding: 10,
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
                          {`${layaUpdateCheck()!.currentVersion ? `v${layaUpdateCheck()!.currentVersion}` : "-"}${
                            layaUpdateCheck()!.currentSha256Short ? ` (${layaUpdateCheck()!.currentSha256Short})` : ""
                          } → ${layaUpdateCheck()!.latestVersion ? `v${layaUpdateCheck()!.latestVersion}` : "-"}${
                            layaUpdateCheck()!.latestSha256Short ? ` (${layaUpdateCheck()!.latestSha256Short})` : ""
                          }`}
                        </Text>
                        <If when={Boolean(layaUpdateCheck()!.releaseNotes)}>
                          <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                            {layaUpdateCheck()!.releaseNotes!}
                          </Text>
                        </If>
                      </View>
                      <If when={Boolean(props.client.settings.updateLocalLaya)}>
                        <V2Button
                          testID="laya-apply-update-btn"
                          variant="primary"
                          size="xs"
                          busy={layaAction() === "apply-update"}
                          disabled={layaBusy()}
                          onPress={() =>
                            void runLayaAction(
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
                          {layaAction() === "apply-update"
                            ? (isZh() ? "正在更新…" : "Updating…")
                            : (isZh() ? "立即更新模型" : "Update model now")}
                        </V2Button>
                      </If>
                    </View>
                  </View>
                </If>

                <If when={layaNotice() !== null}>
                  <InlineBanner
                    testID="laya-update-notice"
                    tone={layaNotice()!.tone}
                    title={layaNotice()!.text}
                  />
                </If>
              </View>
            </If>

            <If when={layaError() !== null}>
              <InlineBanner
                testID="laya-error-banner"
                tone="err"
                title={layaError()!}
              />
            </If>
          </View>
        </If>

        {/* Jev Key + Model Selector + Test Connection */}
        <If when={status()?.mode === "jev"}>
          <View
            testID="settings-jev-panel"
            style={{
              backgroundColor: palette().surface,
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              padding: 12,
              gap: 10,
            }}
          >
            <If when={status()?.keySet}>
              <View style={{ flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                <StatusChip testID="assistance-key-set" tone="ok">
                  {t("assistanceKeySaved")}
                </StatusChip>
                <V2Button
                  testID="assistance-key-clear"
                  variant="ghost"
                  size="xs"
                  disabled={busy()}
                  onPress={() => update(props.client.settings.setFastBrainKey(null))}
                >
                  {t("assistanceKeyClear")}
                </V2Button>
                <V2Button
                  testID="fastbrain-test-btn"
                  variant="secondary"
                  size="xs"
                  disabled={testing() || busy()}
                  onPress={() => void handleTestConnection()}
                >
                  {testing() ? t("fastBrainTestingBtn") : t("fastBrainTestBtn")}
                </V2Button>
              </View>
            </If>

            {/* Only the native masked input owns the text. Unmount it on every submission. */}
            <If when={!status()?.keySet && !busy()}>
              <View style={{ gap: 6, maxWidth: 440 }}>
                <Text style={hint()}>{t("assistanceKeyHint")}</Text>
                <Input
                  testID="assistance-key"
                  accessibilityDescribedBy={error() ? keyError() : null}
                  accessibilityLabel={t("assistanceKeyInput")}
                  masked={true}
                  autoComplete="off"
                  autoCorrect={false}
                  autoCapitalize="none"
                  returnKeyType="done"
                  submitBehavior="blurAndSubmit"
                  onSubmit={({ text }) => {
                    if (busy() || !needsKey()) return;
                    if (!text.trim()) {
                      error.set("empty");
                      return;
                    }
                    update(props.client.settings.setFastBrainKey(text.trim()));
                  }}
                  style={fieldStyle()}
                />
              </View>
            </If>

            {/* Jev Model Selector */}
            <If when={jevModelOptions().length > 0}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                  {t("fastBrainJevModelLabel")}
                </Text>
                <Select
                  testID="fastbrain-jev-model-select"
                  label={t("fastBrainJevModelLabel")}
                  size="sm"
                  triggerWidth={220}
                  disabled={busy()}
                  value={status()?.model ?? jevModelOptions()[0]?.value ?? null}
                  options={jevModelOptions()}
                  onChange={handleJevModelChange}
                />
              </View>
            </If>
          </View>
        </If>

        <If when={testResult() !== null}>
          <InlineBanner
            testID="fastbrain-test-result"
            tone={testResult()!.tone}
            title={testResult()!.text}
          />
        </If>

        <TaskAssistanceAdvancedFold
          client={props.client}
          status={status()!}
          busy={busy()}
          onStatusUpdated={(updated) => { if (props.connected) accept(updated); }}
        />
      </If>

      <If when={Boolean(error())}>
        <InlineBanner
          bannerRef={(node) => keyError.set(node)}
          testID="assistance-error"
          tone="warn"
          title={
            error() === "empty"
              ? t("assistanceKeyEmpty")
              : error() === "read"
                ? t("assistanceError")
                : t("assistanceSaveError")
          }
        />
        <If when={error() === "read"}>
          <V2Button
            testID="assistance-retry"
            variant="secondary"
            size="sm"
            onPress={() => retry.update((n) => n + 1)}
          >
            {t("assistanceRetry")}
          </V2Button>
        </If>
      </If>
    </View>
  );
}
