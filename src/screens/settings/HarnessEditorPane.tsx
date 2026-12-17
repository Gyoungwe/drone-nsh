import { Text, View } from "nsh";
import { Input } from "nsh/base";
import type {
  HarnessConfigSnapshot,
  HarnessDeliveryStyle,
  HarnessEvaporationKey,
  HarnessOverridePayload,
} from "../../client";
import { CardFrame, fieldStyle, MetaTag, Segmented, Switch, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { DomainAliasesEditor } from "./HarnessEditorModules";
import { HarnessRuleLane } from "./HarnessRuleLane";
import {
  exceedsMaxChars,
  HARNESS_MAX_CUSTOM_NOTE_CHARS,
  HARNESS_MAX_SUMMARY_CHARS,
  validateEvaporationInput,
  type HarnessModuleId,
} from "./harness-helpers";
import { evaporationFieldLabel, harnessT } from "./harness-strings";

const rowStyle = {
  flexDirection: "row",
  flexWrap: "wrap",
  alignItems: "center",
  gap: 8,
} as const;

export interface HarnessEditorPaneProps {
  moduleId: HarnessModuleId;
  snapshot: HarnessConfigSnapshot;
  draft: HarnessOverridePayload;
  numberInputs: Record<string, string>;
  summaryNote: string;
  readOnly: boolean;
  saving: boolean;
  hasErrors: boolean;
  resetKey: number;
  confirmResetModule: boolean;
  onPatchDraft: (patch: HarnessOverridePayload) => void;
  onEditNumber: (key: HarnessEvaporationKey, value: string) => void;
  onSummaryChange: (value: string) => void;
  onSave: () => void;
  onRequestResetModule: () => void;
  onConfirmResetModule: () => void;
  onCancelResetModule: () => void;
}

export function HarnessEditorPane(props: HarnessEditorPaneProps) {
  const delivery = () => props.draft.deliveryStyle ?? {};
  const effectiveDelivery = () => props.snapshot.effective.deliveryStyle;

  const patchDelivery = (patch: HarnessDeliveryStyle) => {
    if (props.readOnly) return;
    props.onPatchDraft({ deliveryStyle: { ...delivery(), ...patch } });
  };

  const moduleMeta = () => {
    switch (props.moduleId) {
      case "promptFragments":
        return { title: harnessT("modPrompt"), hint: harnessT("modPromptHint") };
      case "domainAliases":
        return { title: harnessT("modAliases"), hint: harnessT("modAliasesHint") };
      case "deliveryStyle":
        return { title: harnessT("modDelivery"), hint: harnessT("modDeliveryHint") };
      case "evaporation":
        return { title: harnessT("modEvaporation"), hint: harnessT("modEvaporationHint") };
    }
  };

  const evapEntries = () =>
    Object.entries(props.snapshot.evaporationBounds) as [
      HarnessEvaporationKey,
      { min: number; max: number },
    ][];

  return (
    <CardFrame testID="harness-editor-pane" title={moduleMeta().title}>
      <Text style={{ fontSize: 12, color: palette().inkMuted }}>{moduleMeta().hint}</Text>

      <If when={props.moduleId === "promptFragments"}>
        <HarnessRuleLane
          fragments={props.draft.promptFragments ?? []}
          readOnly={props.readOnly}
          onChange={(promptFragments) => props.onPatchDraft({ promptFragments })}
        />
      </If>

      <If when={props.moduleId === "domainAliases"}>
        <DomainAliasesEditor
          builtinDomainIds={props.snapshot.builtinDomainIds}
          aliases={props.draft.domainAliases ?? {}}
          readOnly={props.readOnly}
          resetKey={props.resetKey}
          onChange={(domainAliases) => props.onPatchDraft({ domainAliases })}
        />
      </If>

      <If when={props.moduleId === "deliveryStyle"}>
        <View style={{ gap: 12 }}>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
              {harnessT("verbosityLabel")}
            </Text>
            <Segmented<"concise" | "balanced" | "detailed">
              testID="harness-style-verbosity"
              label={harnessT("verbosityLabel")}
              value={delivery().verbosity ?? effectiveDelivery().verbosity}
              options={[
                { value: "concise", label: harnessT("verbosityConcise"), disabled: props.readOnly, testID: "harness-verbosity-concise" },
                { value: "balanced", label: harnessT("verbosityBalanced"), disabled: props.readOnly, testID: "harness-verbosity-balanced" },
                { value: "detailed", label: harnessT("verbosityDetailed"), disabled: props.readOnly, testID: "harness-verbosity-detailed" },
              ]}
              onChange={(verbosity) => patchDelivery({ verbosity })}
            />
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
              {harnessT("languageLabel")}
            </Text>
            <Segmented<"auto" | "zh" | "en">
              testID="harness-style-language"
              label={harnessT("languageLabel")}
              value={delivery().language ?? effectiveDelivery().language}
              options={[
                { value: "auto", label: harnessT("languageAuto"), disabled: props.readOnly, testID: "harness-lang-auto" },
                { value: "zh", label: harnessT("languageZh"), disabled: props.readOnly, testID: "harness-lang-zh" },
                { value: "en", label: harnessT("languageEn"), disabled: props.readOnly, testID: "harness-lang-en" },
              ]}
              onChange={(lang) => patchDelivery({ language: lang })}
            />
          </View>

          <View style={rowStyle}>
            <Switch
              testID="harness-style-evidence"
              disabled={props.readOnly}
              accessibilityLabel={harnessT("evidenceLabel")}
              checked={delivery().includeEvidenceSummary ?? effectiveDelivery().includeEvidenceSummary}
              onCheckedChange={(includeEvidenceSummary) => patchDelivery({ includeEvidenceSummary })}
            />
            <Text style={{ fontSize: 12, color: palette().ink }}>{harnessT("evidenceLabel")}</Text>
          </View>

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
              {harnessT("customNoteLabel")}
            </Text>
            <Input
              testID="harness-style-note"
              multiline={true}
              disabled={props.readOnly}
              value={delivery().customNote ?? ""}
              placeholder={effectiveDelivery().customNote || harnessT("customNotePlaceholder")}
              style={{ ...fieldStyle({ multiline: true }), height: 80 }}
              onChange={(e) => patchDelivery({ customNote: e.value })}
            />
            <If when={exceedsMaxChars(delivery().customNote ?? "", HARNESS_MAX_CUSTOM_NOTE_CHARS)}>
              <Text testID="harness-style-note-err" style={{ fontSize: 11, color: palette().warn }}>
                {harnessT("customNoteErrTooLong")}
              </Text>
            </If>
          </View>
        </View>
      </If>

      <If when={props.moduleId === "evaporation"}>
        <View style={{ gap: 10 }}>
          <Each of={evapEntries()} key={(entry) => entry[0]}>
            {(entry) => {
              const key = () => entry()[0];
              const range = () => entry()[1];
              const raw = () => props.numberInputs[key()] ?? "";
              const err = () => validateEvaporationInput(key(), raw(), props.snapshot.evaporationBounds);
              return (
                <View style={{ gap: 5 }}>
                  <View style={{ ...rowStyle, justifyContent: "space-between" }}>
                    <Text style={{ fontSize: 12, fontWeight: "500", color: palette().ink }}>
                      {`${evaporationFieldLabel(key())} (${key()})`}
                    </Text>
                    <MetaTag testID={`harness-evap-bounds-${key()}`}>
                      {`${range().min} – ${range().max}`}
                    </MetaTag>
                  </View>
                  <Input
                    testID={`harness-evap-input-${key()}`}
                    disabled={props.readOnly}
                    value={raw()}
                    placeholder={String(props.snapshot.effective.evaporation[key()])}
                    style={fieldStyle({ density: "compact" })}
                    onChange={(e) => props.onEditNumber(key(), e.value)}
                  />
                  <If when={err() !== null}>
                    <Text
                      testID={`harness-evap-err-${key()}`}
                      style={{ fontSize: 11, color: palette().warn }}
                    >
                      {err() === "nan" ? harnessT("evapInvalidNum") : harnessT("evapOutOfRange")}
                    </Text>
                  </If>
                </View>
              );
            }}
          </Each>
        </View>
      </If>

      <View
        style={{
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 12,
          gap: 8,
        }}
      >
        <Input
          testID="harness-save-summary"
          disabled={props.readOnly}
          value={props.summaryNote}
          placeholder={harnessT("summaryPlaceholder")}
          style={fieldStyle({ density: "compact" })}
          onChange={(e) => props.onSummaryChange(e.value)}
        />
        <If when={exceedsMaxChars(props.summaryNote.trim(), HARNESS_MAX_SUMMARY_CHARS)}>
          <Text testID="harness-save-summary-err" style={{ fontSize: 11, color: palette().warn }}>
            {harnessT("summaryErrTooLong")}
          </Text>
        </If>
        <View style={{ ...rowStyle, justifyContent: "space-between" }}>
          <V2Button
            testID="harness-save-btn"
            variant="primary"
            size="sm"
            disabled={props.readOnly || props.saving || props.hasErrors}
            onPress={props.onSave}
          >
            {props.saving ? harnessT("saving") : harnessT("saveLayer")}
          </V2Button>

          <If when={!props.confirmResetModule}>
            <V2Button
              testID="harness-reset-module-btn"
              variant="ghost"
              size="sm"
              disabled={props.readOnly || props.saving}
              onPress={props.onRequestResetModule}
            >
              {harnessT("resetModule")}
            </V2Button>
          </If>

          <If when={props.confirmResetModule}>
            <View style={rowStyle}>
              <V2Button
                testID="harness-reset-module-confirm"
                variant="destructive"
                size="xs"
                disabled={props.readOnly || props.saving}
                onPress={props.onConfirmResetModule}
              >
                {harnessT("confirmResetModule")}
              </V2Button>
              <V2Button
                testID="harness-reset-module-cancel"
                variant="ghost"
                size="xs"
                onPress={props.onCancelResetModule}
              >
                {harnessT("cancel")}
              </V2Button>
            </View>
          </If>
        </View>
      </View>
    </CardFrame>
  );
}
