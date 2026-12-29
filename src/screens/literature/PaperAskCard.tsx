import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureCitation, LiteratureRecord } from "../../client";
import { actionError } from "../../i18n/feedback";
import { ActionChip, InlineBanner, MetaTag, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { normalizeCitations } from "./bibtex";
import { lt } from "./strings";

export interface PaperQaTurn {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
  readonly citations: readonly LiteratureCitation[];
  readonly model?: string;
}

export interface PaperAskCardProps {
  passage?: string;
  page?: number;
  flat?: boolean;
  client: DroneClient;
  paper: LiteratureRecord;
  history: readonly PaperQaTurn[];
  onAppendTurn: (paperId: string, turn: PaperQaTurn) => void;
  onJumpToPage?: (page: number) => void;
  onClearPassage?: () => void;
  onSaveTurnToVault?: (turn: PaperQaTurn) => void;
  savingVault?: boolean;
  vaultBanner?: { tone: "ok" | "warn"; text: string } | null;
  testID?: string;
}

/**
 * In-page "Ask Dragonfly" Q&A card strictly scoped to the active paper.
 * Supports multi-turn history, current page + quoted passage, clickable p.N page citations,
 * and one-click saving of Q&A turns into the bound Knowledge Vault.
 */
export function PaperAskCard(props: PaperAskCardProps) {
  const questionDraft = signal<string>("");
  const asking = signal<boolean>(false);
  const askError = signal<string | null>(null);
  const quoteDismissed = signal<boolean>(false);
  let askSeq = 0;
  let prevPaperId: string | null = null;

  effect(() => {
    const paperId = props.paper.id;
    if (paperId === prevPaperId) return;
    prevPaperId = paperId;
    askSeq++;
    questionDraft.set("");
    asking.set(false);
    askError.set(null);
    quoteDismissed.set(false);
  });

  effect(() => {
    // Re-show quote bar whenever a new passage is passed in
    void props.passage;
    quoteDismissed.set(false);
  });

  const activePassage = () =>
    !quoteDismissed() && props.passage?.trim() ? props.passage.trim() : "";

  const submitQuestion = (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    const seq = ++askSeq;
    const paperId = props.paper.id;
    const activeClient = props.client;
    const passage = activePassage() || undefined;
    const page = props.page;
    const historyPayload = props.history.slice(-6).flatMap((t) => [
      { role: "user" as const, text: t.question },
      { role: "assistant" as const, text: t.answer },
    ]);

    asking.set(true);
    askError.set(null);
    questionDraft.set("");

    void (async () => {
      try {
        const res = await activeClient.literature.askAboutPaper(paperId, trimmed, {
          ...(passage ? { passage } : {}),
          ...(page ? { page } : {}),
          ...(historyPayload.length ? { history: historyPayload } : {}),
        });
        if (seq !== askSeq || props.paper.id !== paperId || props.client !== activeClient) return;
        props.onAppendTurn(paperId, {
          id: `qa-${Date.now()}-${seq}`,
          question: trimmed,
          answer: res.answer,
          citations: normalizeCitations(res.citations),
          ...(res.model ? { model: res.model } : {}),
        });
      } catch (err) {
        if (seq === askSeq && props.paper.id === paperId && props.client === activeClient) {
          askError.set(
            actionError(err, "提问未发送，请重试。", "Could not send your question. Try again."),
          );
        }
      } finally {
        if (seq === askSeq && props.paper.id === paperId && props.client === activeClient) {
          asking.set(false);
        }
      }
    })();
  };

  return (
    <View
      testID={props.testID ?? "lit-ask-card"}
      style={
        props.flat
          ? { gap: 10 }
          : {
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: SPACE.lg,
              gap: SPACE.mdOptical,
            }
      }
    >
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.md,
            fontWeight: "600",
            color: palette().ink,
          }}
        >
          {lt("lit.askTitle")}
        </Text>
        <MetaTag tone="accent">{lt("lit.askInPageBadge")}</MetaTag>
      </View>

      {/* Quick academic prompts */}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <ActionChip
          testID="lit-ask-quick-innovation"
          label={lt("lit.askQuickInnovation")}
          disabled={asking()}
          onPress={() => submitQuestion(lt("lit.askQuickInnovation"))}
        />
        <ActionChip
          testID="lit-ask-quick-stats"
          label={lt("lit.askQuickStats")}
          disabled={asking()}
          onPress={() => submitQuestion(lt("lit.askQuickStats"))}
        />
        <ActionChip
          testID="lit-ask-quick-limits"
          label={lt("lit.askQuickLimits")}
          disabled={asking()}
          onPress={() => submitQuestion(lt("lit.askQuickLimits"))}
        />
      </View>

      {/* Compact Dismissible Quoted Selection Bar above input (no floating ghost button) */}
      <If when={activePassage().length > 0}>
        <View
          testID="lit-ask-quote-bar"
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            borderLeftWidth: 3,
            borderLeftColor: palette().info,
            backgroundColor: palette().canvas,
          }}
        >
          <Text
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.xs,
              color: palette().inkMuted,
              numberOfLines: 2,
              textOverflow: "ellipsis",
            }}
          >
            {`${lt("lit.askQuotePrefix")}「${activePassage()}」`}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button
              testID="lit-quote-selection"
              variant="ghost"
              size="xs"
              onPress={() =>
                questionDraft.set(`${questionDraft()}「${activePassage()}」`)
              }
            >
              插入
            </V2Button>
            <V2Button
              testID="lit-ask-quote-dismiss"
              variant="ghost"
              size="xs"
              onPress={() => {
                quoteDismissed.set(true);
                props.onClearPassage?.();
              }}
            >
              ×
            </V2Button>
          </View>
        </View>
      </If>

      {/* Question input + submit */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input focusVisibleStyle={inputFocusStyle()}
          testID="lit-ask-input"
          value={questionDraft()}
          placeholder={lt("lit.askPlaceholder")}
          onChange={(e) => questionDraft.set(e.value)}
          onSubmit={() => submitQuestion(questionDraft())}
          style={{ ...fieldStyle({ density: "compact" }), flex: 1 }}
        />
        <V2Button
          variant="primary"
          size="sm"
          testID="lit-ask-submit-btn"
          disabled={asking() || questionDraft().trim().length === 0}
          onPress={() => submitQuestion(questionDraft())}
        >
          {asking() ? lt("lit.askSubmitting") : lt("lit.askSubmit")}
        </V2Button>
      </View>

      <If when={askError() !== null}>
        <InlineBanner tone="err" title={lt("lit.loadErrorTitle")}>
          {askError() ?? ""}
        </InlineBanner>
      </If>

      <If when={Boolean(props.vaultBanner)}>
        <InlineBanner
          tone={props.vaultBanner?.tone === "ok" ? "ok" : "warn"}
          testID="lit-ask-vault-banner"
          title={lt("lit.askTitle")}
        >
          {props.vaultBanner?.text ?? ""}
        </InlineBanner>
      </If>

      {/* Per-paper Q&A History */}
      <View testID="lit-ask-history" style={{ gap: 10 }}>
        <If when={props.history.length === 0}>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, lineHeight: 18 }}>
            {lt("lit.askEmptyHint")}
          </Text>
        </If>

        <Each of={props.history} key={(turn) => turn.id}>
          {(turn) => (
            <View
              testID={`lit-ask-turn-${turn().id}`}
              style={{
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().canvas,
                padding: 10,
                gap: 6,
              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().inkMuted,
                }}
              >
                {`${lt("lit.askUserPrefix")}${turn().question}`}
              </Text>
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.sm,
                  color: palette().ink,
                  lineHeight: 20,
                }}
              >
                {turn().answer}
              </Text>
              <If when={turn().citations.length > 0}>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingTop: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                    {lt("lit.askCitationsLabel")}
                  </Text>
                  <Each of={turn().citations} key={(c) => `${c.page ?? 0}-${c.label}`}>
                    {(citation) => (
                      <If when={Boolean(citation().page && props.onJumpToPage)}>
                        <ActionChip
                          testID="lit-ask-citation"
                          label={citation().label}
                          onPress={() => {
                            if (citation().page) props.onJumpToPage?.(citation().page!);
                          }}
                        />
                      </If>
                    )}
                  </Each>
                  <Each of={turn().citations} key={(c) => `static-${c.page ?? 0}-${c.label}`}>
                    {(citation) => (
                      <If when={!citation().page || !props.onJumpToPage}>
                        <MetaTag testID="lit-ask-citation">{citation().label}</MetaTag>
                      </If>
                    )}
                  </Each>
                </View>
              </If>

              <If when={Boolean(props.onSaveTurnToVault)}>
                <View style={{ flexDirection: "row", justifyContent: "flex-end", paddingTop: 2 }}>
                  <V2Button
                    variant="ghost"
                    size="xs"
                    testID="lit-ask-save-vault-btn"
                    disabled={props.savingVault}
                    onPress={() => props.onSaveTurnToVault?.(turn())}
                  >
                    {props.savingVault ? lt("lit.savingToVault") : lt("lit.askSaveToVault")}
                  </V2Button>
                </View>
              </If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}
