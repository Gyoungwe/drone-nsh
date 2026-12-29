import { effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient, LiteratureRecord } from "../../client";
import { language } from "../../i18n";
import { InlineCount, MetaTag, V2Button } from "../../primitives";
import { fieldStyle, inputFocusStyle } from "../../primitives/fields";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { openLocalAttachment } from "../conversation/files";
import { MobileLiteratureCard, verificationColor, verificationLabel } from "./MobileLiteratureCard";

export interface MobileLiteratureViewProps {
  readonly client: DroneClient;
  readonly testID?: string;
}

/**
 * Minimalist literature card list and single-page mobile reading card for 393×852.
 * Strips away desktop multi-column tables; focuses on title, year/journal,
 * verification status dot, bilingual abstract, quick "问蜻蜓" Q&A, and open source.
 */
export function MobileLiteratureView(props: MobileLiteratureViewProps) {
  const isZh = () => language() === "zh";
  const records = signal<LiteratureRecord[]>([]);
  const loading = signal(false);
  const query = signal("");
  const visibleLimit = signal(80);
  const selectedPaper = signal<LiteratureRecord | null>(null);
  const question = signal("");
  const asking = signal(false);
  const answerText = signal<string | null>(null);
  const sourceNotice = signal<string | null>(null);

  effect(() => {
    const client = props.client;
    let cancelled = false;
    loading.set(true);
    void client.literature.list().then(
      (list) => {
        if (cancelled) return;
        records.set(list);
        loading.set(false);
      },
      () => {
        if (!cancelled) loading.set(false);
      },
    );
    return () => {
      cancelled = true;
    };
  });

  const filtered = () => {
    const q = query().trim().toLowerCase();
    if (!q) return records();
    return records().filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.journal.toLowerCase().includes(q) ||
        String(r.year).includes(q),
    );
  };

  const openPaper = (paper: LiteratureRecord) => {
    selectedPaper.set(paper);
    question.set("");
    answerText.set(null);
    sourceNotice.set(null);
  };

  const handleAsk = async () => {
    const paper = selectedPaper();
    const q = question().trim();
    if (!paper || !q || asking()) return;
    asking.set(true);
    try {
      const res = await props.client.literature.askAboutPaper(paper.id, q);
      answerText.set(res.answer);
    } catch {
      answerText.set(isZh() ? "问答请求失败，请稍后重试。" : "Failed to ask about this paper.");
    } finally {
      asking.set(false);
    }
  };

  const handleOpenSource = async () => {
    const paper = selectedPaper();
    if (!paper) return;
    sourceNotice.set(null);
    try {
      const url = await props.client.literature.previewUrl(paper.id);
      if (paper.previewPath && !paper.previewPath.startsWith("http")) {
        openLocalAttachment(paper.previewPath);
      }
      sourceNotice.set(
        isZh()
          ? `已定位原文：${url || paper.previewPath || paper.doi}`
          : `Source ready: ${url || paper.previewPath || paper.doi}`,
      );
    } catch {
      sourceNotice.set(isZh() ? "暂无法打开原文链接" : "Unable to open source file");
    }
  };

  return (
    <View
      testID={props.testID ?? "mobile-view-literature"}
      style={{ flex: 1, minHeight: 0, backgroundColor: palette().canvas }}
    >
      {/* Mobile Reading Card */}
      <If when={selectedPaper() !== null}>
        <View testID="mobile-lit-reader" style={{ flex: 1, minHeight: 0 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 10,
              minHeight: 48,
              backgroundColor: palette().surface,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              gap: 8,
            }}
          >
            <V2Button
              testID="mobile-lit-reader-back"
              variant="ghost"
              size="sm" touchSlop
              onPress={() => selectedPaper.set(null)}
            >
              {isZh() ? "← 文献" : "← Papers"}
            </V2Button>
            <V2Button
              testID="mobile-lit-open-source"
              variant="secondary"
              size="sm" touchSlop
              onPress={() => void handleOpenSource()}
            >
              {isZh() ? "打开原文" : "Open Source"}
            </V2Button>
          </View>

          <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: SPACE.lg, gap: SPACE.lg }}>
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}>
                <View
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: RADIUS.pill,
                    backgroundColor: verificationColor(selectedPaper()!.verification),
                    flexShrink: 0,
                  }}
                />
                <MetaTag>{verificationLabel(selectedPaper()!.verification, isZh())}</MetaTag>
                <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums], numberOfLines: 1, textOverflow: "ellipsis" }}>
                  {[selectedPaper()!.year, selectedPaper()!.journal?.trim()].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "700", color: palette().ink, lineHeight: 24 }}>
                {selectedPaper()!.title.trim() || (isZh() ? "未命名文献" : "Untitled Paper")}
              </Text>
              <If when={Boolean(selectedPaper()!.authors?.trim())}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                  {selectedPaper()!.authors}
                </Text>
              </If>
            </View>

            <If when={sourceNotice() !== null}>
              <View
                testID="mobile-lit-source-notice"
                style={{
                  padding: 10,
                  borderRadius: RADIUS.control,
                  backgroundColor: palette().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: palette().border,
                }}
              >
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                  {sourceNotice()}
                </Text>
              </View>
            </If>

            {/* Bilingual Abstract */}
            <View
              style={{
                backgroundColor: palette().surface,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                padding: SPACE.lg,
                gap: SPACE.mdOptical,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
                {isZh() ? "中文摘要" : "Chinese Abstract"}
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 21, color: palette().ink }}>
                {selectedPaper()!.abstractZh || (isZh() ? "暂无中文摘要" : "No Chinese abstract")}
              </Text>
              <View style={{ height: 1, backgroundColor: palette().border }} />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().inkMuted }}>
                Abstract
              </Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 21, color: palette().inkMuted }}>
                {selectedPaper()!.abstractEn || "No English abstract"}
              </Text>
            </View>

            {/* Quick Literature Assistant Single-Page Q&A */}
            <View
              testID="mobile-lit-ask-box"
              style={{
                backgroundColor: palette().surface,
                borderRadius: RADIUS.panel,
                borderWidth: 1,
                borderColor: palette().border,
                padding: SPACE.lg,
                gap: SPACE.mdOptical,
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "文献助手 · 快捷问答" : "Literature Assistant"}
              </Text>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Input focusVisibleStyle={inputFocusStyle()}
                    testID="mobile-lit-ask-input"
                    value={question()}
                    returnKeyType="send"
                    onChange={(e) => question.set(e.value)}
                    onSubmit={() => void handleAsk()}
                    placeholder={isZh() ? "问问这篇论文的核心方法或结论…" : "Ask about methods or findings…"}
                    style={fieldStyle({ density: "compact" })}
                  />
                </View>
                <View style={{ minWidth: 62, flexShrink: 0 }}>
                  <V2Button
                    testID="mobile-lit-ask-btn"
                    variant="primary"
                    size="sm" touchSlop
                    disabled={asking() || !question().trim()}
                    onPress={() => void handleAsk()}
                  >
                    {asking() ? "…" : isZh() ? "提问" : "Ask"}
                  </V2Button>
                </View>
              </View>
              <If when={answerText() !== null}>
                <View
                  testID="mobile-lit-ask-answer"
                  style={{
                    backgroundColor: palette().surfaceSubtle,
                    borderRadius: RADIUS.control,
                    padding: 10,
                  }}
                >
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, lineHeight: 20, color: palette().ink }}>
                    {answerText()}
                  </Text>
                </View>
              </If>
            </View>
          </Scroll>
        </View>
      </If>

      {/* Minimalist Literature Card List */}
      <If when={selectedPaper() === null}>
        <View style={{ flex: 1, minHeight: 0 }}>
          <View
            style={{
              backgroundColor: palette().surface,
              borderBottomWidth: 1,
              borderBottomColor: palette().border,
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.mdOptical,
              gap: SPACE.sm,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.lg, fontWeight: "600", color: palette().ink }}>
                {isZh() ? "文献库" : "Literature"}
              </Text>
              <InlineCount count={records().length} />
            </View>
            <Input focusVisibleStyle={inputFocusStyle()}
              testID="mobile-lit-search"
              value={query()}
              returnKeyType="search"
              onChange={(e) => { query.set(e.value); visibleLimit.set(80); }}
              placeholder={isZh() ? "搜索标题、期刊或年份…" : "Search papers…"}
              style={fieldStyle({ density: "compact" })}
            />
          </View>

          <Scroll style={{ flex: 1, minHeight: 0 }} contentStyle={{ padding: SPACE.lg, gap: SPACE.mdOptical }}>
            <If when={loading()}>
              <View style={{ paddingVertical: 24, alignItems: "center" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                  {isZh() ? "正在加载文献…" : "Loading literature…"}
                </Text>
              </View>
            </If>

            <If when={!loading() && filtered().length === 0}>
              <View style={{ paddingVertical: 32, alignItems: "center" }}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, color: palette().inkSubtle }}>
                  {isZh() ? "暂无匹配文献" : "No matching papers"}
                </Text>
              </View>
            </If>

            <Each of={filtered().slice(0, visibleLimit())} key={(r) => r.id}>
              {(r) => (
                <MobileLiteratureCard record={r()} zh={isZh()} onPress={() => openPaper(r())} />
              )}
            </Each>
            <If when={filtered().length > visibleLimit()}>
              <V2Button
                testID="mobile-lit-load-more"
                variant="secondary"
                size="touch"
                onPress={() => visibleLimit.update((n) => n + 100)}
              >
                {isZh()
                  ? `显示更多文献（剩余 ${(filtered().length - visibleLimit()).toLocaleString("en-US")} 篇）`
                  : `Show more (${(filtered().length - visibleLimit()).toLocaleString("en-US")} remaining)`}
              </V2Button>
            </If>
          </Scroll>
        </View>
      </If>
    </View>
  );
}
