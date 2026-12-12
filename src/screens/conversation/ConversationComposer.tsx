import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { ModelInfo } from "../../client";
import { language } from "../../i18n";
import { ActionChip, CountBadge, Select, V2Button, type SelectOption } from "../../primitives";
import { assistantTheme, palette, RADIUS, type InsectId } from "../../theme";
import { MAX_PENDING_QUEUE } from "./PendingQueueBar";
import { ct } from "./strings";

const INSECT_ORDER: readonly InsectId[] = ["bee", "dragonfly", "beetle", "mantis", "ant"];

export interface AttachmentChipItem {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly kind: "file" | "image" | "table" | "code";
}

export interface ConversationComposerProps {
  readonly draft: string;
  readonly onDraftChange: (next: string) => void;
  readonly running: boolean;
  readonly queueCount: number;
  readonly attachments: readonly AttachmentChipItem[];
  readonly onAddAttachment?: () => void;
  readonly onRemoveAttachment?: (id: string) => void;
  readonly onPreviewAttachment?: (attachment: AttachmentChipItem) => void;
  readonly onSend: () => void;
  readonly onAbort: () => void;
  readonly selectedBot?: InsectId;
  readonly onSelectBot?: (botId: InsectId) => void;
  /** Available models (only entries with `enabled !== false` appear in the quick selector). */
  readonly models?: readonly ModelInfo[];
  readonly selectedModelId?: string;
  readonly onSelectModel?: (modelId: string) => void;
  readonly testID?: string;
}

/**
 * Native composer bar with lightweight attachment preview chips,
 * multiline `<Input>` (`Enter` submits, `Shift+Enter` inserts newline, IME composition guarded),
 * and the 4-piece toolbar: Insect Bot Select + Enabled Model Select + Attach + Stop/Send.
 */
export function ConversationComposer(props: ConversationComposerProps) {
  const isComposing = signal(false);
  const trimmed = () => props.draft.trim();
  const canSubmit = () => trimmed().length > 0 && !isComposing();
  const isQueueFull = () => props.running && props.queueCount >= MAX_PENDING_QUEUE;

  const botOptions = (): SelectOption[] =>
    INSECT_ORDER.map((id) => ({
      value: id,
      label: language() === "zh" ? assistantTheme(id).labelZh : assistantTheme(id).labelEn,
    }));

  const enabledModels = (): readonly ModelInfo[] =>
    (props.models ?? []).filter((m) => m.enabled !== false);

  const modelOptions = (): SelectOption[] =>
    enabledModels().map((m) => ({
      value: m.id,
      label: m.label,
    }));

  const effectiveModelId = (): string => {
    const enabled = enabledModels();
    if (props.selectedModelId && enabled.some((m) => m.id === props.selectedModelId)) {
      return props.selectedModelId;
    }
    return enabled[0]?.id ?? "";
  };

  return (
    <View
      testID={props.testID ?? "conversation-composer"}
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        backgroundColor: palette().surface,
        padding: 10,
        gap: 8,
      }}
    >
      {/* Lightweight attachment preview strip */}
      <If when={props.attachments.length > 0}>
        <View
          testID="composer-attachments"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Each of={props.attachments} key={(att) => att.id}>
            {(att) => (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                <ActionChip
                  label={att().name}
                  testID={`attachment-chip-${att().id}`}
                  onPress={() => props.onPreviewAttachment?.(att())}
                />
                <If when={Boolean(props.onRemoveAttachment)}>
                  <V2Button
                    variant="ghost"
                    size="xs"
                    testID={`attachment-remove-${att().id}`}
                    accessibilityLabel={`Remove ${att().name}`}
                    onPress={() => props.onRemoveAttachment?.(att().id)}
                  >
                    ×
                  </V2Button>
                </If>
              </View>
            )}
          </Each>
        </View>
      </If>

      <Input
        testID="conversation-input"
        value={props.draft}
        multiline={true}
        submitBehavior="submit"
        returnKeyType="send"
        placeholder={
          props.running
            ? ct("conv.inputPlaceholderRunning", { max: MAX_PENDING_QUEUE })
            : ct("conv.inputPlaceholder")
        }
        onChange={(e) => props.onDraftChange(e.value)}
        onCompositionChange={(e) => isComposing.set(e.composing)}
        onSubmit={() => {
          if (!isComposing() && canSubmit()) props.onSend();
        }}
        style={{
          minHeight: 44,
          maxHeight: 140,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surfaceSubtle,
          paddingHorizontal: 10,
          paddingVertical: 8,
          fontSize: 13,
          color: palette().ink,
        }}
      />

      {/* 4-Piece Toolbar: Insect Role + Enabled Model + Attach + Stop/Send */}
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
            flexShrink: 1,
            minWidth: 0,
          }}
        >
          <If when={Boolean(props.selectedBot && props.onSelectBot)}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: RADIUS.pill,
                  backgroundColor: assistantTheme(props.selectedBot ?? "bee").fill,
                  borderWidth: 1,
                  borderColor: assistantTheme(props.selectedBot ?? "bee").stroke,
                }}
              />
              <Select
                testID="conversation-bot-select"
                label={language() === "zh" ? "昆虫助手" : "Assistant"}
                size="sm"
                value={props.selectedBot ?? "bee"}
                options={botOptions()}
                onChange={(val) => props.onSelectBot?.(val as InsectId)}
              />
            </View>
          </If>

          <If when={enabledModels().length > 0 && Boolean(props.onSelectModel)}>
            <Select
              testID="conversation-model-select"
              label={ct("conv.modelLabel")}
              size="sm"
              value={effectiveModelId()}
              options={modelOptions()}
              onChange={(val) => props.onSelectModel?.(val)}
            />
          </If>

          <If when={Boolean(props.onAddAttachment)}>
            <ActionChip
              label={ct("conv.attach")}
              testID="composer-attach-btn"
              onPress={props.onAddAttachment}
            />
          </If>

          <If when={props.running}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <CountBadge
                count={props.queueCount}
                tone={isQueueFull() ? "warn" : "default"}
              />
              <Text style={{ fontSize: 11, color: palette().inkSubtle }}>
                {`/${MAX_PENDING_QUEUE}`}
              </Text>
            </View>
          </If>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0 }}>
          <If when={props.running}>
            <V2Button
              variant="destructive"
              size="sm"
              testID="composer-stop-btn"
              onPress={props.onAbort}
            >
              {ct("conv.stop")}
            </V2Button>
          </If>
          <V2Button
            variant="primary"
            size="sm"
            testID="composer-send-btn"
            disabled={!canSubmit()}
            onPress={props.onSend}
          >
            {props.running ? ct("conv.enqueue") : ct("conv.send")}
          </V2Button>
        </View>
      </View>
    </View>
  );
}
