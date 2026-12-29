import { Scroll, signal, Text, View, windowSize } from "nsh";
import { Input } from "nsh/base";
import type { AskQuestionItem, AskQuestionOption, AskRequest } from "../../client";
import { language } from "../../i18n";
import { Checkbox, fieldStyle, inputFocusStyle, MetaTag, PressableRow, V2Button } from "../../primitives";
import { accentSoft, assistantName, CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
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

export interface NormalizedAskOption {
  readonly label: string;
  readonly description?: string;
  readonly recommended: boolean;
}

/** Normalize both legacy `string` and structured `{ label, description?, recommended? }` ask options. */
export function normalizeAskOption(
  option: AskQuestionOption,
  recommendedValue?: string,
  hasExplicitRecommended = false,
): NormalizedAskOption {
  if (typeof option === "string") {
    const rec = Boolean(!hasExplicitRecommended && recommendedValue && option.toLowerCase() === recommendedValue.toLowerCase());
    return { label: option, recommended: rec };
  }
  const rec =
    typeof option.recommended === "boolean"
      ? option.recommended
      : Boolean(!hasExplicitRecommended && recommendedValue && option.label.toLowerCase() === recommendedValue.toLowerCase());
  return {
    label: option.label,
    description: option.description?.trim() || undefined,
    recommended: rec,
  };
}

function normalizedOptionsFor(q: AskQuestionItem): readonly NormalizedAskOption[] {
  const hasExplicit = q.options.some((o) => typeof o !== "string" && Boolean(o.recommended));
  const recVal = q.recommendation?.value?.trim();
  return q.options.map((o) => normalizeAskOption(o, recVal, hasExplicit));
}

/**
 * Skip rendering the request title header when it is empty or duplicates the first
 * question prompt (prevents showing the exact same sentence twice).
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
  readonly inline?: boolean;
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
  const isZh = () => language() === "zh";
  const { selections, freeNotes, page } = props.draft ?? createAnswerDraft();
  const perPage = () =>
    windowSize().height < 700 || props.request.questions.some((item) => item.options.length > 4)
      ? 1
      : 2;
  const pages = () => Math.max(1, Math.ceil(props.request.questions.length / perPage()));
  const start = () => Math.min(page(), pages() - 1) * perPage();

  const toggleOption = (q: AskQuestionItem, label: string) => {
    const prev = selections()[q.id] ?? [];
    const nextList = q.multiSelect
      ? (prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label])
      : (prev[0] === label ? [] : [label]);
    selections.set({ ...selections(), [q.id]: nextList });
  };

  const optionLabels = (q: AskQuestionItem) => normalizedOptionsFor(q).map((o) => o.label);

  const isAllSelected = (q: AskQuestionItem): boolean => {
    const labels = optionLabels(q);
    if (labels.length === 0) return false;
    const picked = selections()[q.id] ?? [];
    return labels.every((lbl) => picked.includes(lbl));
  };

  const toggleAll = (q: AskQuestionItem) => {
    const nextList = isAllSelected(q) ? [] : [...optionLabels(q)];
    selections.set({ ...selections(), [q.id]: nextList });
  };

  const setNote = (questionId: string, value: string) => {
    freeNotes.set({ ...freeNotes(), [questionId]: value });
  };

  const selectedCount = (): number =>
    props.request.questions.reduce((sum, q) => sum + (selections()[q.id]?.length ?? 0), 0);

  const hasAnyAnswer = (): boolean =>
    props.request.questions.some((q) => {
      const picked = selections()[q.id];
      const note = q.allowCustomText === false ? "" : (freeNotes()[q.id]?.trim() ?? "");
      return (picked !== undefined && picked.length > 0) || Boolean(note);
    });

  const buildPayload = (): Record<string, string | string[]> => {
    const result: Record<string, string | string[]> = {};
    for (const q of props.request.questions) {
      const picked = selections()[q.id] ?? [];
      const note = q.allowCustomText === false ? "" : (freeNotes()[q.id]?.trim() ?? "");
      if (q.multiSelect) {
        result[q.id] = note ? [...picked, note] : picked;
      } else {
        const primary = picked[0] ?? "";
        result[q.id] = primary && note ? `${primary} (${note})` : primary || note || "";
      }
    }
    return result;
  };

  const submitLabel = (): string => {
    const count = selectedCount();
    return count > 1 ? ct("conv.askSubmitCount", { count }) : ct("conv.askSubmit");
  };

  const hasEyebrow = () => Boolean(props.request.kind || props.request.source?.botName);
  const kindLabel = () =>
    props.request.kind === "authorization"
      ? (isZh() ? "操作确认" : "Authorization")
      : (isZh() ? "方向确认" : "Clarification");
  const sourceLabel = () => {
    const src = props.request.source;
    if (!src?.botName) return "";
    const name = assistantName(src.botName, isZh());
    return src.taskSummary?.trim() ? `${name} · ${src.taskSummary.trim()}` : name;
  };
  const scrollMaxHeight = () => {
    const h = windowSize().height;
    return props.inline
      ? Math.max(220, Math.min(430, Math.floor(h * 0.48)))
      : Math.max(260, Math.min(480, h - 230));
  };

  return (
    <View testID={props.testID ?? "ask-card-" + props.request.requestId} style={{ gap: SPACE.md }}>
      <Scroll style={{ maxHeight: scrollMaxHeight() }} contentStyle={{ gap: props.inline ? SPACE.md : SPACE.lg, paddingRight: SPACE.xxs }}>
        <If when={hasEyebrow()}>
          <View testID="ask-card-eyebrow" style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, flexWrap: "wrap" }}>
            <If when={Boolean(props.request.kind)}>
              <MetaTag testID="ask-card-kind" tone={props.request.kind === "authorization" ? "warn" : "info"}>
                {kindLabel()}
              </MetaTag>
            </If>
            <If when={Boolean(sourceLabel())}>
              <Text testID="ask-card-source" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, flexShrink: 1, minWidth: 0, numberOfLines: 1, textOverflow: "ellipsis" }}>
                {sourceLabel()}
              </Text>
            </If>
          </View>
        </If>

        <If when={shouldShowAskCardTitle(props.request)}>
          <Text testID="ask-card-title" style={{ fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 22, fontWeight: "600", color: palette().ink }}>
            {props.request.title.trim()}
          </Text>
        </If>

        <Each of={props.request.questions.slice(start(), start() + perPage())} key={(q) => q.id}>
          {(q) => {
            const opts = () => normalizedOptionsFor(q());
            return (
              <View style={{ gap: SPACE.mdOptical }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
                  <MetaTag>{q().multiSelect ? ct("conv.askMulti") : ct("conv.askSingle")}</MetaTag>
                  <If when={q().multiSelect && q().options.length >= 2}>
                    <V2Button testID={`ask-toggle-all-${q().id}`} variant="ghost" size="xs" onPress={() => toggleAll(q())}>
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
                    paddingHorizontal: SPACE.md,
                    paddingVertical: SPACE.mdOptical,
                    gap: SPACE.xs,
                  }}
                >
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>{q().prompt}</Text>
                  <If when={Boolean(q().recommendation?.reason)}>
                    <Text testID={`ask-rec-${q().id}`} style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted }}>
                      {isZh() ? `建议理由：${q().recommendation?.reason ?? ""}` : `Why recommended: ${q().recommendation?.reason ?? ""}`}
                    </Text>
                  </If>
                </View>

                <View testID={`ask-options-${q().id}`} style={{ gap: SPACE.sm }}>
                  <Each of={opts()} key={(opt) => opt.label}>
                    {(opt) => {
                      const selected = () => (selections()[q().id] ?? []).includes(opt().label);
                      return (
                        <PressableRow
                          accessibilityLabel={opt().label}
                          selected={selected()}
                          onPress={() => toggleOption(q(), opt().label)}
                          style={{
                            minHeight: CONTROL_HEIGHT.md,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: SPACE.mdOptical,
                            paddingHorizontal: SPACE.md,
                            paddingVertical: SPACE.sm,
                            borderRadius: RADIUS.control,
                            borderWidth: 1,
                            borderColor: selected() ? palette().primary : palette().border,
                            backgroundColor: selected() ? accentSoft() : palette().surface,
                          }}
                        >
                          <If when={Boolean(q().multiSelect)}><Checkbox decorative checked={selected()} size="sm" /></If>
                          <If when={!q().multiSelect}>
                            <View style={{ width: 16, height: 16, flexShrink: 0, borderRadius: RADIUS.pill, borderWidth: 1.5, alignItems: "center", justifyContent: "center", borderColor: selected() ? palette().primary : palette().borderStrong, backgroundColor: palette().canvas }}>
                              <If when={selected()}><View style={{ width: 8, height: 8, borderRadius: RADIUS.pill, backgroundColor: palette().primary }} /></If>
                            </View>
                          </If>
                          <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
                            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flexWrap: "wrap" }}>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 18, fontWeight: selected() ? "600" : "400", color: palette().ink }}>
                                {opt().label}
                              </Text>
                              <If when={opt().recommended}>
                                <MetaTag testID={`ask-opt-rec-${q().id}`} tone="primary">
                                  {isZh() ? "推荐" : "Recommended"}
                                </MetaTag>
                              </If>
                            </View>
                            <If when={Boolean(opt().description)}>
                              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, color: palette().inkMuted }}>
                                {opt().description ?? ""}
                              </Text>
                            </If>
                          </View>
                        </PressableRow>
                      );
                    }}
                  </Each>
                </View>

                <If when={q().allowCustomText !== false}>
                  <Input
                    focusVisibleStyle={inputFocusStyle()}
                    testID={`ask-note-${q().id}`}
                    value={freeNotes()[q().id] ?? ""}
                    placeholder={ct("conv.askNotePlaceholder")}
                    onChange={(e) => setNote(q().id, e.value)}
                    style={{ ...fieldStyle(), borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: SPACE.md }}
                  />
                </If>
              </View>
            );
          }}
        </Each>
      </Scroll>

      <View style={{ flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: SPACE.sm, borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.md }}>
        <If when={pages() > 1}>
          <V2Button variant="ghost" size="sm" disabled={!start()} onPress={() => page.set(start() / perPage() - 1)}>
            {isZh() ? "上一页" : "Previous"}
          </V2Button>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
            {start() / perPage() + 1 + "/" + pages()}
          </Text>
        </If>
        <If when={start() + perPage() < props.request.questions.length}>
          <V2Button variant="secondary" size="sm" onPress={() => page.set(start() / perPage() + 1)}>
            {isZh() ? "下一页" : "Next"}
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
