import { Clipboard, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { LiteratureRecord, LiteratureTranslationTerm } from "../../client";
import { language } from "../../i18n";
import {
  ActionChip,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import type { TranslationDirection } from "./LiteratureReaderView";
import { lt } from "./strings";

export interface ReaderTranslateTabProps {
  readonly paper: LiteratureRecord;
  readonly currentPage: number;
  readonly targetLang: TranslationDirection;
  readonly autoTranslate: boolean;
  readonly modelOptions: readonly { value: string; label: string }[];
  readonly selectedTranslationModel: string;
  readonly selectionText: string;
  readonly translating: boolean;
  readonly translatedText: string | null;
  readonly translatedModel: string | null;
  readonly translatedTerms: readonly LiteratureTranslationTerm[];
  readonly translateError: string | null;
  readonly copyFeedback: string | null;
  readonly savingVault: boolean;
  readonly vaultBanner: { tone: "ok" | "warn"; text: string } | null;
  readonly onTargetLangChange: (dir: TranslationDirection) => void;
  readonly onAutoTranslateChange: (next: boolean) => void;
  readonly onTranslationModelChange: (modelRef: string) => void;
  readonly onSelectionChange: (value: string) => void;
  readonly onPickSample: (dir: TranslationDirection, text: string) => void;
  readonly onTranslate: () => void;
  readonly onCopyFeedback: (msg: string) => void;
  readonly onQuoteToAsk: () => void;
  readonly onSaveToVault: () => void;
}

export function ReaderTranslateTab(props: ReaderTranslateTabProps) {
  return (
    <View testID="lit-translate-card" style={{ gap: 10, width: "100%", minWidth: 0 }}>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Segmented<TranslationDirection>
          testID="lit-translate-dir-segmented"
          label={lt("lit.translateDirLabel")}
          size="sm"
          value={props.targetLang}
          onChange={props.onTargetLangChange}
          options={[
            { value: "zh", label: lt("lit.translateDirEnZh") },
            { value: "en", label: lt("lit.translateDirZhEn") },
          ]}
        />

        <Switch
          testID="lit-translate-auto-switch"
          checked={props.autoTranslate}
          onCheckedChange={props.onAutoTranslateChange}
          label={lt("lit.translateAutoLabel")}
        />
      </View>

      {/* Built-in Translation Model Switcher */}
      <If when={props.modelOptions.length > 0}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%", minWidth: 0 }}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
            {lt("lit.translateModelPicker")}
          </Text>
          <Select
            testID="lit-translate-model-select"
            label={lt("lit.translateModelPicker")}
            size="sm"
            triggerWidth={184}
            value={props.selectedTranslationModel || props.modelOptions[0]?.value || null}
            onChange={props.onTranslationModelChange}
            options={props.modelOptions}
          />
        </View>
      </If>
      <If when={props.modelOptions.length === 0}>
        <Text
          testID="lit-translate-model-empty"
          style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, lineHeight: 17 }}
        >
          {language() === "zh"
            ? "暂无已启用模型，请在「设置 → 模型」中勾选至少一个模型。"
            : "No enabled models. Enable at least one model in Settings → Models."}
        </Text>
      </If>

      {/* Quick selection passage chips */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <If when={!!props.paper.abstractEn?.trim()}>
          <ActionChip
            testID="lit-translate-sample-en"
            label={lt("lit.translateSampleEn")}
            onPress={() => props.onPickSample("zh", props.paper.abstractEn)}
          />
        </If>
        <If when={!!props.paper.abstractZh?.trim()}>
          <ActionChip
            testID="lit-translate-sample-zh"
            label={lt("lit.translateSampleZh")}
            onPress={() => props.onPickSample("en", props.paper.abstractZh)}
          />
        </If>
      </View>

      <Input focusVisibleStyle={inputFocusStyle()}
        testID="lit-translate-input"
        multiline={true}
        value={props.selectionText}
        placeholder={lt("lit.translatePlaceholder")}
        onChange={(e) => props.onSelectionChange(e.value)}
        style={{ ...fieldStyle({ multiline: true }), minHeight: 72, width: "100%", minWidth: 0 }}
      />

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <If when={props.translatedModel !== null}>
          <MetaTag tone="accent" testID="lit-translate-model-badge">
            {lt("lit.translateModelLabel", { model: props.translatedModel ?? "" })}
          </MetaTag>
        </If>
        <If when={props.translatedModel === null}>
          <View />
        </If>
        <V2Button
          variant="primary"
          size="sm"
          testID="lit-translate-submit-btn"
          disabled={props.translating}
          onPress={props.onTranslate}
        >
          {props.translating ? lt("lit.translateSubmitting") : lt("lit.translateSubmit")}
        </V2Button>
      </View>

      <If when={props.translateError !== null}>
        <InlineBanner tone="warn" title={lt("lit.translateTitle")}>
          {props.translateError ?? ""}
        </InlineBanner>
      </If>

      <If when={props.translatedText !== null}>
        <View
          testID="lit-translate-result"
          style={{
            width: "100%",
            minWidth: 0,
            borderRadius: RADIUS.overlay,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().canvas,
            padding: 12,
            gap: 8,
          }}
        >
          <Text
            testID="lit-translate-result-text"
            style={{
              width: "100%",
              minWidth: 0,
              flexShrink: 1,
              fontSize: TYPOGRAPHY.fontSize.sm,
              color: palette().ink,
              lineHeight: 21,
            }}
          >
            {props.translatedText ?? ""}
          </Text>

          {/* Domain Glossary Terms */}
          <If when={props.translatedTerms.length > 0}>
            <View
              testID="lit-translate-terms"
              style={{
                width: "100%",
                minWidth: 0,
                gap: 6,
                paddingTop: 8,
                borderTopWidth: 1,
                borderTopColor: palette().border,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().inkSubtle,
                }}
              >
                {lt("lit.translateTermsTitle")}
              </Text>
              <View style={{ width: "100%", minWidth: 0, gap: 6 }}>
                <Each of={props.translatedTerms} key={(t) => `${t.source}-${t.target}`}>
                  {(term, idx) => (
                    <View
                      testID={`lit-translate-term-${idx()}`}
                      style={{
                        width: "100%",
                        minWidth: 0,
                        gap: 2,
                      }}
                    >
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "baseline",
                          width: "100%",
                          minWidth: 0,
                          gap: SPACE.smOptical,
                        }}
                      >
                        <Text
                          style={{
                            flexShrink: 1,
                            minWidth: 0,
                            fontSize: 12,
                            fontWeight: "600",
                            color: palette().ink,
                            lineHeight: 17,
                          }}
                        >
                          {term().source}
                        </Text>
                        <Text style={{ fontSize: 11, color: palette().inkSubtle }}>→</Text>
                        <Text
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: 12,
                            color: palette().info,
                            fontWeight: "500",
                            lineHeight: 17,
                          }}
                        >
                          {term().target}
                        </Text>
                      </View>
                      <If when={Boolean(term().note)}>
                        <Text
                          testID={`lit-translate-term-note-${idx()}`}
                          style={{
                            width: "100%",
                            minWidth: 0,
                            flexShrink: 1,
                            fontSize: 11,
                            lineHeight: 16,
                            color: palette().inkMuted,
                          }}
                        >
                          {term().note}
                        </Text>
                      </If>
                    </View>
                  )}
                </Each>
              </View>
            </View>
          </If>

          {/* Compact Bottom Action Bar: Copy / Quote to Ask / Save to Vault */}
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              paddingTop: 8,
              borderTopWidth: 1,
              borderTopColor: palette().border,
            }}
          >
            <V2Button
              variant="ghost"
              size="xs"
              testID="lit-translate-copy-btn"
              onPress={() => {
                void Clipboard.writeText(props.translatedText ?? "").catch(() => {});
                props.onCopyFeedback(lt("lit.translateCopied"));
              }}
            >
              {lt("lit.translateCopy")}
            </V2Button>
            <V2Button
              variant="ghost"
              size="xs"
              testID="lit-translate-quote-ask-btn"
              onPress={props.onQuoteToAsk}
            >
              {lt("lit.translateQuoteToAsk")}
            </V2Button>
            <V2Button
              variant="secondary"
              size="xs"
              testID="lit-translate-save-vault-btn"
              disabled={props.savingVault}
              onPress={props.onSaveToVault}
            >
              {props.savingVault ? lt("lit.savingToVault") : lt("lit.saveToVault")}
            </V2Button>
          </View>

          <If when={props.copyFeedback !== null}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
              {props.copyFeedback ?? ""}
            </Text>
          </If>
        </View>
      </If>

      <If when={props.vaultBanner !== null}>
        <InlineBanner
          tone={props.vaultBanner?.tone === "ok" ? "ok" : "warn"}
          testID="lit-vault-saved-banner"
          title={lt("lit.saveToVault")}
        >
          {props.vaultBanner?.text ?? ""}
        </InlineBanner>
      </If>
    </View>
  );
}
