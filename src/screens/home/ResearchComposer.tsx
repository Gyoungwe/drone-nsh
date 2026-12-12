import { modelOptions as availableOptions } from "../../client/model-options";
import { signal, Text, View, type InputRef } from "nsh";
import { Button, Input } from "nsh/base";
import type { ModelInfo } from "../../client/types";
import { language } from "../../i18n";
import { Select, V2Button, type SelectOption } from "../../primitives";
import { assistantTheme, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import {
  getQuickPromptDesc,
  getQuickPromptLabel,
  getQuickPromptText,
  HOME_QUICK_PROMPTS,
  homeStr,
  type HomeQuickPrompt,
} from "./strings";

export interface ResearchComposerSubmitPayload {
  text: string;
  botId: InsectId;
  modelId: string;
}

export interface ResearchComposerProps {
  /** Active insect bot ID. */
  selectedBot: InsectId;
  /** Called when the user switches the insect bot in the composer toolbar. */
  onSelectBot: (botId: InsectId) => void;
  /** Available models for the model picker. */
  models: readonly ModelInfo[];
  /** Currently selected model ID. */
  selectedModelId: string;
  /** Called when the user selects another model. */
  onSelectModel: (modelId: string) => void;
  /** Called when the user submits a prompt (via Enter, submit button, or quick chip). */
  onSubmitPrompt: (payload: ResearchComposerSubmitPayload) => void;
  /** Whether a submission is currently in flight. */
  submitting?: boolean;
  /** Quick prompt chip behavior: "submit" (default) submits immediately, "fill" fills input. */
  quickPromptBehavior?: "submit" | "fill";
  /** Optional custom quick prompts overriding the 4 bioinformatics defaults. */
  quickPrompts?: readonly HomeQuickPrompt[];
  /** Compact/mobile layout flag for >=44pt touch controls. */
  compact?: boolean;
  testID?: string;
}

const INSECT_ORDER: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

/**
 * Quiet Monochrome v2 centered research composer card (`14px` panel radius, `1px` hairline border).
 * Guards against premature Enter submission during CJK IME composition (`onCompositionChange`).
 */
export function ResearchComposer(props: ResearchComposerProps) {
  const draft = signal("");
  const focused = signal(false);
  const isComposing = signal(false);
  let inputRef: InputRef | null = null;

  const botOptions = (): SelectOption[] =>
    INSECT_ORDER.map((id) => ({
      value: id,
      label: language() === "zh" ? assistantTheme(id).labelZh : assistantTheme(id).labelEn,
    }));

  const modelOptions = () => availableOptions(props.models ?? []);
  const effectiveModelId = () => modelOptions().find(m => m.value === props.selectedModelId)?.value ?? modelOptions()[0]?.value ?? "";

  const canSubmit = () => draft().trim().length > 0 && !props.submitting && !isComposing();

  const commitSubmit = (overrideText?: string, overrideBot?: InsectId) => {
    if (isComposing()) return;
    const text = (overrideText ?? draft()).trim();
    if (!text || props.submitting) return;
    draft.set("");
    props.onSubmitPrompt({
      text,
      botId: overrideBot ?? props.selectedBot,
      modelId: effectiveModelId(),
    });
  };

  const handleQuickPrompt = (item: HomeQuickPrompt) => {
    const prompt = getQuickPromptText(item);
    props.onSelectBot(item.botId);
    if ((props.quickPromptBehavior ?? "submit") === "fill") {
      draft.set(prompt);
      inputRef?.focus();
      return;
    }
    draft.set(prompt);
    commitSubmit(prompt, item.botId);
  };

  const prompts = () => props.quickPrompts ?? HOME_QUICK_PROMPTS;
  const activeInsect = () => assistantTheme(props.selectedBot);

  return (
    <View
      testID={props.testID ?? "research-composer"}
      style={{
        width: "100%",
        maxWidth: 720,
        gap: 14,
      }}
    >
      {/* 14px quiet main input card */}
      <View
        testID="research-composer-card"
        style={{
          width: "100%",
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: focused() ? palette().borderStrong : palette().border,
          backgroundColor: palette().surface,
          paddingHorizontal: props.compact ? 14 : 18,
          paddingTop: props.compact ? 12 : 16,
          paddingBottom: props.compact ? 10 : 12,
          gap: 12,
        }}
      >
        <Input
          ref={(el) => {
            inputRef = el;
          }}
          testID="research-composer-input"
          accessibilityLabel={homeStr("composer.placeholder")}
          value={draft()}
          placeholder={homeStr("composer.placeholder")}
          multiline={true}
          submitBehavior="submit"
          returnKeyType="send"
          onFocus={() => focused.set(true)}
          onBlur={() => focused.set(false)}
          onChange={(e) => draft.set(e.value)}
          onCompositionChange={(e) => isComposing.set(e.composing)}
          onSubmit={(e) => {
            if (isComposing()) return;
            commitSubmit(e.text);
          }}
          style={{
            minHeight: props.compact ? 68 : 84,
            maxHeight: 200,
            fontSize: TYPOGRAPHY.fontSize.md,
            lineHeight: 21,
            color: palette().ink,
            backgroundColor: "transparent",
          }}
        />

        {/* Lightweight toolbar row */}
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingTop: 10,
            borderTopWidth: 1,
            borderTopColor: palette().border,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 8,
            }}
          >
            {/* Active insect accent dot + selector */}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: RADIUS.pill,
                  backgroundColor: activeInsect().fill,
                  borderWidth: 1,
                  borderColor: activeInsect().stroke,
                }}
              />
              <Select
                testID="composer-bot-select"
                label={homeStr("composer.botLabel")}
                size="sm"
                value={props.selectedBot}
                options={botOptions()}
                onChange={(val) => props.onSelectBot(val as InsectId)}
              />
            </View>

            <If when={modelOptions().length > 0}>
              <Select
                testID="composer-model-select"
                label={homeStr("composer.modelLabel")}
                size="sm"
                value={effectiveModelId()}
                options={modelOptions()}
                onChange={(val) => props.onSelectModel(val)}
              />
            </If>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <If when={!props.compact}>
              <Text
                testID="composer-ime-hint"
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  color: isComposing() ? palette().warn : palette().inkSubtle,
                }}
              >
                {isComposing() ? homeStr("composer.composing") : homeStr("composer.hint")}
              </Text>
            </If>
            <V2Button
              testID="composer-submit-btn"
              variant="primary"
              size={props.compact ? "touch" : "sm"}
              disabled={!canSubmit()}
              busy={props.submitting}
              onPress={() => commitSubmit()}
            >
              {homeStr("composer.submit")}
            </V2Button>
          </View>
        </View>
      </View>

      {/* 6 structured bioinformatics scenario cards (2x3 quiet hairline grid) */}
      <View
        testID="research-quick-prompts"
        accessibilityLabel={homeStr("home.quickPrompts")}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <Each of={prompts()} key={(item) => item.id}>
          {(item) => {
            const insect = () => assistantTheme(item().botId);
            return (
              <Button
                testID={`quick-prompt-${item().id}`}
                accessibilityLabel={getQuickPromptLabel(item())}
                disabled={props.submitting}
                onPress={() => handleQuickPrompt(item())}
                style={{
                  width: props.compact ? "100%" : "32%",
                  flexGrow: 1,
                  minWidth: props.compact ? undefined : 210,
                  borderRadius: RADIUS.overlay,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surface,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                  gap: 4,
                  alignItems: "flex-start",
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      width: 7,
                      height: 7,
                      borderRadius: RADIUS.pill,
                      backgroundColor: insect().fill,
                      borderWidth: 1,
                      borderColor: insect().stroke,
                      flexShrink: 0,
                    }}
                  />
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      fontWeight: "600",
                      color: palette().ink,
                      numberOfLines: 1,
                    }}
                  >
                    {getQuickPromptLabel(item())}
                  </Text>
                </View>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    color: palette().inkSubtle,
                    lineHeight: 16,
                    numberOfLines: 1,
                    textOverflow: "ellipsis",
                  }}
                >
                  {getQuickPromptDesc(item())}
                </Text>
              </Button>
            );
          }}
        </Each>
      </View>
    </View>
  );
}
