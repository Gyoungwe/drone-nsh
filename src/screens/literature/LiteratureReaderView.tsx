import {
  Clipboard,
  effect,
  keymap,
  PanResponder,
  Scroll,
  signal,
  Text,
  View,
  windowSize,
} from "nsh";
import { Button, Input } from "nsh/base";
import type {
  DroneClient,
  LiteratureCitation,
  LiteratureOutlineItem,
  LiteratureRecord,
  LiteratureSearchHit,
  LiteratureTranslationTerm,
  ModelInfo,
  ProviderAuthInfo,
} from "../../client";
import { connectedModels, modelOptions as buildModelOptions } from "../../client/model-options";
import { language } from "../../i18n";
import { actionError } from "../../i18n/feedback";
import {
  ActionChip,
  InlineBanner,
  MetaTag,
  Segmented,
  Select,
  StatusChip,
  Switch,
  V2Button,
} from "../../primitives";
import { fieldStyle } from "../../primitives/fields";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import {
  formatBibTeX,
  hasValidPaperYear,
  normalizeCitations,
  normalizeTerms,
} from "./bibtex";
import { LazyArtifactWebView } from "./LazyArtifactWebView";
import {
  LiteratureReaderToolbar,
  type PdfScrollMode,
  type PdfZoomPreset,
} from "./LiteratureReaderToolbar";
import { lt } from "./strings";

export type TranslationDirection = "zh" | "en";
export type ReaderRightTab = "translate" | "ask" | "outline";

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
              padding: 14,
              gap: 10,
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
        <Input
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
                        <Button
                          testID="lit-ask-citation"
                          accessibilityLabel={citation().label}
                          onPress={() => {
                            if (citation().page) props.onJumpToPage?.(citation().page!);
                          }}
                          style={{
                            paddingHorizontal: 8,
                            paddingVertical: 3,
                            borderRadius: RADIUS.pill,
                            borderWidth: 1,
                            borderColor: palette().info,
                            backgroundColor: palette().surface,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11,
                              fontWeight: "600",
                              color: palette().info,
                            }}
                          >
                            {citation().label}
                          </Text>
                        </Button>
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

export interface LiteratureReaderViewProps {
  client: DroneClient;
  paper: LiteratureRecord;
  records: readonly LiteratureRecord[];
  stageWidth?: number;
  initialTab?: ReaderRightTab;
  pdfPage?: { number: number; pages: number; html: string } | null;
  onPage?: (number: number) => void;
  previewLoading?: boolean;
  previewError?: string | null;
  onRetryPreview?: () => void;
  qaHistory: readonly PaperQaTurn[];
  onAppendQaTurn: (paperId: string, turn: PaperQaTurn) => void;
  onSelectPaper: (record: LiteratureRecord) => void;
  onClose: () => void;
  testID?: string;
}

/**
 * Immersive PDF Reader Stage (Zotero + Readwise Reader class):
 * - Single clean back button + compact paper switcher Select + collapsible/resizable right rail.
 * - PDF Toolbar: Zoom presets, page jump input, Single / Continuous scroll mode, ⌘F full-text search.
 * - Right Rail 3 Tabs:
 *   1. 划词翻译: Auto-translate on selection (300ms debounce + toggle), model switcher, glossary terms, copy/quote/save to Vault.
 *   2. 问蜻蜓: Compact quote bar, multi-turn history, clickable p.N page citations, save Q&A to Vault.
 *   3. 详情与大纲: Clickable PDF Outline tree + metadata & BibTeX copy.
 */
