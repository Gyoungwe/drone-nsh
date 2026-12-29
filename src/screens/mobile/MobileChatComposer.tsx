import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ModelInfo } from "../../client";
import { modelRef } from "../../client/model-options";
import { ActionChip, fieldStyle, inputFocusStyle, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface MobileChatComposerProps {
  readonly isZh: boolean;
  readonly draft: string;
  readonly onDraftChange: (value: string) => void;
  readonly sending: boolean;
  readonly isRunning: boolean;
  readonly models: readonly ModelInfo[];
  readonly selectedModelId: string;
  readonly onSelectModel?: (ref: string) => void;
  readonly onSend: () => void;
  readonly onStop: () => void;
}

function shortModelLabel(models: readonly ModelInfo[], selectedId: string): string {
  const match =
    models.find((m) => modelRef(m) === selectedId) ??
    models.find((m) => m.id === selectedId) ??
    models.find((m) => m.enabled);
  if (!match) return selectedId || "Model";
  return match.label || match.id;
}

/**
 * Slim bottom composer & inline model quick-switcher for 393pt mobile chat stream.
 */
export function MobileChatComposer(props: MobileChatComposerProps) {
  const modelPickerOpen = signal(false);
  const enabledModels = () => {
    const list = props.models.filter((m) => m.enabled !== false);
    return list.length > 0 ? list : props.models;
  };

  return (
    <>
      <If when={modelPickerOpen()}>
        <View
          testID="mobile-model-picker"
          style={{
            backgroundColor: palette().surface,
            borderTopWidth: 1,
            borderTopColor: palette().border,
            paddingHorizontal: 12,
            paddingVertical: 8,
            maxHeight: 190,
          }}
        >
          <Scroll contentStyle={{ gap: 4 }}>
            <Each of={enabledModels()} key={(m) => modelRef(m)}>
              {(m) => {
                const ref = () => modelRef(m());
                const selected = () => ref() === props.selectedModelId || m().id === props.selectedModelId;
                return (
                  <View
                    testID={`mobile-model-option-${m().id}`}
                    role="button"
                    accessibilityState={{ selected: selected() }}
                    onPress={() => {
                      props.onSelectModel?.(ref());
                      modelPickerOpen.set(false);
                    }}
                    style={{
                      minHeight: CONTROL_HEIGHT.touch,
                      paddingHorizontal: 10,
                      borderRadius: RADIUS.control,
                      backgroundColor: selected() ? palette().surfaceHover : "transparent",
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                    hoverStyle={{ backgroundColor: palette().surfaceHover }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: selected() ? "600" : "400",
                        color: palette().ink,
                        numberOfLines: 1,
                        textOverflow: "ellipsis",
                      }}
                    >
                      {m().label || m().id}
                    </Text>
                    <If when={selected()}>
                      <UiIcon name="check" size={12} color={palette().ink} strokeWidth={2} />
                    </If>
                  </View>
                );
              }}
            </Each>
          </Scroll>
        </View>
      </If>

      <View
        testID="mobile-chat-composer"
        style={{
          backgroundColor: palette().surface,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingHorizontal: 10,
          paddingTop: 8,
          paddingBottom: 8,
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <ActionChip
            testID="mobile-model-pill"
            caret
            active={modelPickerOpen()}
            label={shortModelLabel(props.models, props.selectedModelId)}
            onPress={() => modelPickerOpen.update((v) => !v)}
          />
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="mobile-chat-input"
              value={props.draft}
              returnKeyType="send"
              onChange={(e) => props.onDraftChange(e.value)}
              onSubmit={props.onSend}
              placeholder={props.isZh ? "输入研究指令…" : "Message Drone…"}
              style={{ ...fieldStyle({ density: "normal" }), minHeight: CONTROL_HEIGHT.touch }}
            />
          </View>
          <If when={props.isRunning}>
            <V2Button testID="mobile-chat-stop-btn" variant="destructive" size="touch" onPress={props.onStop}>
              {props.isZh ? "停止" : "Stop"}
            </V2Button>
          </If>
          <If when={!props.isRunning}>
            <V2Button
              testID="mobile-chat-send-btn"
              variant="primary"
              size="touch"
              disabled={props.sending || !props.draft.trim()}
              onPress={props.onSend}
            >
              {props.isZh ? "发送" : "Send"}
            </V2Button>
          </If>
        </View>
      </View>
    </>
  );
}
