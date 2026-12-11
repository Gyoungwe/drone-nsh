import { signal, Text, View, type InputRef, type KeyEvent } from "nsh";
import { Input } from "nsh/base";
import type { ModelInfo } from "../../client/types";
import { language } from "../../i18n";
import { ActionChip, Select, V2Button, type SelectOption } from "../../primitives";
import { INSECT_COLORS, palette, RADIUS, TYPOGRAPHY, type InsectId } from "../../theme";
import {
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
      label: language() === "zh" ? INSECT_COLORS[id].labelZh : INSECT_COLORS[id].labelEn,
    }));

  const modelOptions = (): SelectOption[] =>
    props.models.map((m) => ({
      value: m.id,
      label: m.label,
    }));

  const canSubmit = () => draft().trim().length > 0 && !props.submitting;

  const commitSubmit = (overrideText?: string) => {
    if (isComposing()) return;
    const text = (overrideText ?? draft()).trim();
    if (!text || props.submitting) return;
    draft.set("");
    props.onSubmitPrompt({
      text,
      botId: props.selectedBot,
      modelId: props.selectedModelId,
    });
  };

  const handleKeyDown = (e: KeyEvent) => {
    if (e.key === "Enter" && !e.modifiers.shift) {
      if (isComposing()) return;
      commitSubmit();
    }
  };

  const handleQuickPrompt = (item: HomeQuickPrompt) => {
    const prompt = getQuickPromptText(item);
    if ((props.quickPromptBehavior ?? "submit") === "fill") {
      draft.set(prompt);
      inputRef?.focus();
      return;
    }
    draft.set(prompt);
    commitSubmit(prompt);
  };

  const prompts = () => props.quickPrompts ?? HOME_QUICK_PROMPTS;
  const activeInsect = () => INSECT_COLORS[props.selectedBot];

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
          onKeyDown={handleKeyDown}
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

            <If when={props.models.length > 0}>
              <Select
                testID="composer-model-select"
                label={homeStr("composer.modelLabel")}
                size="sm"
                value={props.selectedModelId}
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

      {/* 4 bioinformatics quick prompt capsules */}
      <View
        testID="research-quick-prompts"
        accessibilityLabel={homeStr("home.quickPrompts")}
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
        }}
      >
        <Each of={prompts()} key={(item) => item.id}>
          {(item) => (
            <ActionChip
              testID={`quick-prompt-${item().id}`}
              label={getQuickPromptLabel(item())}
              disabled={props.submitting}
              onPress={() => handleQuickPrompt(item())}
            />
          )}
        </Each>
      </View>
    </View>
  );
}