export function LiteratureReaderView(props: LiteratureReaderViewProps) {
  const rightTab = signal<ReaderRightTab>(props.initialTab ?? "translate");
  const railOpen = signal<boolean>(true);
  const railWidth = signal<number>(390);

  // PDF viewer toolbar state
  const zoom = signal<PdfZoomPreset>("fit");
  const scrollMode = signal<PdfScrollMode>("single");
  const continuousHtml = signal<string | null>(null);
  const searchOpen = signal<boolean>(false);
  const searchQuery = signal<string>("");
  const searching = signal<boolean>(false);
  const searchHits = signal<readonly LiteratureSearchHit[]>([]);
  const activeHitIndex = signal<number>(0);

  // Outline state
  const outlineItems = signal<readonly LiteratureOutlineItem[]>([]);
  const outlineLoading = signal<boolean>(false);

  // Translation state
  const autoTranslate = signal<boolean>(true);
  const targetLang = signal<TranslationDirection>("zh");
  const selectionText = signal<string>("");
  const translating = signal<boolean>(false);
  const translatedText = signal<string | null>(null);
  const translatedModel = signal<string | null>(null);
  const translatedTerms = signal<readonly LiteratureTranslationTerm[]>([]);
  const translateError = signal<string | null>(null);
  const copyFeedback = signal<string | null>(null);

  // Model selector state
  const models = signal<readonly ModelInfo[]>([]);
  const selectedTranslationModel = signal<string>("");

  // Vault save feedback
  const savingVault = signal<boolean>(false);
  const vaultBanner = signal<{ tone: "ok" | "warn"; text: string } | null>(null);

  let translateSeq = 0;
  let modelPatchSeq = 0;
  let autoTimer: number | undefined;
  let searchSeq = 0;
  let outlineSeq = 0;
  let continuousSeq = 0;
  let dragStartWidth = 390;

  const pan = PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      dragStartWidth = railWidth();
    },
    onPanResponderMove: (_, gesture) => {
      const maxW = Math.max(340, Math.min(560, Math.floor((props.stageWidth ?? windowSize().width) * 0.52)));
      const next = Math.max(300, Math.min(maxW, dragStartWidth - gesture.dx));
      railWidth.set(next);
    },
  });

  // Bind ⌘F for in-paper full-text search while reader is mounted
  effect(() => {
    const unbind = keymap.bind({
      "mod+f": () => {
        searchOpen.set(true);
      },
    });
    return () => {
      if (typeof unbind === "function") unbind();
    };
  });

  // Load available models & current translationModel setting (strictly enabled & connected only)
  effect(() => {
    const activeClient = props.client;
    let cancelled = false;
    void Promise.all([
      activeClient.settings.listModels().catch(() => [] as ModelInfo[]),
      activeClient.settings.listProviders().catch(() => [] as ProviderAuthInfo[]),
      activeClient.settings.get().catch(() => null),
    ]).then(([modelList, providerList, snap]) => {
      if (cancelled) return;
      const connected = connectedModels(modelList, providerList);
      models.set(connected);
      const enabledOptions = buildModelOptions(connected);
      const preferred = snap?.translationModel ?? snap?.defaultModel ?? "";
      const valid = enabledOptions.find((o) => o.value === preferred)?.value ?? enabledOptions[0]?.value ?? "";
      selectedTranslationModel.set(valid);
    });
    return () => {
      cancelled = true;
    };
  });

  // Reset per-paper state & fetch PDF outline only when switching to a different paper ID
  let prevReaderPaperId: string | null = null;
  effect(() => {
    const paperId = props.paper.id;
    const activeClient = props.client;
    if (paperId === prevReaderPaperId) return;
    prevReaderPaperId = paperId;
    translateSeq++;
    searchSeq++;
    continuousSeq++;
    if (autoTimer !== undefined) clearTimeout(autoTimer);
    selectionText.set("");
    translating.set(false);
    translatedText.set(null);
    translatedModel.set(null);
    translatedTerms.set([]);
    translateError.set(null);
    copyFeedback.set(null);
    vaultBanner.set(null);
    searchHits.set([]);
    activeHitIndex.set(0);
    continuousHtml.set(null);

    const seq = ++outlineSeq;
    outlineLoading.set(true);
    void (async () => {
      try {
        const items = activeClient.literature.outline
          ? await activeClient.literature.outline(paperId)
          : [];
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineItems.set(items);
        }
      } catch {
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineItems.set([]);
        }
      } finally {
        if (seq === outlineSeq && props.paper.id === paperId) {
          outlineLoading.set(false);
        }
      }
    })();

    return () => {
      if (autoTimer !== undefined) clearTimeout(autoTimer);
    };
  });

  // Invalidate pending/in-flight auto-translation on page flip to prevent stale cross-page races
  let prevPageNumber: number | undefined;
  effect(() => {
    const nextPage = props.pdfPage?.number;
    if (prevPageNumber === undefined) {
      prevPageNumber = nextPage;
      return;
    }
    if (nextPage === prevPageNumber) return;
    prevPageNumber = nextPage;
    if (autoTimer !== undefined) {
      clearTimeout(autoTimer);
      autoTimer = undefined;
    }
    translateSeq++;
    translating.set(false);
  });

  // Build continuous-scroll stitched HTML when scrollMode === "continuous"
  effect(() => {
    const mode = scrollMode();
    const pageInfo = props.pdfPage;
    const paperId = props.paper.id;
    const activeClient = props.client;
    if (mode !== "continuous" || !pageInfo || !activeClient.literature.previewPage) {
      continuousHtml.set(null);
      return;
    }
    const seq = ++continuousSeq;
    const total = Math.min(pageInfo.pages, 6);
    void (async () => {
      try {
        const fetched: string[] = [];
        for (let start = 1; start <= total; start += 2) {
          if (seq !== continuousSeq || props.paper.id !== paperId) return;
          const batchNums = start + 1 <= total ? [start, start + 1] : [start];
          const batchHtml = await Promise.all(
            batchNums.map((pageNum) =>
              activeClient.literature
                .previewPage!(paperId, pageNum)
                .then((res) => res.html)
                .catch(() => ""),
            ),
          );
          fetched.push(...batchHtml);
        }
        if (seq !== continuousSeq || props.paper.id !== paperId) return;
        continuousHtml.set(stitchContinuousPdfHtml(fetched, pageInfo.html));
      } catch {
        if (seq === continuousSeq) continuousHtml.set(null);
      }
    })();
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
    const paperId = props.paper.id;
    const activeClient = props.client;
    translating.set(true);
    translateError.set(null);
    copyFeedback.set(null);

    void (async () => {
      try {
        const res = await activeClient.literature.translateSelection(raw, lang);
        if (seq !== translateSeq || props.paper.id !== paperId || props.client !== activeClient) return;
        translatedText.set(res.translatedText ?? res.translated);
        translatedModel.set(res.model || selectedTranslationModel() || null);
        translatedTerms.set(normalizeTerms(res.terms));
      } catch (err) {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) {
          translateError.set(
            actionError(
              err,
              "翻译未完成，请重新选择文本后再试。",
              "Select the text again and retry translation.",
            ),
          );
        }
      } finally {
        if (seq === translateSeq && props.paper.id === paperId && props.client === activeClient) {
          translating.set(false);
        }
      }
    })();
  };

  const handleSelectionFromPdf = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    selectionText.set(clean);
    translateError.set(null);
    rightTab.set("translate");
    if (!railOpen()) railOpen.set(true);

    if (autoTimer !== undefined) clearTimeout(autoTimer);
    if (!autoTranslate()) {
      translateSeq++;
      translating.set(false);
      translatedText.set(null);
      translatedModel.set(null);
      translatedTerms.set([]);
      return;
    }
    autoTimer = setTimeout(() => {
      handleTranslate(clean);
    }, 300) as unknown as number;
  };

  const handleTranslationModelChange = (modelRef: string) => {
    if (!modelOptions().some((o) => o.value === modelRef)) return;
    const prev = selectedTranslationModel();
    const seq = ++modelPatchSeq;
    selectedTranslationModel.set(modelRef);
    translateError.set(null);
    void props.client.settings.patch({ translationModel: modelRef }).catch((err) => {
      if (seq !== modelPatchSeq) return;
      selectedTranslationModel.set(prev);
      translateError.set(
        actionError(err, "保存翻译模型失败，请重试。", "Failed to save translation model."),
      );
    });
  };

  const handleSaveToVault = (payload: Parameters<NonNullable<DroneClient["literature"]["saveExcerptToVault"]>>[1]) => {
    const activeClient = props.client;
    const paperId = props.paper.id;
    savingVault.set(true);
    vaultBanner.set(null);

    void (async () => {
      try {
        if (activeClient.literature.saveExcerptToVault) {
          const res = await activeClient.literature.saveExcerptToVault(paperId, payload);
          vaultBanner.set({
            tone: "ok",
            text: lt("lit.savedToVaultBanner", { path: res.path }),
          });
          return;
        }
        // Fallback: write directly via knowledge.createNote if older host lacks saveExcerptToVault
        const vaults = await activeClient.knowledge.listVaults();
        if (!vaults.some((v) => v.active)) {
          vaultBanner.set({ tone: "warn", text: lt("lit.saveToVaultNoVault") });
          return;
        }
        const slug = paperId.replace(/[^a-zA-Z0-9_-]/g, "-");
        const path = `literature/${slug}-notes.md`;
        const content = [
          `# ${payload.title || props.paper.title}`,
          payload.quote ? `> ${payload.quote}` : "",
          payload.translation ?? "",
          payload.qaSummary ?? "",
        ]
          .filter(Boolean)
          .join("\n\n");
        await activeClient.knowledge.createNote({
          path,
          title: payload.title || props.paper.title,
          content,
          tags: ["literature", ...(payload.tags ?? [])],
        });
        vaultBanner.set({
          tone: "ok",
          text: lt("lit.savedToVaultBanner", { path }),
        });
      } catch (err) {
        const errCode = (err as { code?: unknown } | null)?.code;
        const msg = err instanceof Error ? err.message : String(err ?? "");
        const noVault =
          errCode === "VAULT_NOT_BOUND" ||
          /no vault|vault not bound|bind a knowledge vault|NOT_FOUND/i.test(msg);
        vaultBanner.set({
          tone: "warn",
          text: noVault
            ? lt("lit.saveToVaultNoVault")
            : actionError(err, "写入知识库失败，请稍后重试。", "Failed to save to Knowledge Vault."),
        });
      } finally {
        savingVault.set(false);
      }
    })();
  };

  const handleInPaperSearch = () => {
    const q = searchQuery().trim();
    if (!q) {
      searchHits.set([]);
      activeHitIndex.set(0);
      return;
    }
    const seq = ++searchSeq;
    const paperId = props.paper.id;
    const activeClient = props.client;
    searching.set(true);
    void (async () => {
      try {
        let hits: LiteratureSearchHit[];
        if (activeClient.literature.searchInPaper) {
          hits = await activeClient.literature.searchInPaper(paperId, q);
        } else {
          const hay = `${props.paper.title} ${props.paper.abstractEn} ${props.paper.abstractZh}`;
          hits = hay.toLowerCase().includes(q.toLowerCase())
            ? [{ page: props.pdfPage?.number ?? 1, snippet: hay.slice(0, 90), matchCount: 1 }]
            : [];
        }
        if (seq !== searchSeq || props.paper.id !== paperId) return;
        searchHits.set(hits);
        activeHitIndex.set(0);
        if (hits[0]?.page && hits[0].page !== props.pdfPage?.number) {
          props.onPage?.(hits[0].page);
        }
      } catch {
        if (seq === searchSeq) searchHits.set([]);
      } finally {
        if (seq === searchSeq) searching.set(false);
      }
    })();
  };

  const handleStepHit = (delta: -1 | 1) => {
    const hits = searchHits();
    if (!hits.length) return;
    const nextIdx = (activeHitIndex() + delta + hits.length) % hits.length;
    activeHitIndex.set(nextIdx);
    const targetPage = hits[nextIdx]?.page;
    if (targetPage && targetPage !== props.pdfPage?.number) {
      props.onPage?.(targetPage);
    }
  };

  const effectiveWidth = () => props.stageWidth ?? windowSize().width;
  const isWide = () => effectiveWidth() >= 820;
  const currentPage = () => props.pdfPage?.number ?? props.paper.lastPage ?? 1;
  const totalPages = () => props.pdfPage?.pages ?? props.paper.pageCount ?? 1;

  const modelOptions = () => buildModelOptions(models());

  const paperOptions = () =>
    props.records.map((rec) => ({
      value: rec.id,
      label: hasValidPaperYear(rec.year) ? `${rec.year} · ${rec.title}` : rec.title,
    }));

  const effectivePdfHtml = () =>
    scrollMode() === "continuous" && continuousHtml()
      ? continuousHtml()!
      : props.pdfPage?.html;

  return (
    <View
      testID={props.testID ?? "literature-reader-view"}
      style={{
        flex: 1,
        gap: 10,
        minHeight: 0,
      }}
    >
      {/* Clean Single-Row Reader Header (merged Back button + Paper Switcher Select + Rail Toggle) */}
      <View
        testID="lit-reader-header"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          paddingHorizontal: 14,
          paddingVertical: 9,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, minWidth: 220 }}>
          <V2Button
            variant="secondary"
            size="sm"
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
              {[
                props.paper.journal?.trim(),
                hasValidPaperYear(props.paper.year) ? String(props.paper.year) : "",
                props.paper.doi?.trim() ? `DOI: ${props.paper.doi.trim()}` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "—"}
            </Text>
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <If when={props.records.length > 1}>
            <Select
              testID="lit-reader-paper-select"
              label={lt("lit.readerSwitchPaper")}
              size="sm"
              triggerWidth={200}
              value={props.paper.id}
              onChange={(nextId) => {
                const target = props.records.find((r) => r.id === nextId);
                if (target && target.id !== props.paper.id) {
                  props.onSelectPaper(target);
                }
              }}
              options={paperOptions()}
            />
          </If>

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
            size="sm"
            testID="lit-reader-toggle-rail"
            onPress={() => railOpen.set(!railOpen())}
          >
            {railOpen() ? lt("lit.readerToggleRailHide") : lt("lit.readerToggleRailShow")}
          </V2Button>
        </View>
      </View>

      {/* Main Split Stage: PDF Column + Draggable Resizer + 3-Tab Right Rail */}
      <View
        style={{
          flex: 1,
          flexDirection: isWide() ? "row" : "column",
          gap: isWide() ? 0 : 12,
          minHeight: 0,
        }}
      >
        {/* Left: PDF Toolbar + Original-Layout WebView */}
        <View
          testID="lit-reader-pdf-column"
          style={{
            flex: 1,
            gap: 8,
            minWidth: 0,
            minHeight: 0,
          }}
        >
          <LiteratureReaderToolbar
            currentPage={currentPage()}
            totalPages={totalPages()}
            zoom={zoom()}
            scrollMode={scrollMode()}
            searchOpen={searchOpen()}
            searchQuery={searchQuery()}
            searching={searching()}
            searchHits={searchHits()}
            activeHitIndex={activeHitIndex()}
            onPageChange={(p) => props.onPage?.(p)}
            onZoomChange={(z) => zoom.set(z)}
            onScrollModeChange={(m) => scrollMode.set(m)}
            onToggleSearch={() => {
              const next = !searchOpen();
              searchOpen.set(next);
              if (!next) {
                searchQuery.set("");
                searchHits.set([]);
              }
            }}
            onSearchQueryChange={(q) => searchQuery.set(q)}
            onSearchSubmit={handleInPaperSearch}
            onStepHit={handleStepHit}
          />

          <LazyArtifactWebView
            open={true}
            pdfHtml={effectivePdfHtml()}
            zoom={zoom()}
            highlightQuery={searchOpen() && searchHits().length > 0 ? searchQuery() : undefined}
            onPassage={handleSelectionFromPdf}
            title={props.paper.title}
            kind={props.paper.previewKind}
            loading={props.previewLoading}
            error={props.previewError}
            onRetry={props.onRetryPreview}
            onClose={props.onClose}
            hideHeader={true}
            fillHeight={true}
            testID="lazy-artifact-webview"
          />
        </View>

        {/* Draggable Vertical Rail Resizer (Wide Desktop) */}
        <If when={isWide() && railOpen()}>
          <View
            testID="lit-reader-rail-resize"
            {...pan.panHandlers}
            style={{
              width: 14,
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <View
              style={{
                width: 3,
                height: 44,
                borderRadius: 2,
                backgroundColor: palette().borderStrong,
              }}
            />
          </View>
        </If>

        {/* Right: 3-Tab Tools Rail (划词翻译 / 问蜻蜓 / 详情与大纲) */}
        <If when={railOpen()}>
          <View
            testID="lit-reader-tools-column"
            style={{
              width: isWide() ? railWidth() : undefined,
              flex: isWide() ? undefined : 1,
              minWidth: isWide() ? 300 : 0,
              minHeight: 0,
              borderRadius: RADIUS.panel,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surface,
              padding: 14,
              gap: 12,
            }}
          >
            <Segmented<ReaderRightTab>
              testID="lit-reader-right-tabs"
              label={lt("lit.readerTabTranslate")}
              size="sm"
              value={rightTab()}
              onChange={(tab) => rightTab.set(tab)}
              options={[
                { value: "translate", label: lt("lit.readerTabTranslate") },
                { value: "ask", label: lt("lit.readerTabAsk") },
                { value: "outline", label: lt("lit.readerTabOutline") },
              ]}
            />

            <Scroll style={{ flex: 1 }} contentStyle={{ gap: 12, paddingBottom: 12 }}>
              {/* TAB 1 · Selection Translation (Auto-translate + Model Picker + Glossary + Vault) */}
              <If when={rightTab() === "translate"}>
                <View testID="lit-translate-card" style={{ gap: 10 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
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

                    <Switch
                      testID="lit-translate-auto-switch"
                      checked={autoTranslate()}
                      onCheckedChange={(v) => autoTranslate.set(v)}
                      label={lt("lit.translateAutoLabel")}
                    />
                  </View>

                  {/* Built-in Translation Model Switcher */}
                  <If when={modelOptions().length > 0}>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                        {lt("lit.translateModelPicker")}
                      </Text>
                      <Select
                        testID="lit-translate-model-select"
                        label={lt("lit.translateModelPicker")}
                        size="sm"
                        triggerWidth={200}
                        value={selectedTranslationModel() || modelOptions()[0]?.value || null}
                        onChange={handleTranslationModelChange}
                        options={modelOptions()}
                      />
                    </View>
                  </If>
                  <If when={modelOptions().length === 0}>
                    <Text
                      testID="lit-translate-model-empty"
                      style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, lineHeight: 17 }}
                    >
                      {language() === "zh"
                        ? "暂无已启用模型，请在「扩展与设置 → 模型与提供商」中勾选至少一个模型。"
                        : "No enabled models. Enable at least one model in Settings → Models & Providers."}
                    </Text>
                  </If>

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
                    style={{ ...fieldStyle({ multiline: true }), minHeight: 72 }}
                  />

                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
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
                      size="sm"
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
                        padding: 12,
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: TYPOGRAPHY.fontSize.sm,
                          color: palette().ink,
                          lineHeight: 21,
                        }}
                      >
                        {translatedText() ?? ""}
                      </Text>

                      {/* Domain Glossary Terms */}
                      <If when={translatedTerms().length > 0}>
                        <View
                          testID="lit-translate-terms"
                          style={{
                            gap: 6,
                            paddingTop: 8,
                            borderTopWidth: 1,
                            borderTopColor: palette().border,
                          }}
                        >
                          <Text
                            style={{
                              fontSize: TYPOGRAPHY.fontSize.xs,
                              fontWeight: "600",
                              color: palette().inkSubtle,
                            }}
                          >
                            {lt("lit.translateTermsTitle")}
                          </Text>
                          <View style={{ gap: 4 }}>
                            <Each of={translatedTerms()} key={(t) => `${t.source}-${t.target}`}>
                              {(term) => (
                                <View
                                  style={{
                                    flexDirection: "row",
                                    flexWrap: "wrap",
                                    alignItems: "center",
                                    gap: 6,
                                  }}
                                >
                                  <Text style={{ fontSize: 12, fontWeight: "600", color: palette().ink }}>
                                    {term().source}
                                  </Text>
                                  <Text style={{ fontSize: 11, color: palette().inkSubtle }}>→</Text>
                                  <Text style={{ fontSize: 12, color: palette().info, fontWeight: "500" }}>
                                    {term().target}
                                  </Text>
                                  <If when={Boolean(term().note)}>
                                    <Text style={{ fontSize: 11, color: palette().inkMuted }}>
                                      {`(${term().note})`}
                                    </Text>
                                  </If>
                                </View>
                              )}
                            </Each>
                          </View>
                        </View>
                      </If>

                      {/* Compact Bottom Action Bar: Copy / Quote to Ask / Save to Vault */}
                      <View
                        style={{
                          flexDirection: "row",
                          flexWrap: "wrap",
                          alignItems: "center",
                          gap: 6,
                          paddingTop: 8,
                          borderTopWidth: 1,
                          borderTopColor: palette().border,
                        }}
                      >
                        <V2Button
                          variant="ghost"
                          size="xs"
                          testID="lit-translate-copy-btn"
                          onPress={() => {
                            void Clipboard.writeText(translatedText() ?? "").catch(() => {});
                            copyFeedback.set(lt("lit.translateCopied"));
                          }}
                        >
                          {lt("lit.translateCopy")}
                        </V2Button>
                        <V2Button
                          variant="ghost"
                          size="xs"
                          testID="lit-translate-quote-ask-btn"
                          onPress={() => rightTab.set("ask")}
                        >
                          {lt("lit.translateQuoteToAsk")}
                        </V2Button>
                        <V2Button
                          variant="secondary"
                          size="xs"
                          testID="lit-translate-save-vault-btn"
                          disabled={savingVault()}
                          onPress={() =>
                            handleSaveToVault({
                              title: props.paper.title,
                              page: currentPage(),
                              quote: selectionText().trim(),
                              translation: translatedText() ?? "",
                              ...(props.paper.category ? { tags: [props.paper.category] } : {}),
                            })
                          }
                        >
                          {savingVault() ? lt("lit.savingToVault") : lt("lit.saveToVault")}
                        </V2Button>
                      </View>

                      <If when={copyFeedback() !== null}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
                          {copyFeedback() ?? ""}
                        </Text>
                      </If>
                    </View>
                  </If>

                  <If when={vaultBanner() !== null}>
                    <InlineBanner
                      tone={vaultBanner()?.tone === "ok" ? "ok" : "warn"}
                      testID="lit-vault-saved-banner"
                      title={lt("lit.saveToVault")}
                    >
                      {vaultBanner()?.text ?? ""}
                    </InlineBanner>
                  </If>
                </View>
              </If>

              {/* TAB 2 · Ask Dragonfly (Scoped Q&A + Clickable p.N Citations + Save to Vault) */}
              <If when={rightTab() === "ask"}>
                <PaperAskCard
                  flat={true}
                  passage={selectionText()}
                  page={currentPage()}
                  client={props.client}
                  paper={props.paper}
                  history={props.qaHistory}
                  onAppendTurn={props.onAppendQaTurn}
                  onJumpToPage={(page) => props.onPage?.(page)}
                  onClearPassage={() => selectionText.set("")}
                  savingVault={savingVault()}
                  vaultBanner={vaultBanner()}
                  onSaveTurnToVault={(turn) => {
                    const cites = turn.citations.map((c) => c.label).filter(Boolean).join(", ");
                    const qaSummary = [
                      `**Q:** ${turn.question}`,
                      `**A:** ${turn.answer}`,
                      cites ? `**Citations:** ${cites}` : "",
                    ]
                      .filter(Boolean)
                      .join("\n\n");
                    handleSaveToVault({
                      title: props.paper.title,
                      page: currentPage(),
                      qaSummary,
                      ...(props.paper.category ? { tags: [props.paper.category] } : {}),
                    });
                  }}
                  testID="lit-ask-card"
                />
              </If>

              {/* TAB 3 · Info & PDF Outline */}
              <If when={rightTab() === "outline"}>
                <View testID="lit-reader-outline-tab" style={{ gap: 14 }}>
                  <View style={{ gap: 8 }}>
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: "600",
                        color: palette().ink,
                      }}
                    >
                      {lt("lit.readerOutlineTitle")}
                    </Text>

                    <If when={outlineLoading()}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                        {lt("lit.loading")}
                      </Text>
                    </If>

                    <If when={!outlineLoading() && outlineItems().length === 0}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                        {lt("lit.readerOutlineEmpty")}
                      </Text>
                    </If>

                    <If when={!outlineLoading() && outlineItems().length > 0}>
                      <View testID="lit-reader-outline" style={{ gap: 4 }}>
                        <Each of={outlineItems()} key={(item, i) => `${item.page}-${i}`}>
                          {(item, idx) => {
                            const active = () => item().page === currentPage();
                            return (
                              <Button
                                testID={`lit-outline-item-${idx()}`}
                                onPress={() => props.onPage?.(item().page)}
                                style={{
                                  flexDirection: "row",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: 8,
                                  paddingVertical: 6,
                                  paddingLeft: 10 + item().level * 14,
                                  paddingRight: 10,
                                  borderRadius: RADIUS.control,
                                  backgroundColor: active() ? palette().surfaceHover : "transparent",
                                }}
                              >
                                <Text
                                  style={{
                                    flex: 1,
                                    fontSize: TYPOGRAPHY.fontSize.xs,
                                    fontWeight: active() || item().level === 0 ? "600" : "400",
                                    color: active() ? palette().ink : palette().inkMuted,
                                    numberOfLines: 1,
                                    textOverflow: "ellipsis",
                                  }}
                                >
                                  {item().title}
                                </Text>
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontVariant: [...TYPOGRAPHY.tabularNums],
                                    color: active() ? palette().info : palette().inkSubtle,
                                  }}
                                >
                                  {`p.${item().page}`}
                                </Text>
                              </Button>
                            );
                          }}
                        </Each>
                      </View>
                    </If>
                  </View>

                  {/* Paper Metadata & BibTeX Copy */}
                  <View
                    style={{
                      gap: 8,
                      paddingTop: 12,
                      borderTopWidth: 1,
                      borderTopColor: palette().border,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: TYPOGRAPHY.fontSize.sm,
                        fontWeight: "600",
                        color: palette().ink,
                      }}
                    >
                      {lt("lit.readerMetaTitle")}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                      {props.paper.title}
                    </Text>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                      {props.paper.authors}
                    </Text>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      <If when={Boolean(props.paper.journal?.trim())}>
                        <MetaTag>{props.paper.journal}</MetaTag>
                      </If>
                      <If when={hasValidPaperYear(props.paper.year)}>
                        <MetaTag>{String(props.paper.year)}</MetaTag>
                      </If>
                      <If when={Boolean(props.paper.doi)}>
                        <MetaTag>{`DOI: ${props.paper.doi}`}</MetaTag>
                      </If>
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, paddingTop: 4 }}>
                      <V2Button
                        variant="secondary"
                        size="xs"
                        testID="lit-outline-copy-bibtex"
                        onPress={() => {
                          void Clipboard.writeText(formatBibTeX(props.paper)).catch(() => {});
                          copyFeedback.set(lt("lit.copiedBibtex"));
                        }}
                      >
                        {lt("lit.btnCopyBibtex")}
                      </V2Button>
                      <If when={Boolean(props.paper.doi)}>
                        <V2Button
                          variant="ghost"
                          size="xs"
                          testID="lit-outline-copy-doi"
                          onPress={() => {
                            void Clipboard.writeText(props.paper.doi).catch(() => {});
                            copyFeedback.set(lt("lit.copiedDoi"));
                          }}
                        >
                          {lt("lit.btnCopyDoi")}
                        </V2Button>
                      </If>
                    </View>
                    <If when={copyFeedback() !== null}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ok }}>
                        {copyFeedback() ?? ""}
                      </Text>
                    </If>
                  </View>
                </View>
              </If>
            </Scroll>
          </View>
        </If>
      </View>
    </View>
  );
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const cp = Number.parseInt(hex, 16);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const cp = Number.parseInt(dec, 10);
      return Number.isFinite(cp) && cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : "";
    });
}

