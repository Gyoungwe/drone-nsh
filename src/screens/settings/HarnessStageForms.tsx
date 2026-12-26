import { Text, View, type JSX } from "nsh";
import { Input } from "nsh/base";
import type { HarnessConfigSnapshot, HarnessDeliveryStyle, HarnessEvaporationKey, HarnessOverridePayload } from "../../client";
import { fieldStyle, inputFocusStyle, Segmented, Switch, UiIcon } from "../../primitives";
import { palette, TYPOGRAPHY } from "../../theme";
import { builtinPrinciples, EVAPORATION_FIELD_ORDER, evaporationFieldLabel, redlineItems } from "./harness-copy";
import { exceedsMaxChars, HARNESS_MAX_CUSTOM_NOTE_CHARS, validateEvaporationInput } from "./harness-helpers";
import { harnessT, languageLabel, verbosityLabel } from "./harness-strings";
import { CustomizedDot } from "./HarnessPipelineCanvas";
import { settingsInsetStyle } from "./SettingsSectionCard";

/** One settings row: label + baseline note on the left, control on the right, hairline above. */
function StyleRow(props: { testID: string; label: string; note: string; customized: boolean; first?: boolean; children: JSX.Element }) {
  return (
    <View
      testID={props.testID}
      style={{
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        paddingVertical: 12,
        ...(props.first ? {} : { borderTopWidth: 1, borderTopColor: palette().border }),
      }}
    >
      <View style={{ flex: 1, minWidth: 180, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>{props.label}</Text>
          <If when={props.customized}>
            <CustomizedDot testID={`${props.testID}-customized`} label={true} />
          </If>
        </View>
        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{props.note}</Text>
      </View>
      {props.children}
    </View>
  );
}

/** ③ 回复风格: four flat rows, same feel as 外观. */
export function DeliveryStyleForm(props: {
  snapshot: HarnessConfigSnapshot;
  draft: HarnessOverridePayload;
  readOnly: boolean;
  onPatchDraft: (patch: HarnessOverridePayload) => void;
}) {
  const ds = () => props.draft.deliveryStyle ?? {};
  const eff = () => props.snapshot.effective.deliveryStyle;
  const base = () => props.snapshot.builtin.deliveryStyle;
  const patch = (next: Partial<HarnessDeliveryStyle>) => {
    if (!props.readOnly) props.onPatchDraft({ deliveryStyle: { ...ds(), ...next } });
  };
  const note = (value: string) => harnessT("defaultValue", { value });

  return (
    <View testID="harness-style-form">
      <StyleRow testID="harness-style-row-verbosity" first={true} label={harnessT("verbosityLabel")} note={note(verbosityLabel(base().verbosity))} customized={ds().verbosity !== undefined}>
        <Segmented<"concise" | "balanced" | "detailed">
          testID="harness-style-verbosity"
          label={harnessT("verbosityLabel")}
          size="sm"
          value={ds().verbosity ?? eff().verbosity}
          options={[
            { value: "concise", label: harnessT("verbosityConcise"), disabled: props.readOnly, testID: "harness-verbosity-concise" },
            { value: "balanced", label: harnessT("verbosityBalanced"), disabled: props.readOnly, testID: "harness-verbosity-balanced" },
            { value: "detailed", label: harnessT("verbosityDetailed"), disabled: props.readOnly, testID: "harness-verbosity-detailed" },
          ]}
          onChange={(verbosity) => patch({ verbosity })}
        />
      </StyleRow>
      <StyleRow testID="harness-style-row-language" label={harnessT("languageLabel")} note={note(languageLabel(base().language))} customized={ds().language !== undefined}>
        <Segmented<"auto" | "zh" | "en">
          testID="harness-style-language"
          label={harnessT("languageLabel")}
          size="sm"
          value={ds().language ?? eff().language}
          options={[
            { value: "auto", label: harnessT("languageAuto"), disabled: props.readOnly, testID: "harness-lang-auto" },
            { value: "zh", label: harnessT("languageZh"), disabled: props.readOnly, testID: "harness-lang-zh" },
            { value: "en", label: harnessT("languageEn"), disabled: props.readOnly, testID: "harness-lang-en" },
          ]}
          onChange={(language) => patch({ language })}
        />
      </StyleRow>
      <StyleRow
        testID="harness-style-row-evidence"
        label={harnessT("evidenceLabel")}
        note={note(base().includeEvidenceSummary ? harnessT("on") : harnessT("off"))}
        customized={ds().includeEvidenceSummary !== undefined}
      >
        <Switch
          testID="harness-style-evidence"
          disabled={props.readOnly}
          accessibilityLabel={harnessT("evidenceLabel")}
          checked={ds().includeEvidenceSummary ?? eff().includeEvidenceSummary}
          onCheckedChange={(includeEvidenceSummary) => patch({ includeEvidenceSummary })}
        />
      </StyleRow>
      <StyleRow
        testID="harness-style-row-note"
        label={harnessT("customNoteLabel")}
        note={exceedsMaxChars(ds().customNote ?? "", HARNESS_MAX_CUSTOM_NOTE_CHARS) ? harnessT("customNoteErrTooLong") : harnessT("deliveryGuide")}
        customized={Boolean(ds().customNote?.trim())}
      >
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="harness-style-note"
          disabled={props.readOnly}
          value={ds().customNote ?? ""}
          placeholder={eff().customNote || harnessT("customNotePlaceholder")}
          style={{ ...fieldStyle({ density: "compact" }), flexGrow: 1, flexBasis: 280, maxWidth: 420 }}
          onChange={(e) => patch({ customNote: e.value })}
        />
      </StyleRow>
    </View>
  );
}

/** ④ 长文压缩: two-column grid of plain-language fields with default and safe range under each. */
export function EvaporationForm(props: {
  snapshot: HarnessConfigSnapshot;
  numberInputs: Record<string, string>;
  readOnly: boolean;
  onEditNumber: (key: HarnessEvaporationKey, value: string) => void;
}) {
  const keys = () => EVAPORATION_FIELD_ORDER.filter((k) => props.snapshot.evaporationBounds[k] !== undefined);
  return (
    <View testID="harness-evap-grid" style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 16, rowGap: 14 }}>
      <Each of={keys()} key={(k) => k}>
        {(key) => {
          const range = () => props.snapshot.evaporationBounds[key()];
          const raw = () => props.numberInputs[key()] ?? "";
          const err = () => validateEvaporationInput(key(), raw(), props.snapshot.evaporationBounds);
          const fmt = (n: number) => n.toLocaleString("en-US");
          return (
            <View testID={`harness-evap-field-${key()}`} style={{ flexGrow: 1, flexBasis: 260, minWidth: 0, gap: 5 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>{evaporationFieldLabel(key())}</Text>
                <If when={raw().trim().length > 0}>
                  <CustomizedDot testID={`harness-evap-customized-${key()}`} label={true} />
                </If>
              </View>
              <Input focusVisibleStyle={inputFocusStyle()}
                testID={`harness-evap-input-${key()}`}
                disabled={props.readOnly}
                value={raw()}
                placeholder={String(props.snapshot.effective.evaporation[key()])}
                style={{ ...fieldStyle({ density: "compact" }), fontVariant: [...TYPOGRAPHY.tabularNums] }}
                onChange={(e) => props.onEditNumber(key(), e.value)}
              />
              <Text testID={`harness-evap-bounds-${key()}`} style={{ fontSize: 11, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {harnessT("defaultRange", {
                  value: fmt(props.snapshot.builtin.evaporation[key()]),
                  min: fmt(range().min),
                  max: fmt(range().max),
                })}
              </Text>
              <If when={err() !== null}>
                <Text testID={`harness-evap-err-${key()}`} style={{ fontSize: 11, color: palette().warn }}>
                  {err() === "nan" ? harnessT("evapInvalidNum") : harnessT("evapOutOfRange")}
                </Text>
              </If>
            </View>
          );
        }}
      </Each>
    </View>
  );
}

/** Left side of ① 科研规则: the always-on built-in guidelines, as plain bullet points. */
export function BuiltinRulesPanel(props: { snapshot: HarnessConfigSnapshot }) {
  const extra = () => props.snapshot.builtin.promptFragments.filter((f) => f.enabled).map((f) => f.title || f.id);
  return (
    <View testID="harness-builtin-rules" style={settingsInsetStyle()}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <UiIcon name="lock" size={12} color={palette().inkMuted} strokeWidth={1.7} />
        <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>{harnessT("builtinRulesTitle")}</Text>
      </View>
      <Text style={{ fontSize: 11, color: palette().inkSubtle }}>{harnessT("builtinRulesHint")}</Text>
      <Each of={[...builtinPrinciples(), ...extra()]} key={(_, i) => i}>
        {(line) => <Text style={{ fontSize: 12, lineHeight: 18, color: palette().inkMuted }}>{`• ${line()}`}</Text>}
      </Each>
    </View>
  );
}

/** Safety redlines: the five locked protections, one plain sentence each. */
export function RedlinesList() {
  return (
    <View testID="harness-redlines">
      <Each of={[...redlineItems()]} key={(item) => item.id}>
        {(item, index) => (
          <View
            testID={`harness-redline-${item().id}`}
            style={{ paddingVertical: 10, gap: 2, ...(index() > 0 ? { borderTopWidth: 1, borderTopColor: palette().border } : {}) }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <UiIcon name="lock" size={13} color={palette().inkMuted} strokeWidth={1.7} />
              <Text style={{ fontSize: 13, fontWeight: "500", color: palette().ink }}>{item().title}</Text>
            </View>
            <Text style={{ fontSize: 12, color: palette().inkMuted }}>{item().body}</Text>
          </View>
        )}
      </Each>
    </View>
  );
}
