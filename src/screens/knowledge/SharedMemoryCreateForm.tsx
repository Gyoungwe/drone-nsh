import { Text, View } from "nsh";
import { Input } from "nsh/base";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, V2Button } from "../../primitives";
import { textStats } from "../../text";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface SharedMemoryCreateFormProps {
  readonly title: string;
  readonly content: string;
  readonly busy: boolean;
  readonly onTitleChange: (value: string) => void;
  readonly onContentChange: (value: string) => void;
  readonly onCancel: () => void;
  readonly onSave: () => void;
}

/** Inline create-memory form for SharedMemoryPane. */
export function SharedMemoryCreateForm(props: SharedMemoryCreateFormProps) {
  const isZh = () => language() === "zh";
  const stats = () => textStats(props.content, "keep");

  return (
    <View
      testID="memory-create-form"
      style={{
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: RADIUS.control,
        backgroundColor: palette().canvas,
        borderWidth: 1,
        borderColor: palette().border,
        gap: 8,
      }}
    >
      <Input focusVisibleStyle={inputFocusStyle()}
        testID="memory-create-title-input"
        value={props.title}
        placeholder={isZh() ? "记忆标题（例如：批次校正参数约定）" : "Memory title…"}
        onChange={(e) => props.onTitleChange(e.value)}
        style={fieldStyle({ density: "compact", tone: "surface" })}
      />
      <Input focusVisibleStyle={inputFocusStyle()}
        testID="memory-create-content-input"
        multiline={true}
        value={props.content}
        placeholder={isZh() ? "填写精炼规则或长期结论…" : "Write concise memory entry…"}
        onChange={(e) => props.onContentChange(e.value)}
        style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 72, lineHeight: 20 }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text
          style={{
            fontSize: 11,
            fontVariant: [...TYPOGRAPHY.tabularNums],
            color: palette().inkSubtle,
          }}
        >
          {isZh()
            ? `${stats().lines} 行 · ${stats().chars} 字`
            : `${stats().lines} lines · ${stats().chars} chars`}
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <V2Button
            testID="memory-create-cancel-btn"
            variant="ghost"
            size="xs"
            onPress={props.onCancel}
          >
            {isZh() ? "取消" : "Cancel"}
          </V2Button>
          <V2Button
            testID="memory-create-save-btn"
            variant="primary"
            size="xs"
            disabled={props.busy}
            busy={props.busy}
            onPress={props.onSave}
          >
            {isZh() ? "保存记忆" : "Save Memory"}
          </V2Button>
        </View>
      </View>
    </View>
  );
}
