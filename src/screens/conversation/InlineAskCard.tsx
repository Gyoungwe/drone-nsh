import { Scroll, signal, windowSize, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { AskQuestionItem, AskRequest } from "../../client";
import { FilterPillGroup, MetaTag, V2Button } from "../../primitives";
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
  const perPage = () => windowSize().height < 700 || props.request.questions.some(item => item.options.length > 4) ? 1 : 2;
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

  const setNote = (questionId: string, value: string) => {
    freeNotes.set({ ...freeNotes(), [questionId]: value });
  };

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

  return (
    <View testID={props.testID ?? "ask-card-" + props.request.requestId} style={{ gap: 12 }}>
      <Scroll style={{ maxHeight: 68 }}>
        <Text style={{ fontSize: 15, lineHeight: 21, fontWeight: "600", color: palette().ink }}>
          {props.request.title}
        </Text>
      </Scroll>
      <Each of={props.request.questions.slice(start(), start() + perPage())} key={(q) => q.id}>
            {(q) => (
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <Scroll style={{ flexGrow: 1, flexShrink: 1, minWidth: 0, maxHeight: 65 }}>
                    <Text style={{ fontSize: 13, lineHeight: 19, color: palette().ink }}>{q().prompt}</Text>
                  </Scroll>
                  <MetaTag>
                    {q().multiSelect ? ct("conv.askMulti") : ct("conv.askSingle")}
                  </MetaTag>
                </View>
                <FilterPillGroup
                  mode={q().multiSelect ? "multi" : "single"}
                  ariaLabel={q().prompt}
                  testID={`ask-options-${q().id}`}
                  items={q().options.map((opt) => ({
                    id: opt,
                    label: opt,
                    active: (selections()[q().id] ?? []).includes(opt),
                  }))}
                  onToggle={(opt) => toggleOption(q(), opt)}
                />
                <Input
                  testID={`ask-note-${q().id}`}
                  value={freeNotes()[q().id] ?? ""}
                  placeholder={ct("conv.askNotePlaceholder")}
                  onChange={(e) => setNote(q().id, e.value)}
                  style={{
                    minHeight: 28,
                    borderRadius: RADIUS.control,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().surfaceSubtle,
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    fontSize: 12,
                    color: palette().ink,
                  }}
                />
              </View>
            )}
          </Each>

      <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 8,
        borderTopWidth: 1, borderTopColor: palette().border, paddingTop: 12 }}>
        <If when={pages() > 1}>
          <V2Button variant="ghost" size="sm" disabled={!start()} onPress={() => page.set(start() / perPage() - 1)}>上一页</V2Button>
          <Text style={{ fontSize: 12, color: palette().inkMuted }}>{start() / perPage() + 1 + "/" + pages()}</Text>
        </If>
        <If when={start() + perPage() < props.request.questions.length}>
          <V2Button variant="secondary" size="sm" onPress={() => page.set(start() / perPage() + 1)}>下一页</V2Button>
        </If>
        <If when={start() + perPage() >= props.request.questions.length}>
          <V2Button variant="primary" size="sm" testID={"ask-submit-" + props.request.requestId}
            disabled={!hasAnyAnswer() || props.busy} busy={props.busy}
            onPress={() => void props.onSubmit(props.request.requestId, buildPayload())}>
            {ct("conv.askSubmit")}
          </V2Button>
        </If>
      </View>
    </View>
  );
}