function sanitizeHtmlTagAttributes(html: string): string {
  return html.replace(
    /<([a-zA-Z][a-zA-Z0-9:-]*)((?:[\s/][^>]*)?)>/g,
    (_full, tagName: string, rawAttrs: string) => {
      if (!rawAttrs) return `<${tagName}>`;
      const kept: string[] = [];
      const attrPattern =
        /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let match: RegExpExecArray | null;
      while ((match = attrPattern.exec(rawAttrs)) !== null) {
        const name = match[1]!;
        const lower = name.toLowerCase();
        // Strip all inline event handlers (onclick, onerror, onload, ...)
        if (lower.startsWith("on")) continue;
        const val = match[2] ?? match[3] ?? match[4];
        if (val !== undefined) {
          const decodedCompact = decodeBasicEntities(val).replace(/[\u0000-\u0020]+/g, "");
          if (
            lower === "href" ||
            lower === "src" ||
            lower === "xlink:href" ||
            lower === "action" ||
            lower === "formaction"
          ) {
            if (/^(?:javascript|vbscript):/i.test(decodedCompact)) continue;
            if (
              /^data:/i.test(decodedCompact) &&
              !/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(decodedCompact)
            ) {
              continue;
            }
          }
          if (lower === "style" && /javascript:|expression\s*\(|@import/i.test(decodedCompact)) {
            continue;
          }
          kept.push(`${name}="${val.replace(/"/g, "&quot;")}"`);
        } else {
          kept.push(name);
        }
      }
      return kept.length > 0 ? `<${tagName} ${kept.join(" ")}>` : `<${tagName}>`;
    },
  );
}

function sanitizeStitchedHead(headSource: string): string {
  const headMatch = /<head[^>]*>([\s\S]*?)<\/head>/i.exec(headSource);
  const rawHead = headMatch ? headMatch[1]! : headSource;
  const withoutScripts = rawHead.replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, "");
  const safeMetas = (withoutScripts.match(/<meta\b[^>]*>/gi) ?? []).filter(
    (tag) => !/\bhttp-equiv\s*=/i.test(tag) && !/\bon[a-z]+\s*=/i.test(tag),
  );
  const safeStyles = (withoutScripts.match(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi) ?? []).map(
    (block) => {
      const m = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/i.exec(block);
      return m ? `<style>${m[1]!}</style>` : "";
    },
  );
  const joined = [...safeMetas, ...safeStyles].filter(Boolean).join("\n");
  return joined || `<meta charset="utf-8">`;
}

