import { actionError } from "../../i18n/feedback";
import { effect, Scroll, signal, Text, View, windowSize } from "nsh";
import { Button, Input } from "nsh/base";
import type { DroneClient, LiteratureRecord } from "../../client";
import {
  ActionChip,
  InlineBanner,
  MetaTag,
  Segmented,
  StatusChip,
  V2Button,
} from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { LazyArtifactWebView } from "./LazyArtifactWebView";
import { lt } from "./strings";

export type TranslationDirection = "zh" | "en";

export interface PaperQaTurn {
  readonly id: string;
  readonly question: string;
  readonly answer: string;
  readonly citations: readonly string[];
}

export interface PaperAskCardProps {
  passage?: string;
  client: DroneClient;
  paper: LiteratureRecord;
  history: readonly PaperQaTurn[];
  onAppendTurn: (paperId: string, turn: PaperQaTurn) => void;
  testID?: string;
}

/**
 * In-page "Ask Dragonfly" Q&A card strictly scoped to the active paper.
 * Never navigates away to ConversationScreen or leaks across projects/papers.
 */
export function PaperAskCard(props: PaperAskCardProps) {
  const questionDraft = signal<string>("");
  const asking = signal<boolean>(false);
  const askError = signal<string | null>(null);
  let askSeq = 0;

  effect(() => {
    // Reset transient draft/error whenever switching papers
    void props.paper.id;
    askSeq++;
    questionDraft.set("");
    asking.set(false);
    askError.set(null);
  });

  const submitQuestion = (rawQuestion: string) => {
    const trimmed = rawQuestion.trim();
    if (!trimmed) return;
    const seq = ++askSeq;
    const paperId = props.paper.id;
    const activeClient = props.client;
    asking.set(true);
    askError.set(null);
    questionDraft.set("");

    void (async () => {
      try {
        const res = await activeClient.literature.askAboutPaper(paperId, trimmed);
        if (seq !== askSeq || props.paper.id !== paperId || props.client !== activeClient) return;
        props.onAppendTurn(paperId, {
          id: `qa-${Date.now()}-${seq}`,
          question: trimmed,
          answer: res.answer,
          citations: res.citations,
        });
      } catch (err) {
        if (seq === askSeq && props.paper.id === paperId && props.client === activeClient) {
          askError.set(actionError(err, "提问未发送，请重试。", "Could not send your question. Try again."));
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
      style={{
        borderRadius: RADIUS.panel,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 14,
        gap: 10,
      }}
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

      {/* Question input + submit */}
      <If when={!!props.passage?.trim()}>
        <V2Button testID="lit-quote-selection" variant="ghost" size="sm"
          onPress={() => questionDraft.set(questionDraft() + "「" + props.passage?.trim() + "」")}>引用选文</V2Button>
      </If>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Input
          testID="lit-ask-input"
          value={questionDraft()}
          placeholder={lt("lit.askPlaceholder")}
          onChange={(e) => questionDraft.set(e.value)}
          onSubmit={() => submitQuestion(questionDraft())}
          style={{
            flex: 1,
            height: 32,
            paddingHorizontal: 10,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().borderStrong,
            backgroundColor: palette().canvas,
            color: palette().ink,
            fontSize: TYPOGRAPHY.fontSize.sm,
          }}
        />
        <V2Button
          variant="primary"
          size="xs"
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

      {/* Per-paper Q&A History */}
      <View testID="lit-ask-history" style={{ gap: 8 }}>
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
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 4, paddingTop: 2 }}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                    {lt("lit.askCitationsLabel")}
                  </Text>
                  <Each of={turn().citations} key={(c) => c}>
                    {(citation) => <MetaTag testID="lit-ask-citation">{citation()}</MetaTag>}
                  </Each>
                </View>
              </If>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

export interface LiteratureReaderViewProps {
  client: DroneClient;
  paper: LiteratureRecord;
  records: readonly LiteratureRecord[];
  pdfPage?: { number: number; pages: number; html: string } | null;
  onPage?: (number: number) => void;
  previewLoading?: boolean;
  previewError?: string | null;
  qaHistory: readonly PaperQaTurn[];
  onAppendQaTurn: (paperId: string, turn: PaperQaTurn) => void;
  onSelectPaper: (record: LiteratureRecord) => void;
  onClose: () => void;
  testID?: string;
}

/**
 * Immersive dual-column PDF reader stage:
 * - Top minimal bar: Back to library + paper title/journal/year + close preview.
 * - Center/Left (~62%): On-demand original-layout PDF/HTML WebView (strictly destroyed on close/switch).
 * - Right (~38%): Card 1 Selection Translation + Card 2 In-Page Ask Dragonfly.
 */
export function LiteratureReaderView(props: LiteratureReaderViewProps) {
  const targetLang = signal<TranslationDirection>("zh");
  const selectionText = signal<string>("");
  const translating = signal<boolean>(false);
  const translatedText = signal<string | null>(null);
  const translatedModel = signal<string | null>(null);
  const translateError = signal<string | null>(null);
  let translateSeq = 0;

  effect(() => {
    void props.paper.id;
    translateSeq++;
    selectionText.set("");
    translating.set(false);
    translatedText.set(null);
    translatedModel.set(null);
    translateError.set(null);
  });

  const handleTranslate = (overrideText?: string) => {
    const raw = (overrideText ?? selectionText()).trim();
    if (!raw) {
      translateError.set(lt("lit.translateEmptyError"));
      return;
    }
    if (overrideText !== undefined) selectionText.set(overrideText);
    const seq = ++translateSeq;
    const lang = targetLang();
    const activeClient = props.client;
    translating.set(true);
    translateError.set(null);

    void (async () => {
      try {
        const res = await activeClient.literature.translateSelection(raw, lang);
        if (seq !== translateSeq || props.client !== activeClient) return;
        translatedText.set(res.translated);
        translatedModel.set(res.model);
      } catch (err) {
        if (seq === translateSeq && props.client === activeClient) {
          translateError.set(actionError(err, "翻译未完成，请重新选择文本后再试。", "Select the text again and retry translation."));
        }
      } finally {
        if (seq === translateSeq && props.client === activeClient) {
          translating.set(false);
        }
      }
    })();
  };

  const isWide = () => windowSize().width >= 900;

  return (
    <View
      testID={props.testID ?? "literature-reader-view"}
      style={{
        flex: 1,
        gap: 10,
        minHeight: 0,
      }}
    >
      {/* Top Minimal Reader Bar */}
      <View
        testID="lit-reader-header"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 10,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 240 }}>
          <V2Button
            variant="secondary"
            size="xs"
            testID="lit-reader-back-btn"
            onPress={props.onClose}
          >
            {lt("lit.readerBack")}
          </V2Button>

          <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
            <Text
              testID="lit-reader-title"
              style={{
                fontSize: TYPOGRAPHY.fontSize.md,
                fontWeight: "600",
                color: palette().ink,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.paper.title}
            </Text>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {`${props.paper.journal} · ${props.paper.year} · DOI: ${props.paper.doi}`}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <StatusChip
            tone={
              props.previewError
                ? "err"
                : props.previewLoading
                  ? "working"
                  : "ok"
            }
            testID="lit-reader-status"
          >
            {props.previewError
              ? lt("lit.previewError")
              : props.previewLoading
                ? lt("lit.previewLoading")
                : lt("lit.previewReady")}
          </StatusChip>
          <V2Button
            variant="ghost"
            size="xs"
            testID="lazy-webview-close"
            onPress={props.onClose}
          >
            {lt("lit.btnClosePreview")}
          </V2Button>
        </View>
      </View>

      {/* Compact Quick Paper Switcher Strip (tears down WebView on paper switch) */}
      <If when={props.records.length > 1}>
        <View
          testID="lit-reader-paper-strip"
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {lt("lit.readerSwitchPaper")}
          </Text>
          <Each of={props.records} key={(rec) => rec.id}>
            {(rec) => {
              const active = () => rec().id === props.paper.id;
              return (
                <Button
                  testID={`lit-row-${rec().id}`}
                  onPress={() => {
                    if (rec().id !== props.paper.id) {
                      props.onSelectPaper(rec());
                    }
                  }}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 4,
                    borderRadius: RADIUS.pill,
                    borderWidth: 1,
                    borderColor: active() ? palette().ink : palette().border,
                    backgroundColor: active() ? palette().ink : palette().surface,
                    maxWidth: 260,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.xs,
                      fontWeight: active() ? "600" : "400",
                      color: active() ? palette().primaryForeground : palette().inkMuted,
                      numberOfLines: 1,
                      textOverflow: "ellipsis",
                    }}
                  >
                    {`${rec().year} · ${rec().title}`}
                  </Text>
                </Button>
              );
            }}
          </Each>
        </View>
      </If>

      {/* Dual-Column Immersive Stage: ~62% Original PDF + ~38% Translation & Ask Dragonfly */}
      <View
        style={{
          flex: 1,
          flexDirection: isWide() ? "row" : "column",
          gap: 14,
          minHeight: 0,
        }}
      >
        {/* Center/Left ~62% PDF WebView Column */}
        <View
          testID="lit-reader-pdf-column"
          style={{
            flex: isWide() ? 62 : 1,
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <If when={!!props.pdfPage}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 6 }}>
              <V2Button testID="pdf-prev" variant="ghost" size="sm" disabled={props.pdfPage?.number === 1}
                onPress={() => props.onPage?.(props.pdfPage!.number - 1)}>上一页</V2Button>
              <Text style={{ fontSize: 12, color: palette().inkMuted }}>{props.pdfPage?.number + " / " + props.pdfPage?.pages}</Text>
              <V2Button testID="pdf-next" variant="ghost" size="sm" disabled={props.pdfPage?.number === props.pdfPage?.pages}
                onPress={() => props.onPage?.(props.pdfPage!.number + 1)}>下一页</V2Button>
            </View>
          </If>
          <LazyArtifactWebView
            open={true}
            pdfHtml={props.pdfPage?.html}
            onPassage={text => {
              translateSeq++;
              translating.set(false);
              translatedText.set(null);
              translatedModel.set(null);
              selectionText.set(text);
              translateError.set(null);
            }}
            title={props.paper.title}
            kind={props.paper.previewKind}
            loading={props.previewLoading}
            error={props.previewError}
            onClose={props.onClose}
            hideHeader={true}
            fillHeight={true}
            testID="lazy-artifact-webview"
          />
        </View>

        {/* Right ~38% Tools Column (Selection Translation + In-Page Ask Dragonfly) */}
        <View
          testID="lit-reader-tools-column"
          style={{
            flex: isWide() ? 38 : 1,
            minWidth: isWide() ? 300 : 0,
            minHeight: 0,
          }}
        >
          <Scroll style={{ flex: 1 }} contentStyle={{ gap: 12, paddingBottom: 12 }}>
            {/* Card 1 · Selection Translation */}
            <View
              testID="lit-translate-card"
              style={{
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                backgroundColor: palette().surface,
                padding: 14,
                gap: 10,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.md,
                    fontWeight: "600",
                    color: palette().ink,
                  }}
                >
                  {lt("lit.translateTitle")}
                </Text>
                <Segmented<TranslationDirection>
                  testID="lit-translate-dir-segmented"
                  label={lt("lit.translateDirLabel")}
                  size="sm"
                  value={targetLang()}
                  onChange={(dir) => targetLang.set(dir)}
                  options={[
                    { value: "zh", label: lt("lit.translateDirEnZh") },
                    { value: "en", label: lt("lit.translateDirZhEn") },
                  ]}
                />
              </View>

              {/* Quick selection passage chips */}
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <If when={!!props.paper.abstractEn?.trim()}>
                <ActionChip
                  testID="lit-translate-sample-en"
                  label={lt("lit.translateSampleEn")}
                  onPress={() => {
                    targetLang.set("zh");
                    selectionText.set(props.paper.abstractEn);
                    translateError.set(null);
                  }}
                />
                </If>
                <If when={!!props.paper.abstractZh?.trim()}>
                <ActionChip
                  testID="lit-translate-sample-zh"
                  label={lt("lit.translateSampleZh")}
                  onPress={() => {
                    targetLang.set("en");
                    selectionText.set(props.paper.abstractZh);
                    translateError.set(null);
                  }}
                />
                </If>
              </View>

              <Input
                testID="lit-translate-input"
                multiline={true}
                value={selectionText()}
                placeholder={lt("lit.translatePlaceholder")}
                onChange={(e) => {
                  selectionText.set(e.value);
                  if (translateError()) translateError.set(null);
                }}
                style={{
                  minHeight: 68,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  borderRadius: RADIUS.control,
                  borderWidth: 1,
                  borderColor: palette().borderStrong,
                  backgroundColor: palette().canvas,
                  color: palette().ink,
                  fontSize: TYPOGRAPHY.fontSize.sm,
                }}
              />

              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                <If when={translatedModel() !== null}>
                  <MetaTag tone="accent" testID="lit-translate-model-badge">
                    {lt("lit.translateModelLabel", { model: translatedModel() ?? "" })}
                  </MetaTag>
                </If>
                <If when={translatedModel() === null}>
                  <View />
                </If>
                <V2Button
                  variant="primary"
                  size="xs"
                  testID="lit-translate-submit-btn"
                  disabled={translating()}
                  onPress={() => handleTranslate()}
                >
                  {translating() ? lt("lit.translateSubmitting") : lt("lit.translateSubmit")}
                </V2Button>
              </View>

              <If when={translateError() !== null}>
                <InlineBanner tone="warn" title={lt("lit.translateTitle")}>
                  {translateError() ?? ""}
                </InlineBanner>
              </If>

              <If when={translatedText() !== null}>
                <View
                  testID="lit-translate-result"
                  style={{
                    borderRadius: RADIUS.overlay,
                    borderWidth: 1,
                    borderColor: palette().border,
                    backgroundColor: palette().canvas,
                    padding: 10,
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: TYPOGRAPHY.fontSize.sm,
                      color: palette().ink,
                      lineHeight: 20,
                    }}
                  >
                    {translatedText() ?? ""}
                  </Text>
                </View>
              </If>
            </View>

            {/* Card 2 · In-Page Ask Dragonfly */}
            <PaperAskCard
              passage={selectionText()}
              client={props.client}
              paper={props.paper}
              history={props.qaHistory}
              onAppendTurn={props.onAppendQaTurn}
              testID="lit-ask-card"
            />
          </Scroll>
        </View>
      </View>
    </View>
  );
}
