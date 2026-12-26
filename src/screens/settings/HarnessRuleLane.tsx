import { signal, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { HarnessPromptFragment } from "../../client";
import { motionTransition } from "../../motion";
import { fieldStyle, inputFocusStyle, Switch, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { dropSlotIndex, reorderFragments } from "./harness-canvas-helpers";
import {
  countChars,
  exceedsMaxChars,
  HARNESS_MAX_PROMPT_FRAGMENTS,
  HARNESS_PROMPT_MAX_CHARS,
  nextPromptFragmentId,
  validatePromptFragment,
} from "./harness-helpers";
import { harnessT } from "./harness-strings";

const rowStyle = { flexDirection: "row", alignItems: "center", gap: 8 } as const;

function errText(err: ReturnType<typeof validatePromptFragment>): string {
  switch (err) {
    case "tooLong":
      return harnessT("fragmentErrTooLong");
    case "invalidId":
      return harnessT("fragmentErrInvalidId");
    case "titleTooLong":
      return harnessT("fragmentErrTitleTooLong");
    case "duplicate":
      return harnessT("fragmentErrDuplicate");
    default:
      return harnessT("fragmentErrEmpty");
  }
}

/**
 * 我的自定义规则: rounded rule rows in priority order. Hold ⠿ and drag to reorder (an insertion line
 * shows the landing slot); press a row to edit its title and text in place.
 */
export function HarnessRuleLane(props: {
  fragments: HarnessPromptFragment[];
  readOnly: boolean;
  onChange: (next: HarnessPromptFragment[]) => void;
}) {
  const expanded = signal<number | null>(null);
  const frames = signal<Record<number, { y: number; height: number }>>({});
  const dragIndex = signal<number | null>(null);
  const pointerY = signal<number | null>(null);

  const frameList = () => props.fragments.map((_, i) => frames()[i] ?? { y: 0, height: 0 });
  const recordFrame = (i: number, y: number, height: number) => {
    const prev = frames()[i];
    if (prev && Math.abs(prev.y - y) < 0.5 && Math.abs(prev.height - height) < 0.5) return;
    frames.set({ ...frames(), [i]: { y, height } });
  };
  const insertionY = () => {
    const from = dragIndex();
    const y = pointerY();
    if (from === null || y === null) return null;
    const slot = dropSlotIndex(frameList(), from, y);
    const others = frameList().filter((_, i) => i !== from);
    if (others.length === 0) return null;
    const last = others[others.length - 1]!;
    return slot < others.length ? others[slot]!.y - 3 : last.y + last.height + 1;
  };

  const move = (from: number, to: number) => {
    if (props.readOnly || from === to) return;
    const next = reorderFragments(props.fragments, from, to);
    if (next.some((f, i) => f !== props.fragments[i])) {
      props.onChange(next);
      expanded.set(null);
    }
  };
  const finishDrag = (from: number, cancelled: boolean, fallbackY: number | null) => {
    const y = pointerY() ?? fallbackY;
    dragIndex.set(null);
    pointerY.set(null);
    if (cancelled || y === null) return;
    move(from, dropSlotIndex(frameList(), from, y));
  };
  const update = (index: number, patch: Partial<HarnessPromptFragment>) => {
    if (props.readOnly) return;
    props.onChange(props.fragments.map((item, pos) => (pos === index ? { ...item, ...patch } : item)));
  };
  const remove = (index: number) => {
    if (props.readOnly) return;
    props.onChange(props.fragments.filter((_, pos) => pos !== index));
    expanded.set(null);
  };
  const add = () => {
    if (props.readOnly || props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS) return;
    const id = nextPromptFragmentId(props.fragments);
    const newIndex = props.fragments.length;
    props.onChange([...props.fragments, { id, title: "", content: "", enabled: true }]);
    expanded.set(newIndex);
  };

  return (
    <View style={{ gap: 8 }}>
      <If when={props.fragments.length === 0}>
        <Text testID="harness-fragment-empty" style={{ fontSize: 12, color: palette().inkSubtle }}>
          {harnessT("fragmentEmpty")}
        </Text>
      </If>

      <View
        testID="harness-rule-lane"
        onMouseMove={(e) => { if (dragIndex() !== null) pointerY.set(e.position.y); }}
        style={{ gap: 6, position: "relative" }}
      >
        <If when={insertionY() !== null}>
          <View
            testID="harness-rule-insertion-line"
            style={{ position: "absolute", left: 4, right: 4, top: insertionY() ?? 0, height: 2, borderRadius: RADIUS.pill, backgroundColor: palette().primary }}
          />
        </If>
        <Each of={props.fragments} key={(_, index) => index}>
          {(item, index) => {
            const err = () => validatePromptFragment(item(), props.fragments);
            const open = () => expanded() === index();
            const idBroken = () => err() === "invalidId" || err() === "duplicate";
            return (
              <View
                testID={`harness-fragment-card-${index()}`}
                onLayout={(e) => recordFrame(index(), e.bounds.origin.y, e.bounds.size.height)}
                style={{
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: err() ? palette().warn : open() ? palette().primary : palette().border,
                  backgroundColor: palette().surface,
                  opacity: dragIndex() === index() ? 0.5 : item().enabled ? 1 : 0.7,
                  gap: 8,
                  ...motionTransition("opacity", "micro"),
                }}
              >
                <View style={rowStyle}>
                  <If when={!props.readOnly}>
                    <View
                      testID={`harness-fragment-drag-${index()}`}
                      accessibilityLabel={harnessT("dragHandleAria")}
                      onPanStart={() => dragIndex.set(index())}
                      onPanEnd={(e) => {
                        if (dragIndex() !== index()) return;
                        const f = frames()[index()];
                        finishDrag(index(), e.cancelled, f ? f.y + f.height / 2 + e.translation.y : null);
                      }}
                      style={{ paddingHorizontal: 2, paddingVertical: 2 }}
                    >
                      <Text style={{ fontSize: 13, color: palette().inkSubtle }}>⠿</Text>
                    </View>
                  </If>
                  <Switch
                    testID={`harness-fragment-toggle-${index()}`}
                    checked={item().enabled}
                    disabled={props.readOnly}
                    accessibilityLabel={harnessT("fragmentEnabledAria")}
                    onCheckedChange={(enabled) => update(index(), { enabled })}
                  />
                  <Button
                    testID={`harness-fragment-row-${index()}`}
                    onPress={() => expanded.set(open() ? null : index())}
                    style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 }}
                  >
                    <Text style={{ numberOfLines: 1, textOverflow: "ellipsis", flex: 1, minWidth: 0, fontSize: 12, fontWeight: open() ? "600" : "500", color: item().title.trim() ? palette().ink : palette().inkSubtle }}>
                      {item().title.trim() || harnessT("fragmentUntitled")}
                    </Text>
                    <Text
                      testID={`harness-fragment-chars-${index()}`}
                      style={{
                        fontSize: 11,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                        color: exceedsMaxChars(item().content, HARNESS_PROMPT_MAX_CHARS) ? palette().destructive : palette().inkSubtle,
                      }}
                    >
                      {`${countChars(item().content)} / ${HARNESS_PROMPT_MAX_CHARS}`}
                    </Text>
                  </Button>
                  <If when={!props.readOnly}>
                    <V2Button testID={`harness-fragment-delete-${index()}`} variant="ghost" size="xs" accessibilityLabel={harnessT("fragmentDelete")} onPress={() => remove(index())}>
                      ×
                    </V2Button>
                  </If>
                </View>

                <If when={open()}>
                  <View style={{ gap: 6 }}>
                    <If when={idBroken()}>
                      <Input focusVisibleStyle={inputFocusStyle()}
                        testID={`harness-fragment-id-${index()}`}
                        value={item().id}
                        disabled={props.readOnly}
                        placeholder={harnessT("fragmentIdPlaceholder")}
                        style={fieldStyle({ density: "compact" })}
                        onChange={(e) => update(index(), { id: e.value })}
                      />
                    </If>
                    <Input focusVisibleStyle={inputFocusStyle()}
                      testID={`harness-fragment-title-${index()}`}
                      value={item().title}
                      disabled={props.readOnly}
                      placeholder={harnessT("fragmentTitlePlaceholder")}
                      style={fieldStyle({ density: "compact" })}
                      onChange={(e) => update(index(), { title: e.value })}
                    />
                    <Input focusVisibleStyle={inputFocusStyle()}
                      testID={`harness-fragment-content-${index()}`}
                      multiline={true}
                      value={item().content}
                      disabled={props.readOnly}
                      placeholder={harnessT("fragmentContentPlaceholder")}
                      style={{ ...fieldStyle({ multiline: true }), height: 80 }}
                      onChange={(e) => update(index(), { content: e.value })}
                    />
                    <If when={!props.readOnly}>
                      <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 4 }}>
                        <V2Button testID={`harness-fragment-up-${index()}`} variant="ghost" size="xs" disabled={index() === 0} accessibilityLabel={harnessT("moveUp")} onPress={() => move(index(), index() - 1)}>
                          ↑
                        </V2Button>
                        <V2Button testID={`harness-fragment-down-${index()}`} variant="ghost" size="xs" disabled={index() >= props.fragments.length - 1} accessibilityLabel={harnessT("moveDown")} onPress={() => move(index(), index() + 1)}>
                          ↓
                        </V2Button>
                      </View>
                    </If>
                  </View>
                </If>

                <If when={err() !== null}>
                  <Text testID={`harness-fragment-err-${index()}`} style={{ fontSize: 11, color: palette().warn }}>
                    {errText(err())}
                  </Text>
                </If>
              </View>
            );
          }}
        </Each>
      </View>

      <If when={!props.readOnly}>
        <View style={{ flexDirection: "row" }}>
          <V2Button
            testID="harness-fragment-add"
            variant="ghost"
            size="sm"
            disabled={props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS}
            onPress={add}
          >
            {harnessT("fragmentAdd")}
          </V2Button>
        </View>
      </If>
      <If when={props.fragments.length >= HARNESS_MAX_PROMPT_FRAGMENTS}>
        <Text testID="harness-fragment-limit" style={{ fontSize: 11, color: palette().inkMuted }}>
          {harnessT("fragmentLimitReached")}
        </Text>
      </If>
    </View>
  );
}