function sanitizeStitchedPageBody(html: string): string {
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const base = bodyMatch ? bodyMatch[1]! : html;
  const stripped = base
    .replace(/<!doctype[^>]*>/gi, "")
    .replace(/<script\b[^>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, "")
    .replace(/<style\b[^>]*>[\s\S]*?(?:<\/style\s*>|$)/gi, "")
    .replace(
      /<(iframe|object|applet|form|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,
      "",
    )
    .replace(/<\/?(?:iframe|object|embed|applet|base|link|meta|form|noscript)\b[^>]*\/?>/gi, "")
    .replace(/<\/?(?:html|head|body|section)\b[^>]*>/gi, "")
    .trim();
  return sanitizeHtmlTagAttributes(stripped);
}

/**
 * Stitches multiple single-page PDF HTML documents (supporting both real-host headless HTML
 * and mock `<head>`/`<body>` HTML) into a single continuous-scroll document with per-page
 * relative positioning, strict script/event-handler sanitization, and a unified text-layer
 * align + selection handler.
 */
export function stitchContinuousPdfHtml(pages: readonly string[], headSource: string): string {
  const extractedHead = sanitizeStitchedHead(headSource);

  const sections = pages
    .map((html, idx) => {
      if (!html) return "";
      const inner = sanitizeStitchedPageBody(html);
      if (!inner) return "";
      return `<section id="page-${idx + 1}" data-page="${idx + 1}">${inner}</section>`;
    })
    .filter(Boolean)
    .join("\n");

  const sectionStyle = `<style>section[data-page]{position:relative;margin-bottom:12px;}</style>`;
  const script = `<script>function align(){document.querySelectorAll("section[data-page]").forEach(function(sec){var w=sec.clientWidth,s=Array.from(sec.querySelectorAll("span[data-width]")),k=s.map(function(e){return w*Number(e.dataset.width)/e.offsetWidth});s.forEach(function(e,i){if(Number.isFinite(k[i])&&k[i]>0)e.style.transform="scaleX("+k[i]+")"})})}window.onresize=align;align();document.onmouseup=function(){var t=String(getSelection()).trim();if(t&&window.nsh&&window.nsh.postMessage)window.nsh.postMessage(t.slice(0,4000))};</script>`;
  return `<!doctype html><html><head>${extractedHead}${sectionStyle}</head><body>${sections}${script}</body></html>`;
}
