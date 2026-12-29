import { Scroll, signal, windowSize, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { AskQuestionItem, AskRequest } from "../../client";
import { language } from "../../i18n";
import { Checkbox, fieldStyle, inputFocusStyle, MetaTag, PressableRow, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ct } from "./strings";

const ASK_INVISIBLE_CHARS_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u061C\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;

function normalizeAskText(value: string | undefined): string {
  return (value ?? "").replace(ASK_INVISIBLE_CHARS_RE, "").trim().replace(/\s+/g, " ");
}

function normalizeAskComparable(value: string): string {
  return value
    .toLowerCase()
    .replace(/[？?]/g, "?")
    .replace(/[！!]/g, "!")
    .replace(/[：:]/g, ":")
    .replace(/[；;]/g, ";")
    .replace(/[。]/g, ".")
    .replace(/[，]/g, ",")
    .replace(/[?!.:;,\s]+$/g, "")
    .trim();
}

/**
 * Skip rendering the request title header when it is empty or duplicates the first
 * question prompt (prevents showing the exact same sentence twice inside EditorialModal).
 */
export function shouldShowAskCardTitle(request: AskRequest): boolean {
  const title = normalizeAskText(request.title);
  if (!title) return false;
  const firstPrompt = normalizeAskText(request.questions[0]?.prompt);
  if (!firstPrompt) return true;
  if (title === firstPrompt) return false;
  const cmpTitle = normalizeAskComparable(title);
  const cmpPrompt = normalizeAskComparable(firstPrompt);
  if (cmpTitle && cmpTitle === cmpPrompt) return false;
  return true;
}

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
        contentStyle={{ gap: SPACE.lg, paddingRight: SPACE.xxs }}
      >
        <If when={shouldShowAskCardTitle(props.request)}>
          <Text
            testID="ask-card-title"
            style={{ fontSize: 15, lineHeight: 22, fontWeight: "600", color: palette().ink }}
          >
            {props.request.title.trim()}
          </Text>
        </If>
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
                  <V2Button
                    testID={`ask-toggle-all-${q().id}`}
                    variant="ghost"
                    size="xs"
                    onPress={() => toggleAll(q())}
                  >
                    {isAllSelected(q()) ? ct("conv.askClearAll") : ct("conv.askSelectAll")}
                  </V2Button>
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
                      <PressableRow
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
                          <Checkbox decorative checked={selected()} size="sm" />
                        </If>
                        <If when={!q().multiSelect}>
                          <View
                            style={{
                              width: 16,
                              height: 16,
                              flexShrink: 0,
                              borderRadius: RADIUS.pill,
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
                                  borderRadius: RADIUS.pill,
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
                      </PressableRow>
                    );
                  }}
                </Each>
              </View>

              <Input focusVisibleStyle={inputFocusStyle()}
                testID={`ask-note-${q().id}`}
                value={freeNotes()[q().id] ?? ""}
                placeholder={ct("conv.askNotePlaceholder")}
                onChange={(e) => setNote(q().id, e.value)}
                style={{
                  ...fieldStyle(),
                  borderColor: palette().border,
                  backgroundColor: palette().surfaceSubtle,
                  paddingHorizontal: 12,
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
            {language() === "zh" ? "上一页" : "Previous"}
          </V2Button>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {start() / perPage() + 1 + "/" + pages()}
          </Text>
        </If>
        <If when={start() + perPage() < props.request.questions.length}>
          <V2Button
            variant="secondary"
            size="sm"
            onPress={() => page.set(start() / perPage() + 1)}
          >
            {language() === "zh" ? "下一页" : "Next"}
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
