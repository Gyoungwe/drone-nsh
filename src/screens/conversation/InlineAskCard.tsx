import { Scroll, signal, windowSize, Text, View } from "nsh";
import { Button, Input } from "nsh/base";
import type { AskQuestionItem, AskRequest } from "../../client";
import { MetaTag, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ct } from "./strings";

export interface InlineAskCardProps {
  readonly draft?: ReturnType<typeof createAnswerDraft>;
  readonly busy?: boolean;
  readonly request: AskRequest;
  readonly onSubmit: (
    requestId: string,
    answers: Record<string, string | string[]>,
  ) => Promise<void> | void;
  readonly testID?: string;
}

export function createAnswerDraft() {
  return {
    selections: signal<Record<string, string[]>>({}),
    freeNotes: signal<Record<string, string>>({}),
    page: signal(0),
  };
}

export function InlineAskCard(props: InlineAskCardProps) {
  const { selections, freeNotes, page } = props.draft ?? createAnswerDraft();
  const perPage = () =>
    windowSize().height < 700 || props.request.questions.some((item) => item.options.length > 4)
      ? 1
      : 2;
  const pages = () => Math.ceil(props.request.questions.length / perPage());
  const start = () => Math.min(page(), pages() - 1) * perPage();

  const toggleOption = (q: AskQuestionItem, option: string) => {
    const prev = selections()[q.id] ?? [];
    let nextList: string[];
    if (q.multiSelect) {
      nextList = prev.includes(option)
        ? prev.filter((item) => item !== option)
        : [...prev, option];
    } else {
      nextList = prev[0] === option ? [] : [option];
    }
    selections.set({ ...selections(), [q.id]: nextList });
  };

  const isAllSelected = (q: AskQuestionItem): boolean => {
    if (q.options.length === 0) return false;
    const picked = selections()[q.id] ?? [];
    return q.options.every((opt) => picked.includes(opt));
  };

  const toggleAll = (q: AskQuestionItem) => {
    const nextList = isAllSelected(q) ? [] : [...q.options];
    selections.set({ ...selections(), [q.id]: nextList });
  };

  const setNote = (questionId: string, value: string) => {
    freeNotes.set({ ...freeNotes(), [questionId]: value });
  };

  const selectedCount = (): number =>
    props.request.questions.reduce(
      (sum, q) => sum + (selections()[q.id]?.length ?? 0),
      0,
    );

  const hasAnyAnswer = (): boolean =>
    props.request.questions.some((q) => {
      const picked = selections()[q.id];
      const note = freeNotes()[q.id]?.trim();
      return (picked !== undefined && picked.length > 0) || Boolean(note);
    });

  const buildPayload = (): Record<string, string | string[]> => {
    const result: Record<string, string | string[]> = {};
    for (const q of props.request.questions) {
      const picked = selections()[q.id] ?? [];
      const note = freeNotes()[q.id]?.trim();
      if (q.multiSelect) {
        result[q.id] = note ? [...picked, note] : picked;
      } else {
        const primary = picked[0] ?? "";
        result[q.id] =
          primary && note ? `${primary} (${note})` : primary || note || "";
      }
    }
    return result;
  };

  const submitLabel = (): string => {
    const count = selectedCount();
    return count > 1
      ? ct("conv.askSubmitCount", { count })
      : ct("conv.askSubmit");
  };

  return (
    <View testID={props.testID ?? "ask-card-" + props.request.requestId} style={{ gap: 12 }}>
      <Scroll
        style={{ maxHeight: Math.max(260, Math.min(480, windowSize().height - 230)) }}
        contentStyle={{ gap: 14, paddingRight: 2 }}
      >
        <Text style={{ fontSize: 15, lineHeight: 22, fontWeight: "600", color: palette().ink }}>
          {props.request.title}
        </Text>
        <Each of={props.request.questions.slice(start(), start() + perPage())} key={(q) => q.id}>
          {(q) => (
            <View style={{ gap: 10 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <MetaTag>
                  {q().multiSelect ? ct("conv.askMulti") : ct("conv.askSingle")}
                </MetaTag>
                <If when={q().multiSelect && q().options.length >= 2}>
                  <Button
                    testID={`ask-toggle-all-${q().id}`}
                    onPress={() => toggleAll(q())}
                    style={{
                      paddingHorizontal: 4,
                      paddingVertical: 2,
                      borderRadius: RADIUS.tag,
                      backgroundColor: "transparent",
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "500", color: palette().inkMuted }}>
                      {isAllSelected(q()) ? ct("conv.askClearAll") : ct("conv.askSelectAll")}
                    </Text>
                  </Button>
                </If>
              </View>

              <View
                testID={`ask-prompt-${q().id}`}
                style={{
                  backgroundColor: palette().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: palette().border,
                  borderRadius: RADIUS.control,
                  paddingHorizontal: 12,
                  paddingVertical: 10,
                }}
              >
                <Text style={{ fontSize: 13, lineHeight: 20, color: palette().ink }}>
                  {q().prompt}
                </Text>
              </View>

              <View testID={`ask-options-${q().id}`} style={{ gap: 8 }}>
                <Each of={q().options} key={(opt) => opt}>
                  {(opt) => {
                    const selected = () => (selections()[q().id] ?? []).includes(opt());
                    return (
                      <Button
                        accessibilityLabel={opt()}
                        onPress={() => toggleOption(q(), opt())}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 10,
                          paddingHorizontal: 12,
                          paddingVertical: 10,
                          borderRadius: RADIUS.control,
                          borderWidth: 1,
                          borderColor: selected() ? palette().ink : palette().border,
                          backgroundColor: selected() ? palette().surfaceSubtle : palette().surface,
                        }}
                      >
                        <If when={q().multiSelect}>
                          <View
                            style={{
                              width: 16,
                              height: 16,
                              flexShrink: 0,
                              borderRadius: 4,
                              borderWidth: 1.5,
                              alignItems: "center",
                              justifyContent: "center",
                              borderColor: selected() ? palette().ink : palette().borderStrong,
                              backgroundColor: selected() ? palette().ink : palette().surface,
                            }}
                          >
                            <If when={selected()}>
                              <Text
                                style={{
                                  fontSize: 11,
                                  lineHeight: 12,
                                  fontWeight: "700",
                                  color: palette().primaryForeground,
                                }}
                              >
                                ✓
                              </Text>
                            </If>
                          </View>
                        </If>
                        <If when={!q().multiSelect}>
                          <View
                            style={{
                              width: 16,
                              height: 16,
                              flexShrink: 0,
                              borderRadius: 8,
                              borderWidth: 1.5,
                              alignItems: "center",
                              justifyContent: "center",
                              borderColor: selected() ? palette().ink : palette().borderStrong,
                              backgroundColor: palette().surface,
                            }}
                          >
                            <If when={selected()}>
                              <View
                                style={{
                                  width: 8,
                                  height: 8,
                                  borderRadius: 4,
                                  backgroundColor: palette().ink,
                                }}
                              />
                            </If>
                          </View>
                        </If>
                        <Text
                          style={{
                            flex: 1,
                            minWidth: 0,
                            fontSize: 13,
                            lineHeight: 19,
                            fontWeight: selected() ? "600" : "400",
                            color: palette().ink,
                          }}
                        >
                          {opt()}
                        </Text>
                      </Button>
                    );
                  }}
                </Each>
              </View>

              <Input
                testID={`ask-note-${q().id}`}
                value={freeNotes()[q().id] ?? ""}
                placeholder={ct("conv.askNotePlaceholder")}
                onChange={(e) => setNote(q().id, e.value)}
                style={{
                  minHeight: 34,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  fontSize: 12,
                  color: palette().ink,
                }}
              />
            </View>
          )}
        </Each>
      </Scroll>

      <View
        style={{
          flexDirection: "row",
          justifyContent: "flex-end",
          alignItems: "center",
          gap: 8,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          paddingTop: 12,
        }}
      >
        <If when={pages() > 1}>
          <V2Button
            variant="ghost"
            size="sm"
            disabled={!start()}
            onPress={() => page.set(start() / perPage() - 1)}
          >
            上一页
          </V2Button>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>
            {start() / perPage() + 1 + "/" + pages()}
          </Text>
        </If>
        <If when={start() + perPage() < props.request.questions.length}>
          <V2Button
            variant="secondary"
            size="sm"
            onPress={() => page.set(start() / perPage() + 1)}
          >
            下一页
          </V2Button>
        </If>
        <If when={start() + perPage() >= props.request.questions.length}>
          <V2Button
            variant="primary"
            size="sm"
            testID={"ask-submit-" + props.request.requestId}
            disabled={!hasAnyAnswer() || props.busy}
            busy={props.busy}
            onPress={() => void props.onSubmit(props.request.requestId, buildPayload())}
          >
            {submitLabel()}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
