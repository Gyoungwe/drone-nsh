import type { ViewRef } from "nsh";
import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, FastBrainStatus, LocalLayaStatusView, LocalLayaUpdateCheckResult } from "../../client";
import { language } from "../../i18n";
import {
  fieldStyle,
  InlineBanner,
  Segmented,
  Select,
  StatusChip,
  V2Button,
} from "../../primitives";
import { palette, RADIUS } from "../../theme";
import {
  extractErrorMessage,
  normalizeLocalLayaStatus,
  type NormalizedLocalLayaStatus,
} from "./helpers";
import { LocalLayaUpdateCard } from "./LocalLayaUpdateCard";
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
          <LocalLayaUpdateCard
            client={props.client}
            localLaya={localLaya()}
            layaState={layaState()}
            layaAction={layaAction()}
            layaBusy={layaBusy()}
            layaUpdateCheck={layaUpdateCheck()}
            layaNotice={layaNotice()}
            layaError={layaError()}
            testing={testing()}
            onRunLayaAction={runLayaAction}
            onCheckLayaUpdate={handleCheckLayaUpdate}
            onTestConnection={handleTestConnection}
          />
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
