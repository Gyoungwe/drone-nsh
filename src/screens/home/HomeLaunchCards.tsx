import { Text, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { HomeShortcutCard, LiteratureRecord, SessionSummary } from "../../client";
import { language } from "../../i18n";
import { formatBadgeCount, MetaTag, PressableRow, UiIcon } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { sessionTitle } from "../conversation/layout";
import { HomeCustomShortcutGrid } from "./HomeCustomShortcutGrid";

export { HomeCustomShortcutGrid };

export interface HomeLaunchCardsProps {
  readonly recentSessions?: readonly SessionSummary[];
  readonly pendingProposalsCount?: number;
  readonly recentPaper?: LiteratureRecord | null;
  readonly paperCount?: number;
  readonly onOpenSession?: (sessionId: string) => void;
  readonly onOpenKnowledge?: () => void;
  readonly onOpenLiterature?: () => void;
  readonly customCards?: readonly HomeShortcutCard[];
  readonly safeMode?: boolean;
  readonly onTriggerCustomCard?: (card: HomeShortcutCard) => void;
  readonly compact?: boolean;
  readonly stageWidth?: number;
}

/**
 * 3 restrained academic serif-title launch cards seated below the centered Home composer
 * in a uniform 3-band layout (micro category + quiet RADIUS.tag badge, editorial title +
 * 2-line description, 1px hairline footer with tabular metadata + action):
 * 1) Continue Research (latest active session + status tag)
 * 2) Knowledge & Playbooks (pending proposals MetaTag + quick entry)
 * 3) Literature Shelf (recent paper title + tabular count + quick entry)
 */
export function HomeLaunchCards(props: HomeLaunchCardsProps) {
  const isZh = () => language() === "zh";
  const latestSession = () =>
    (props.recentSessions ?? []).find((s) => !s.archived) ?? null;
  const pendingCount = () => props.pendingProposalsCount ?? 0;

  const isStacked = () => Boolean(props.compact) || (props.stageWidth !== undefined && props.stageWidth < 620);

  const cardBaseStyle = () => ({
    backgroundColor: palette().paperTint,
    ...(isStacked() ? { width: "100%" as const, minWidth: 0 } : { flex: 1, minWidth: 196 }),
    borderRadius: RADIUS.panel,
    borderWidth: 1,
    borderColor: palette().border,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    gap: SPACE.mdOptical,
    alignItems: "flex-start" as const,
    justifyContent: "space-between" as const,
  });

  const topBandStyle = () => ({
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    width: "100%" as const,
    gap: SPACE.sm,
  });

  const categoryLabelStyle = () => ({
    fontSize: TYPOGRAPHY.fontSize.dense,
    fontWeight: "500" as const,
    color: palette().inkSubtle,
  });

  const bodyBandStyle = () => ({
    flex: 1,
    width: "100%" as const,
    gap: SPACE.xs,
  });

  const titleStyle = () => ({
    fontFamily: "Georgia",
    fontSize: TYPOGRAPHY.fontSize.md,
    fontWeight: "600" as const,
    color: palette().ink,
  });

  const descStyle = () => ({
    fontSize: TYPOGRAPHY.fontSize.xs,
    lineHeight: 18,
    color: palette().inkMuted,
    numberOfLines: 2,
    textOverflow: "ellipsis" as const,
  });

  const footerBandStyle = () => ({
    flexDirection: "row" as const,
    alignItems: "center" as const,
    justifyContent: "space-between" as const,
    width: "100%" as const,
    gap: SPACE.sm,
    paddingTop: SPACE.sm,
    borderTopWidth: 1,
    borderTopColor: palette().border,
  });

  const footerMetaStyle = () => ({
    fontSize: TYPOGRAPHY.fontSize.dense,
    color: palette().inkSubtle,
    fontVariant: [...TYPOGRAPHY.tabularNums],
  });

  const sessionEnabled = () => Boolean(latestSession() && props.onOpenSession);
  const effectiveCustomCards = () => props.customCards ?? uiOverridesStore.effective().homeCards;
  const effectiveSafeMode = () => props.safeMode ?? uiOverridesStore.safeMode();

  return (
    <View style={{ width: "100%", maxWidth: 720, gap: SPACE.md }}>
    <View
      testID="home-launch-cards"
      style={{
        width: "100%",
        maxWidth: 720,
        flexDirection: isStacked() ? "column" : "row",
        gap: SPACE.mdOptical,
        alignItems: "stretch",
      }}
    >
      {/* Card 1: Continue Research */}
      <PressableRow
        testID={latestSession() ? `home-resume-${latestSession()!.id}` : "home-card-continue"}
        radius={RADIUS.panel}
        disabled={!sessionEnabled()}
        onPress={() => {
          const s = latestSession();
          if (s) props.onOpenSession?.(s.id);
        }}
        style={cardBaseStyle()}
      >
        <View style={topBandStyle()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="message-square" size={12} color={palette().inkSubtle} strokeWidth={1.7} />
            <Text style={categoryLabelStyle()}>
              {isZh() ? "研究会话" : "Session"}
            </Text>
          </View>
          <If when={Boolean(latestSession())}>
            <MetaTag framed={true} tone={latestSession()?.running ? "accent" : "default"}>
              {latestSession()?.running
                ? (isZh() ? "运行中" : "Running")
                : (isZh() ? "最近活跃" : "Recent")}
            </MetaTag>
          </If>
        </View>

        <View style={bodyBandStyle()}>
          <Text style={titleStyle()}>
            {isZh() ? "继续研究" : "Continue Research"}
          </Text>
          <Text style={descStyle()}>
            {latestSession()
              ? sessionTitle(latestSession()!.title)
              : (isZh() ? "在上方输入科研问题，立即开启首条研究对话" : "Enter a research question above to begin")}
          </Text>
        </View>

        <View style={footerBandStyle()}>
          <Text style={footerMetaStyle()}>
            {latestSession()
              ? (isZh()
                ? `${formatBadgeCount(latestSession()!.messageCount).full} 条消息`
                : `${formatBadgeCount(latestSession()!.messageCount).full} msgs`)
              : (isZh() ? "暂无活跃会话" : "No active session")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: "500",
                color: sessionEnabled() ? palette().primary : palette().inkSubtle,
              }}
            >
              {latestSession() ? (isZh() ? "继续" : "Resume") : (isZh() ? "上方发起" : "Start above")}
            </Text>
            <If when={sessionEnabled()}>
              <UiIcon name="chevron-right" size={12} color={palette().primary} strokeWidth={1.8} />
            </If>
          </View>
        </View>
      </PressableRow>

      {/* Card 2: Knowledge & Playbooks */}
      <PressableRow
        testID="home-card-knowledge"
        radius={RADIUS.panel}
        disabled={!props.onOpenKnowledge}
        onPress={() => props.onOpenKnowledge?.()}
        style={cardBaseStyle()}
      >
        <View style={topBandStyle()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="book-open" size={12} color={palette().inkSubtle} strokeWidth={1.7} />
            <Text style={categoryLabelStyle()}>
              {isZh() ? "知识沉淀" : "Knowledge"}
            </Text>
          </View>
          <If when={pendingCount() > 0}>
            <MetaTag testID="home-knowledge-pending-badge" tone="warn">
              {isZh() ? `${pendingCount()} 待审` : `${pendingCount()} pending`}
            </MetaTag>
          </If>
        </View>

        <View style={bodyBandStyle()}>
          <Text style={titleStyle()}>
            {isZh() ? "知识库与手册" : "Knowledge & Playbooks"}
          </Text>
          <Text style={descStyle()}>
            {pendingCount() > 0
              ? (isZh()
                ? `有 ${pendingCount()} 篇知识库正文改写待审阅`
                : `${pendingCount()} knowledge base rewrites awaiting review`)
              : (isZh()
                ? "浏览研究笔记、实验方案与共享记忆手册"
                : "Browse research notes, protocols, and shared memory")}
          </Text>
        </View>

        <View style={footerBandStyle()}>
          <Text style={footerMetaStyle()}>
            {isZh() ? "笔记 · 手册" : "Notes · Playbooks"}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: "500",
                color: props.onOpenKnowledge ? palette().primary : palette().inkSubtle,
              }}
            >
              {isZh() ? "打开" : "Open"}
            </Text>
            <If when={Boolean(props.onOpenKnowledge)}>
              <UiIcon name="chevron-right" size={12} color={palette().primary} strokeWidth={1.8} />
            </If>
          </View>
        </View>
      </PressableRow>

      {/* Card 3: Literature Shelf */}
      <PressableRow
        testID="home-card-literature"
        radius={RADIUS.panel}
        disabled={!props.onOpenLiterature}
        onPress={() => props.onOpenLiterature?.()}
        style={cardBaseStyle()}
      >
        <View style={topBandStyle()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
            <UiIcon name="bookmark" size={12} color={palette().inkSubtle} strokeWidth={1.7} />
            <Text style={categoryLabelStyle()}>
              {isZh() ? "文献资料" : "Literature"}
            </Text>
          </View>
          <If when={Boolean(props.recentPaper?.year)}>
            <MetaTag framed={true}>
              {String(props.recentPaper!.year)}
            </MetaTag>
          </If>
        </View>

        <View style={bodyBandStyle()}>
          <Text style={titleStyle()}>
            {isZh() ? "文献书架" : "Literature Shelf"}
          </Text>
          <Text style={descStyle()}>
            {props.recentPaper
              ? props.recentPaper.title
              : (isZh()
                ? "打开文献书架，检索论文与双语 PDF 批注"
                : "Open literature shelf to read and annotate PDFs")}
          </Text>
        </View>

        <View style={footerBandStyle()}>
          <Text style={footerMetaStyle()}>
            {(props.paperCount ?? 0) > 0
              ? (isZh()
                ? `${formatBadgeCount(props.paperCount ?? 0).full} 篇`
                : `${formatBadgeCount(props.paperCount ?? 0).full} papers`)
              : (isZh() ? "尚未收录文献" : "Shelf empty")}
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xxs }}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.dense,
                fontWeight: "500",
                color: props.onOpenLiterature ? palette().primary : palette().inkSubtle,
              }}
            >
              {isZh() ? "浏览" : "Browse"}
            </Text>
            <If when={Boolean(props.onOpenLiterature)}>
              <UiIcon name="chevron-right" size={12} color={palette().primary} strokeWidth={1.8} />
            </If>
          </View>
        </View>
      </PressableRow>
    </View>
      <HomeCustomShortcutGrid
        cards={effectiveCustomCards()}
        safeMode={effectiveSafeMode()}
        stacked={isStacked()}
        onTriggerCard={props.onTriggerCustomCard}
      />
    </View>
  );
}
