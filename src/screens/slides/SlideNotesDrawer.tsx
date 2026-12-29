import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { fieldStyle, inputFocusStyle, PressableRow, UiIcon, V2Button } from "../../primitives";
import { palette, SPACE, TYPOGRAPHY } from "../../theme";
import { st } from "./slide-strings";

export interface SlideNotesDrawerProps {
  readonly slideIndex: number;
  readonly value: string;
  readonly saving: boolean;
  readonly saved: boolean;
  readonly onChange: (next: string) => void;
  readonly onSave: () => void;
  readonly testID?: string;
}

/**
 * Collapsible speaker notes drawer pinned below the center 16:9 canvas.
 * Default collapsed (36px hairline bar); expands to 128px for lightweight editing.
 */
export function SlideNotesDrawer(props: SlideNotesDrawerProps) {
  const expanded = signal(false);

  return (
    <View
      testID={props.testID ?? "slide-notes-drawer"}
      style={{
        backgroundColor: palette().surface,
        borderTopWidth: 1,
        borderTopColor: palette().border,
      }}
    >
      <View
        style={{
          height: 36,
          paddingHorizontal: SPACE.md,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.sm,
        }}
      >
        <PressableRow
          testID="slide-notes-toggle"
          accessibilityLabel={st("stage.notesToggle")}
          onPress={() => expanded.set(!expanded())}
          style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 4, paddingHorizontal: 4 }}
        >
          <UiIcon
            name={expanded() ? "chevron-down" : "chevron-up"}
            size={14}
            color={palette().inkMuted}
          />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
            {st("stage.notesTitle", { index: props.slideIndex })}
          </Text>
          <If when={!expanded() && props.value.trim().length > 0}>
            <Text style={{ flex: 1, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, numberOfLines: 1 }}>
              {props.value.trim()}
            </Text>
          </If>
        </PressableRow>

        <If when={expanded()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <If when={props.saved}>
              <Text testID="slide-notes-saved-badge" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
                {st("stage.notesSaved")}
              </Text>
            </If>
            <V2Button
              testID="slide-notes-save-btn"
              variant="secondary"
              size="xs"
              disabled={props.saving}
              busy={props.saving}
              onPress={props.onSave}
            >
              {st("stage.notesSave")}
            </V2Button>
          </View>
        </If>
      </View>

      <If when={expanded()}>
        <View style={{ paddingHorizontal: SPACE.md, paddingBottom: SPACE.md }}>
          <Input
            testID="slide-notes-input"
            multiline={true}
            value={props.value}
            placeholder={st("stage.notesPlaceholder")}
            onChange={(e) => props.onChange(e.value)}
            focusVisibleStyle={inputFocusStyle()}
            style={{
              ...fieldStyle({ density: "compact", tone: "canvas" }),
              minHeight: 76,
              maxHeight: 112,
              fontSize: TYPOGRAPHY.fontSize.sm,
            }}
          />
        </View>
      </If>
    </View>
  );
}
