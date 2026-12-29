import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { MemoryItem } from "../../client/types";
import { fieldStyle, inputFocusStyle, PressableRow, Segmented, TrayCard, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { shellStr } from "./strings";

export function InspectorLegacyMemoryCard(props: {
  readonly modeKey?: string;
  readonly memoryItems?: readonly MemoryItem[];
  readonly onSaveMemory?: (item: {
    id?: string;
    scope: "project" | "global";
    title: string;
    content: string;
  }) => void;
  readonly showLegacyMemory?: boolean;
}) {
  const memoryScope = signal<"project" | "global">("project");
  const editingMemoryId = signal<string | null>(null);
  const addingMemory = signal(false);
  const memTitleDraft = signal("");
  const memBodyDraft = signal("");

  effect(() => {
    void props.modeKey;
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
  });

  const showLegacyMemoryCard = () =>
    Boolean(props.onSaveMemory) && props.showLegacyMemory !== false;

  const filteredMemory = () =>
    (props.memoryItems ?? []).filter((m) => m.scope === memoryScope());

  const startAddMemory = () => {
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
    addingMemory.set(true);
  };

  const startEditMemory = (item: MemoryItem) => {
    editingMemoryId.set(item.id);
    memoryScope.set(item.scope);
    memTitleDraft.set(item.title);
    memBodyDraft.set(item.content);
    addingMemory.set(true);
  };

  const cancelMemoryEdit = () => {
    addingMemory.set(false);
    editingMemoryId.set(null);
    memTitleDraft.set("");
    memBodyDraft.set("");
  };

  const commitMemory = () => {
    const title = memTitleDraft().trim();
    const content = memBodyDraft().trim();
    if (!title || !content) return;
    props.onSaveMemory?.({
      id: editingMemoryId() ?? undefined,
      scope: memoryScope(),
      title,
      content,
    });
    cancelMemoryEdit();
  };

  return (
    <If when={showLegacyMemoryCard()}>
      <TrayCard
        density="compact"
        testID="inspector-memory-section"
        title={shellStr("inspector.memoryTitle")}
        count={filteredMemory().length}
        trailing={
          <V2Button
            testID="inspector-memory-add-btn"
            variant="ghost"
            size="xs"
            onPress={startAddMemory}
          >
            {shellStr("inspector.memoryAdd")}
          </V2Button>
        }
      >
        <View style={{ gap: SPACE.sm }}>
          <Segmented<"project" | "global">
            testID="inspector-memory-scope"
            label={shellStr("inspector.memoryTitle")}
            size="sm"
            value={memoryScope()}
            options={[
              { value: "project", label: shellStr("inspector.memoryScopeProject") },
              { value: "global", label: shellStr("inspector.memoryScopeGlobal") },
            ]}
            onChange={(next) => memoryScope.set(next)}
          />

          <If when={addingMemory()}>
            <View
              testID="inspector-memory-editor"
              style={{
                borderRadius: RADIUS.control,
                backgroundColor: palette().surfaceSubtle,
                padding: SPACE.sm,
                gap: SPACE.smOptical,
              }}
            >
              <Input focusVisibleStyle={inputFocusStyle()}
                testID="inspector-memory-title-input"
                value={memTitleDraft()}
                placeholder={shellStr("inspector.memoryTitlePlaceholder")}
                onChange={(e) => memTitleDraft.set(e.value)}
                style={fieldStyle({ density: "compact", tone: "surface" })}
              />
              <Input focusVisibleStyle={inputFocusStyle()}
                testID="inspector-memory-body-input"
                value={memBodyDraft()}
                multiline={true}
                placeholder={shellStr("inspector.memoryBodyPlaceholder")}
                onChange={(e) => memBodyDraft.set(e.value)}
                style={{ ...fieldStyle({ multiline: true, tone: "surface" }), minHeight: 52 }}
              />
              <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: SPACE.smOptical }}>
                <V2Button variant="ghost" size="xs" onPress={cancelMemoryEdit}>
                  {shellStr("inspector.memoryCancel")}
                </V2Button>
                <V2Button
                  testID="inspector-memory-save-btn"
                  variant="primary"
                  size="xs"
                  disabled={!memTitleDraft().trim() || !memBodyDraft().trim()}
                  onPress={commitMemory}
                >
                  {shellStr("inspector.memorySave")}
                </V2Button>
              </View>
            </View>
          </If>

          <If when={filteredMemory().length === 0}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {shellStr("inspector.memoryEmpty")}
            </Text>
          </If>

          <View style={{ gap: SPACE.none }}>
            <Each of={filteredMemory()} key={(m) => m.id}>
              {(item, index) => (
                <PressableRow
                  testID={`inspector-memory-item-${item().id}`}
                  onPress={() => startEditMemory(item())}
                  style={{
                    borderTopWidth: index() > 0 ? 1 : 0,
                    borderTopColor: palette().border,
                    backgroundColor: "transparent",
                    paddingHorizontal: SPACE.xs,
                    paddingVertical: SPACE.sm,
                    gap: SPACE.xs,
                  }}
                >
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>
                    {item().title}
                  </Text>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, color: palette().inkMuted }}>
                    {item().content}
                  </Text>
                </PressableRow>
              )}
            </Each>
          </View>
        </View>
      </TrayCard>
    </If>
  );
}
