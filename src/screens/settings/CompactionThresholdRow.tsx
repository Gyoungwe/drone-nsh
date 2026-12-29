import { linkedSignal, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient } from "../../client";
import { fieldStyle, InlineBanner, inputFocusStyle, Segmented, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import {
  COMPACTION_SAVE_ERROR_FALLBACK,
  compactionT,
  formatCustomKInput,
  parseCompactionCustomInput,
  resolveCompactionMode,
  tokensForPresetMode,
  type CompactionThresholdMode,
} from "./compaction-threshold-model";
import { extractErrorMessage } from "./helpers";
import { settingsDividerStyle, settingsInsetStyle } from "./SettingsSectionCard";

export interface CompactionThresholdRowProps {
  readonly client: DroneClient;
  readonly autoCompact: boolean;
  readonly value: number | null;
  readonly onChange: (next: number | null) => void;
}

/** User-configurable auto-compaction trigger cap row placed directly below the autoCompact switch. */
export function CompactionThresholdRow(props: CompactionThresholdRowProps) {
  const manualCustomOpen = signal(false);
  const customDraft = linkedSignal(() =>
    resolveCompactionMode(props.value) === "custom" ? formatCustomKInput(props.value) : "",
  );
  const localError = signal<string | null>(null);
  const saving = signal(false);
  let saveSeq = 0;

  const isDisabled = () => !props.autoCompact;
  const isControlDisabled = () => isDisabled() || saving();
  const selectedMode = (): CompactionThresholdMode =>
    manualCustomOpen() ? "custom" : resolveCompactionMode(props.value);

  const commitThreshold = (targetTokens: number | null, optimistic: boolean) => {
    const seq = ++saveSeq;
    const prev = props.value ?? null;
    localError.set(null);
    saving.set(true);
    if (optimistic) props.onChange(targetTokens);

    void props.client.settings.patch({ compactionMaxTriggerTokens: targetTokens }).then(
      (snap) => {
        if (seq !== saveSeq) return;
        saving.set(false);
        const committed =
          snap && "compactionMaxTriggerTokens" in snap
            ? (snap.compactionMaxTriggerTokens ?? null)
            : targetTokens;
        props.onChange(committed);
        if (resolveCompactionMode(committed) === "custom") customDraft.set(formatCustomKInput(committed));
        manualCustomOpen.set(false);
        droneToast.push({ title: compactionT("toastSaved"), tone: "success" });
      },
      (err) => {
        if (seq !== saveSeq) return;
        saving.set(false);
        if (optimistic) props.onChange(prev);
        localError.set(extractErrorMessage(err, COMPACTION_SAVE_ERROR_FALLBACK.zh, COMPACTION_SAVE_ERROR_FALLBACK.en));
      },
    );
  };

  const handleSelectMode = (next: CompactionThresholdMode) => {
    if (isControlDisabled()) return;
    localError.set(null);
    if (next === "custom") {
      if (!customDraft().trim() && props.value !== null && props.value > 0) {
        customDraft.set(formatCustomKInput(props.value));
      }
      manualCustomOpen.set(true);
      return;
    }
    manualCustomOpen.set(false);
    const targetTokens = tokensForPresetMode(next);
    if (targetTokens === undefined || (props.value ?? null) === targetTokens) return;
    commitThreshold(targetTokens, true);
  };

  const handleApplyCustom = () => {
    if (isControlDisabled()) return;
    const parsed = parseCompactionCustomInput(customDraft());
    if (!parsed.ok) {
      localError.set(compactionT("errorRange"));
      return;
    }
    commitThreshold(parsed.tokens, false);
  };

  return (
    <View testID="settings-compaction-threshold-row" style={{ gap: SPACE.sm, ...settingsDividerStyle() }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: SPACE.md }}>
        <View style={{ flex: 1, minWidth: 220, gap: SPACE.xxs }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: isDisabled() ? palette().inkMuted : palette().ink }}>
            {compactionT("label")}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, lineHeight: 16 }}>
            {compactionT("desc")}
          </Text>
          <If when={isDisabled()}>
            <Text testID="settings-compaction-disabled-hint" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkMuted, lineHeight: 16 }}>
              {compactionT("disabledHint")}
            </Text>
          </If>
        </View>

        <Segmented<CompactionThresholdMode>
          testID="settings-compaction-threshold-seg"
          label={compactionT("label")}
          size="sm"
          value={selectedMode()}
          onChange={handleSelectMode}
          options={[
            { value: "auto", label: compactionT("optionAuto"), disabled: isControlDisabled(), testID: "settings-compaction-opt-auto" },
            { value: "240k", label: compactionT("option240k"), disabled: isControlDisabled(), testID: "settings-compaction-opt-240k" },
            { value: "400k", label: compactionT("option400k"), disabled: isControlDisabled(), testID: "settings-compaction-opt-400k" },
            { value: "custom", label: compactionT("optionCustom"), disabled: isControlDisabled(), testID: "settings-compaction-opt-custom" },
          ]}
        />
      </View>

      <If when={selectedMode() === "custom"}>
        <View testID="settings-compaction-custom-panel" style={{ ...settingsInsetStyle(), gap: SPACE.xs, opacity: isDisabled() ? 0.55 : 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: SPACE.sm }}>
            <Input
              testID="settings-compaction-custom-input"
              focusVisibleStyle={inputFocusStyle()}
              value={customDraft()}
              disabled={isControlDisabled()}
              placeholder={compactionT("customPlaceholder")}
              accessibilityLabel={compactionT("inputA11y")}
              autoComplete="off"
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              onChange={(e) => {
                customDraft.set(e.value);
                localError.set(null);
              }}
              onSubmit={handleApplyCustom}
              style={{ ...fieldStyle({ density: "compact", tone: "canvas" }), width: 108 }}
            />
            <Text testID="settings-compaction-custom-unit" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {compactionT("unitSuffix")}
            </Text>
            <V2Button testID="settings-compaction-custom-apply" variant="primary" size="sm" disabled={isControlDisabled()} busy={saving()} onPress={handleApplyCustom}>
              {saving() ? compactionT("applyingBtn") : compactionT("applyBtn")}
            </V2Button>
            <Text testID="settings-compaction-range-hint" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {compactionT("rangeHint")}
            </Text>
          </View>
        </View>
      </If>

      <If when={localError() !== null}>
        <InlineBanner testID="settings-compaction-threshold-error" tone="err" title={localError()!} />
      </If>
    </View>
  );
}
