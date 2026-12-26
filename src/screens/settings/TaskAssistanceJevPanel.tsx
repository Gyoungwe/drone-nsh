import type { ViewRef } from "nsh";
import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, FastBrainStatus } from "../../client";
import { fieldStyle, inputFocusStyle, Select, StatusChip, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { settingsInsetStyle } from "./SettingsSectionCard";
import { settingsT as t } from "./strings";

export interface TaskAssistanceJevPanelProps {
  readonly client: DroneClient;
  readonly status: FastBrainStatus;
  readonly busy: boolean;
  readonly testing: boolean;
  readonly needsKey: boolean;
  readonly hasError: boolean;
  readonly errorRef: ViewRef | null;
  readonly onUpdate: (request: Promise<FastBrainStatus>) => void;
  readonly onEmptyKey: () => void;
  readonly onTestConnection: () => void;
  readonly onModelChange: (model: string) => void;
}

/** Jev key entry, model selector and connection test, as a borderless inset inside the task-assistance card. */
export function TaskAssistanceJevPanel(props: TaskAssistanceJevPanelProps) {
  const hint = () => ({ fontSize: 12, color: palette().inkMuted, lineHeight: 18 });
  const modelOptions = () => (props.status.availableModels ?? []).map((m) => ({ value: m, label: m }));

  return (
    <View testID="settings-jev-panel" style={{ ...settingsInsetStyle(), gap: 10 }}>
      <If when={Boolean(props.status.keySet)}>
        <View style={{ flexDirection: "row", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <StatusChip testID="assistance-key-set" tone="ok">
            {t("assistanceKeySaved")}
          </StatusChip>
          <V2Button
            testID="assistance-key-clear"
            variant="ghost"
            size="xs"
            disabled={props.busy}
            onPress={() => props.onUpdate(props.client.settings.setFastBrainKey(null))}
          >
            {t("assistanceKeyClear")}
          </V2Button>
          <V2Button
            testID="fastbrain-test-btn"
            variant="secondary"
            size="xs"
            disabled={props.testing || props.busy}
            onPress={props.onTestConnection}
          >
            {props.testing ? t("fastBrainTestingBtn") : t("fastBrainTestBtn")}
          </V2Button>
        </View>
      </If>

      {/* Only the native masked input owns the text. Unmount it on every submission. */}
      <If when={!props.status.keySet && !props.busy}>
        <View style={{ gap: 6, maxWidth: 440 }}>
          <Text style={hint()}>{t("assistanceKeyHint")}</Text>
          <Input focusVisibleStyle={inputFocusStyle()}
            testID="assistance-key"
            accessibilityDescribedBy={props.hasError ? props.errorRef : null}
            accessibilityLabel={t("assistanceKeyInput")}
            masked={true}
            autoComplete="off"
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            onSubmit={({ text }) => {
              if (props.busy || !props.needsKey) return;
              if (!text.trim()) {
                props.onEmptyKey();
                return;
              }
              props.onUpdate(props.client.settings.setFastBrainKey(text.trim()));
            }}
            style={fieldStyle()}
          />
        </View>
      </If>

      <If when={modelOptions().length > 0}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
          <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
            {t("fastBrainJevModelLabel")}
          </Text>
          <Select
            testID="fastbrain-jev-model-select"
            label={t("fastBrainJevModelLabel")}
            size="sm"
            triggerWidth={220}
            disabled={props.busy}
            value={props.status.model ?? modelOptions()[0]?.value ?? null}
            options={modelOptions()}
            onChange={props.onModelChange}
          />
        </View>
      </If>
    </View>
  );
}
