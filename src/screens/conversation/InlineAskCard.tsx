import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { AskQuestionItem, AskRequest } from "../../client";
import { FilterPillGroup, MetaTag, StatusChip, V2Button } from "../../primitives";
import { palette, RADIUS } from "../../theme";
import { ct } from "./strings";

export interface InlineAskCardProps {
  readonly request: AskRequest;
  readonly onSubmit: (
    requestId: string,
    answers: Record<string, string | string[]>,
  ) => Promise<void> | void;
  readonly testID?: string;
}

/**
 * Structured multi-question card (`AskRequest`):
 * - Supports single-select and multi-select option pills via `FilterPillGroup`.
 * - Optional free-text supplement per question.
 * - Transitions cleanly into a quiet answered summary after submission.
 */
export function InlineAskCard(props: InlineAskCardProps) {
  const selections = signal<Record<string, string[]>>({});
  const freeNotes = signal<Record<string, string>>({});
  const submitting = signal(false);
  const submittedAnswers = signal<Record<string, string | string[]> | null>(null);

  effect(() => {
    void props.request.requestId;
    selections.set({});
    freeNotes.set({});
    submitting.set(false);
    submittedAnswers.set(null);
  });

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

  const handleSubmit = async () => {
    if (submitting() || !hasAnyAnswer()) return;
    submitting.set(true);
    const payload = buildPayload();
    try {
      await props.onSubmit(props.request.requestId, payload);
      submittedAnswers.set(payload);
    } finally {
      submitting.set(false);
    }
  };

  const summaryPairs = (): Array<{ id: string; text: string }> => {
    const ans = submittedAnswers();
    if (!ans) return [];
    return props.request.questions.map((q) => {
      const val = ans[q.id];
      const formatted = Array.isArray(val) ? val.join(" · ") : val ?? "";
      return { id: q.id, text: formatted || "—" };
    });
  };

  return (
    <View
      testID={props.testID ?? `ask-card-${props.request.requestId}`}
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().borderStrong,
        backgroundColor: palette().surface,
        padding: 12,
        gap: 8,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View style={{ gap: 2, flex: 1 }}>
          <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkSubtle }}>
            {ct("conv.askTitle")}
          </Text>
          <Text style={{ fontSize: 14, fontWeight: "600", color: palette().ink }}>
            {props.request.title}
          </Text>
        </View>
        <If when={submittedAnswers() !== null}>
          <StatusChip tone="ok">{ct("conv.askSubmitted")}</StatusChip>
        </If>
      </View>

      <If when={submittedAnswers() === null}>
        <View style={{ gap: 8 }}>
          <Each of={props.request.questions} key={(q) => q.id}>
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
                  <Text
                    style={{
                      fontSize: 13,
                      fontWeight: "500",
                      color: palette().ink,
                      flex: 1,
                    }}
                  >
                    {q().prompt}
                  </Text>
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

          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <V2Button
              variant="primary"
              size="sm"
              testID={`ask-submit-${props.request.requestId}`}
              disabled={!hasAnyAnswer() || submitting()}
              busy={submitting()}
              onPress={() => void handleSubmit()}
            >
              {ct("conv.askSubmit")}
            </V2Button>
          </View>
        </View>
      </If>

      <If when={submittedAnswers() !== null}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <Each of={summaryPairs()} key={(item) => item.id}>
            {(item) => <MetaTag tone="accent">{item().text}</MetaTag>}
          </Each>
        </View>
      </If>
    </View>
  );
}
