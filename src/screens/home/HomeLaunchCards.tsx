import { Text, View } from "nsh";
import type { LiteratureRecord, SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { formatBadgeCount, PressableRow } from "../../primitives";
import { sessionTitle } from "../conversation/layout";

export interface HomeLaunchCardsProps {
  readonly recentSessions?: readonly SessionSummary[];
  readonly pendingProposalsCount?: number;
  readonly recentPaper?: LiteratureRecord | null;
  readonly paperCount?: number;
  readonly onOpenSession?: (sessionId: string) => void;
  readonly onOpenKnowledge?: () => void;
  readonly onOpenLiterature?: () => void;
  readonly compact?: boolean;
  readonly stageWidth?: number;
}

/**
 * 3 restrained academic serif-title launch cards seated below the centered Home composer:
 * 1) Continue Research (latest active session + running dot)
 * 2) Knowledge & Playbooks (pending proposals soft count + quick entry)
 * 3) Literature Shelf (recent paper title + count + quick entry)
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
    borderWidth: 0,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    gap: SPACE.smOptical,
    alignItems: "flex-start" as const,
  });

  return (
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
        disabled={!latestSession() || !props.onOpenSession}
        onPress={() => {
          const s = latestSession();
          if (s) props.onOpenSession?.(s.id);
        }}
        style={cardBaseStyle()}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 6 }}>
          <Text
            style={{
              fontFamily: "Georgia",
              fontSize: TYPOGRAPHY.fontSize.md,
              fontWeight: "600",
              color: palette().ink,
            }}
          >
            {isZh() ? "继续研究" : "Continue Research"}
          </Text>
          <If when={Boolean(latestSession())}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <View
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: RADIUS.pill,
                  backgroundColor: latestSession()?.running ? palette().ok : palette().idle,
                }}
              />
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {latestSession()?.running
                  ? (isZh() ? "运行中" : "Running")
                  : (isZh() ? "最近活跃" : "Recent")}
              </Text>
            </View>
          </If>
        </View>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {latestSession()
            ? sessionTitle(latestSession()!.title)
            : (isZh() ? "在上方输入科研问题，立即开启首条研究对话" : "Enter a research question above to begin")}
        </Text>
      </PressableRow>

      {/* Card 2: Knowledge & Playbooks */}
      <PressableRow
        testID="home-card-knowledge"
        radius={RADIUS.panel}
        disabled={!props.onOpenKnowledge}
        onPress={() => props.onOpenKnowledge?.()}
        style={cardBaseStyle()}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 6 }}>
          <Text
            style={{
              fontFamily: "Georgia",
              fontSize: TYPOGRAPHY.fontSize.md,
              fontWeight: "600",
              color: palette().ink,
            }}
          >
            {isZh() ? "知识库与手册" : "Knowledge & Playbooks"}
          </Text>
          <If when={pendingCount() > 0}>
            <View
              testID="home-knowledge-pending-badge"
              style={{
                paddingHorizontal: SPACE.smOptical,
                paddingVertical: SPACE.xxs,
                borderRadius: RADIUS.pill,

              }}
            >
              <Text
                style={{
                  fontSize: TYPOGRAPHY.fontSize.xs,
                  fontWeight: "600",
                  color: palette().accent,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {isZh() ? `${pendingCount()} 待审` : `${pendingCount()} pending`}
              </Text>
            </View>
          </If>
        </View>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {pendingCount() > 0
            ? (isZh()
              ? `有 ${pendingCount()} 条知识与记忆沉淀提案等待确认`
              : `${pendingCount()} knowledge & memory proposals ready to review`)
            : (isZh()
              ? "浏览研究笔记、实验方案与共享记忆手册"
              : "Browse research notes, protocols, and shared memory")}
        </Text>
      </PressableRow>

      {/* Card 3: Literature Shelf */}
      <PressableRow
        testID="home-card-literature"
        radius={RADIUS.panel}
        disabled={!props.onOpenLiterature}
        onPress={() => props.onOpenLiterature?.()}
        style={cardBaseStyle()}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 6 }}>
          <Text
            style={{
              fontFamily: "Georgia",
              fontSize: TYPOGRAPHY.fontSize.md,
              fontWeight: "600",
              color: palette().ink,
            }}
          >
            {isZh() ? "文献书架" : "Literature Shelf"}
          </Text>
          <If when={(props.paperCount ?? 0) > 0}>
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().inkSubtle,
                fontVariant: [...TYPOGRAPHY.tabularNums],
              }}
            >
              {isZh() ? `${formatBadgeCount(props.paperCount ?? 0).full} 篇` : `${formatBadgeCount(props.paperCount ?? 0).full} papers`}
            </Text>
          </If>
        </View>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {props.recentPaper
            ? `${props.recentPaper.title}${props.recentPaper.year ? ` (${props.recentPaper.year})` : ""}`
            : (isZh()
              ? "打开文献书架，检索论文与双语 PDF 批注"
              : "Open literature shelf to read and annotate PDFs")}
        </Text>
      </PressableRow>
    </View>
  );
}
