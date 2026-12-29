import { cleanup, effect, linkedSignal, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient } from "../../client";
import { fieldStyle, InlineBanner, Segmented, V2Button } from "../../primitives";
import { droneToast } from "../../primitives/ToastHost";
import { accentSoft, CONTROL_HEIGHT, palette, SPACE, TYPOGRAPHY } from "../../theme";
import {
  COMPACTION_SAVE_ERROR_FALLBACK,
  compactionT,
  formatCustomKInput,
  normalizeCompactionTokens,
  parseCompactionCustomInput,
  resolveCompactionMode,
  tokensForPresetMode,
  type CompactionThresholdMode,
} from "./compaction-threshold-model";
import { extractErrorMessage } from "./helpers";
import { settingsDividerStyle } from "./SettingsSectionCard";

export interface CompactionThresholdRowProps {
  readonly client: DroneClient;
  readonly autoCompact: boolean;
  readonly value: number | null;
  readonly onChange: (next: number | null) => void;
}

/** User-configurable auto-compaction trigger cap row placed directly below the autoCompact switch. */
export function CompactionThresholdRow(props: CompactionThresholdRowProps) {
  let disposed = false;
  let customDirty = false;
  let lastCustomDraft = "";
  let saveSeq = 0;
  let lastConfirmedSeq = 0;
  let lastConfirmedValue: number | null = normalizeCompactionTokens(props.value);
  let hasOptimisticInFlight = false;

  const manualCustomOpen = signal(false);
  const customDraft = linkedSignal<string>(() => {
    const nextValue = normalizeCompactionTokens(props.value);
    if (customDirty) return lastCustomDraft;
    const synced = resolveCompactionMode(nextValue) === "custom" ? formatCustomKInput(nextValue) : "";
    lastCustomDraft = synced;
    return synced;
  });
  const localError = linkedSignal<string | null>(() => {
    void props.autoCompact;
    return null;
  });
  const savingKind = signal<"preset" | "custom" | null>(null);

  const setDraft = (next: string) => {
    lastCustomDraft = next;
    customDraft.set(next);
  };

  cleanup(() => {
    disposed = true;
    saveSeq += 1;
  });

  effect(() => {
    const nextValue = normalizeCompactionTokens(props.value);
    if (!hasOptimisticInFlight) {
      lastConfirmedValue = nextValue;
    }
  });

  const normalizedValue = () => normalizeCompactionTokens(props.value);
  const isDisabled = () => !props.autoCompact;
  const isCustomSaving = () => savingKind() === "custom";
  const isCustomControlDisabled = () => isDisabled() || isCustomSaving();
  const selectedMode = (): CompactionThresholdMode =>
    manualCustomOpen() ? "custom" : resolveCompactionMode(normalizedValue());
  const parsedDraft = () => parseCompactionCustomInput(customDraft());
  const hasValidChange = () => {
    const parsed = parsedDraft();
    return parsed.ok && parsed.tokens !== normalizedValue();
  };
  const isApplyIdle = () => {
    if (!customDraft().trim()) return true;
    const parsed = parsedDraft();
    return parsed.ok && parsed.tokens === normalizedValue();
  };
  const applyVariant = () => (!isDisabled() && hasValidChange() ? "primary" : "secondary");
  const applyDisabled = () => isCustomControlDisabled() || isApplyIdle();
  const inputSoftFocus = () => ({
    borderColor: palette().primary,
    outlineWidth: 2,
    outlineStyle: "solid" as const,
    outlineColor: accentSoft(),
    outlineOffset: 0,
  });

  const commitThreshold = (targetTokens: number | null, kind: "preset" | "custom") => {
    const seq = ++saveSeq;
    const optimistic = kind === "preset";
    localError.set(null);
    savingKind.set(kind);
    if (optimistic) {
      hasOptimisticInFlight = true;
      props.onChange(targetTokens);
    } else {
      hasOptimisticInFlight = false;
    }

    void Promise.resolve()
      .then(() => props.client.settings.patch({ compactionMaxTriggerTokens: targetTokens }))
      .then(
        (snap) => {
          if (disposed) return;
          const committed =
            snap && "compactionMaxTriggerTokens" in snap
              ? normalizeCompactionTokens(snap.compactionMaxTriggerTokens)
              : targetTokens;
          if (seq > lastConfirmedSeq) {
            lastConfirmedSeq = seq;
            lastConfirmedValue = committed;
          }
          if (seq !== saveSeq) return;
          hasOptimisticInFlight = false;
          savingKind.set(null);
          if (kind === "custom") {
            customDirty = false;
            setDraft(resolveCompactionMode(committed) === "custom" ? formatCustomKInput(committed) : "");
            manualCustomOpen.set(false);
          }
          props.onChange(committed);
          droneToast.push({ title: compactionT("toastSaved"), tone: "success" });
        },
        (err) => {
          if (disposed || seq !== saveSeq) return;
          hasOptimisticInFlight = false;
          savingKind.set(null);
          if (optimistic) props.onChange(lastConfirmedValue);
          localError.set(extractErrorMessage(err, COMPACTION_SAVE_ERROR_FALLBACK.zh, COMPACTION_SAVE_ERROR_FALLBACK.en));
        },
      );
  };

  const handleSelectMode = (next: CompactionThresholdMode) => {
    if (isDisabled()) return;
    localError.set(null);
    if (next === "custom") {
      if (!customDirty && !customDraft().trim()) {
        const current = normalizedValue();
        if (current !== null) setDraft(formatCustomKInput(current));
      }
      manualCustomOpen.set(true);
      return;
    }
    customDirty = false;
    manualCustomOpen.set(false);
    const targetTokens = tokensForPresetMode(next);
    if (targetTokens === undefined) return;
    if (normalizedValue() === targetTokens && savingKind() !== "custom") return;
    commitThreshold(targetTokens, "preset");
  };

  const handleApplyCustom = () => {
    if (applyDisabled()) return;
    const parsed = parsedDraft();
    if (!parsed.ok) {
      localError.set(compactionT("errorRange"));
      return;
    }
    commitThreshold(parsed.tokens, "custom");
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

        <View style={{ flexShrink: 0 }}>
          <Segmented<CompactionThresholdMode>
            testID="settings-compaction-threshold-seg"
            label={compactionT("label")}
            size="sm"
            value={selectedMode()}
            onChange={handleSelectMode}
            options={[
              { value: "auto", label: compactionT("optionAuto"), disabled: isDisabled(), testID: "settings-compaction-opt-auto" },
              { value: "240k", label: compactionT("option240k"), disabled: isDisabled(), testID: "settings-compaction-opt-240k" },
              { value: "400k", label: compactionT("option400k"), disabled: isDisabled(), testID: "settings-compaction-opt-400k" },
              { value: "custom", label: compactionT("optionCustom"), disabled: isDisabled(), testID: "settings-compaction-opt-custom" },
            ]}
          />
        </View>
      </View>

      <If when={selectedMode() === "custom"}>
        <View
          testID="settings-compaction-custom-panel"
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: "wrap",
            gap: SPACE.sm,
            paddingTop: SPACE.xs,
            opacity: isDisabled() ? 0.55 : 1,
          }}
        >
          <Input
            testID="settings-compaction-custom-input"
            focusStyle={inputSoftFocus()}
            focusVisibleStyle={inputSoftFocus()}
            value={customDraft()}
            disabled={isCustomControlDisabled()}
            placeholder={compactionT("customPlaceholder")}
            accessibilityLabel={compactionT("inputA11y")}
            autoComplete="off"
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="done"
            submitBehavior="blurAndSubmit"
            onChange={(e) => {
              customDirty = true;
              setDraft(e.value);
              localError.set(null);
            }}
            onSubmit={handleApplyCustom}
            style={{
              ...fieldStyle({ density: "compact", tone: "canvas" }),
              width: 92,
              fontVariant: [...TYPOGRAPHY.tabularNums],
            }}
          />
          <Text testID="settings-compaction-custom-unit" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {compactionT("unitSuffix")}
          </Text>
          <V2Button
            testID="settings-compaction-custom-apply"
            variant={applyVariant()}
            size="sm"
            height={CONTROL_HEIGHT.sm}
            disabled={applyDisabled()}
            busy={isCustomSaving()}
            onPress={handleApplyCustom}
          >
            {isCustomSaving() ? compactionT("applyingBtn") : compactionT("applyBtn")}
          </V2Button>
          <Text testID="settings-compaction-range-hint" style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {compactionT("rangeHint")}
          </Text>
        </View>
      </If>

      <If when={localError() !== null}>
        <InlineBanner testID="settings-compaction-threshold-error" tone="err" title={localError()!} />
      </If>
    </View>
  );
}
