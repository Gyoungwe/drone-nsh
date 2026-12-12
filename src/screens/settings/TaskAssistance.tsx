import type { ViewRef } from "nsh";
import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, FastBrainStatus } from "../../client";
import { InlineBanner, Segmented, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { settingsT as t } from "./strings";

type Choice = NonNullable<FastBrainStatus["mode"]> | "off";

export function TaskAssistance(props: {
  client: DroneClient;
  connected: boolean;
  onStatusChange?: (status: FastBrainStatus) => void;
}) {
  const keyError = signal<ViewRef | null>(null);
  const status = signal<FastBrainStatus | null>(null);
  const busy = signal(false);
  const error = signal<"read" | "write" | "empty" | null>(null);
  const retry = signal(0);
  let generation = 0;

  const accept = ({ installed, mode, keySet }: FastBrainStatus) => {
    const next = { installed, mode, keySet };
    status.set(next);
    props.onStatusChange?.(next);
  };

  effect(() => {
    retry();
    const client = props.client;
    const seq = ++generation;
    status.set(null);
    busy.set(false);
    error.set(null);
    if (!props.connected) return;
    void client.settings.getFastBrain().then(result => {
      if (seq === generation) accept(result);
    }).catch(() => {
      if (seq === generation) error.set("read");
    });
    return () => { generation++; };
  });

  const update = (request: Promise<FastBrainStatus>) => {
    const seq = generation;
    busy.set(true);
    error.set(null);
    void request.then(result => {
      if (seq === generation) accept(result);
    }).catch(() => {
      // A provider error can contain credential material. Never render it.
      if (seq === generation) error.set("write");
    }).finally(() => {
      if (seq === generation) busy.set(false);
    });
  };

  const choose = (choice: Choice) => {
    const mode = choice === "off" ? null : choice;
    if (busy() || !status()?.installed || status()?.mode === mode) return;
    update(props.client.settings.setFastBrainMode(mode));
  };

  const needsKey = () => status()?.mode === "jev" && !status()?.keySet;
  const hint = () => ({ fontSize: 12, color: palette().inkMuted, lineHeight: 18 });

  return (
    <View style={{ gap: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{t("sectionFastBrain")}</Text>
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
        <Segmented<Choice> testID="assistance-mode" label={t("sectionFastBrain")}
          value={status()?.mode ?? "off"} onChange={choose}
          options={[
            { value: "off", label: t("assistanceOff"), disabled: busy() },
            { value: "local", label: t("assistanceLocal"), disabled: busy() },
            { value: "jev", label: t("assistanceJev"), disabled: busy() },
          ]} />
        <If when={status()?.mode === "jev"}>
          <If when={status()?.keySet}>
            <View style={{ flexDirection: "row", gap: 12, alignItems: "center" }}>
              <Text testID="assistance-key-set" style={hint()}>{t("assistanceKeySaved")}</Text>
              <V2Button testID="assistance-key-clear" variant="secondary" size="sm" disabled={busy()}
                onPress={() => update(props.client.settings.setFastBrainKey(null))}>
                {t("assistanceKeyClear")}
              </V2Button>
            </View>
          </If>
          {/* Only the native masked input owns the text. Unmount it on every submission. */}
          <If when={!status()?.keySet && !busy()}>
            <View style={{ gap: 6, maxWidth: 460 }}>
              <Text style={hint()}>{t("assistanceKeyHint")}</Text>
              <Input testID="assistance-key" accessibilityDescribedBy={error() ? keyError() : null} accessibilityLabel={t("assistanceKeyInput")}
                masked={true} autoComplete="off" autoCorrect={false} autoCapitalize="none"
                returnKeyType="done" submitBehavior="blurAndSubmit"
                onSubmit={({ text }) => {
                  if (busy() || !needsKey()) return;
                  if (!text.trim()) { error.set("empty"); return; }
                  update(props.client.settings.setFastBrainKey(text.trim()));
                }}
                style={{ height: 36, borderRadius: RADIUS.control, paddingHorizontal: 10,
                  borderWidth: 1, borderColor: palette().borderStrong, color: palette().ink }} />
            </View>
          </If>
        </If>
      </If>
      <If when={Boolean(error())}>
        <InlineBanner bannerRef={node => keyError.set(node)} testID="assistance-error" tone="warn"
          title={error() === "empty" ? t("assistanceKeyEmpty") :
            error() === "read" ? t("assistanceError") : t("assistanceSaveError")} />
        <If when={error() === "read"}>
          <V2Button testID="assistance-retry" variant="secondary" size="sm" onPress={() => retry.update(n => n + 1)}>
            {t("assistanceRetry")}
          </V2Button>
        </If>
      </If>
    </View>
  );
}
