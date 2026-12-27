import { Text, View } from "nsh";
import type { DroneClient, SubagentHandoffSnapshot } from "../../client";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { language } from "../../i18n";
import { motionTransition } from "../../motion";
import { PressableRow, UiIcon } from "../../primitives";
import { CONTROL_HEIGHT, focusRingStyle, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { MemoryAutoCapturePill, type PillUndoOutcome } from "./MemoryAutoCapturePill";
import { SessionTasks } from "./SessionTasks";

export interface TurnProposalsProps {
  readonly client: DroneClient;
  readonly session: string;
  readonly cwd?: string;
  readonly running?: boolean;
  readonly activeBots?: readonly SubagentHandoffSnapshot[];
  readonly onOpenSubagent?: (handoff: SubagentHandoffSnapshot) => void;
  readonly memoryActivities?: readonly MemoryActivityEntry[];
  readonly knowledgeActivities?: readonly KnowledgeActivityEvent[];
  readonly pendingK3Count?: number;
  readonly onToggleMemoryLock?: (id: string, locked: boolean) => Promise<boolean> | void;
  readonly onUndoMemoryActivity?: (activityId: string, undoGroupId?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly onOpenKnowledgeNote?: (relPath: string) => void;
  readonly onUndoKnowledgeActivity?: (proposalId: string, afterHash?: string) => Promise<PillUndoOutcome> | PillUndoOutcome;
  readonly onReviewK3Changes?: () => void;
  readonly fadeOutMs?: number;
}

/**
 * Bottom-of-stream session strip:
 * 1. Active subagents & compute jobs (`SessionTasks`).
 * 2. 28px `MemoryAutoCapturePill` for L1/L2 auto-captured memories & K1/K2 notes.
 * 3. Single compact jump bar for pending K3 knowledge rewrites (zero inline card pile).
 */
export function TurnProposals(props: TurnProposalsProps) {
  const zh = () => language() === "zh";
  const k3Count = () => Math.max(0, props.pendingK3Count ?? 0);

  return (
    <View style={{ gap: SPACE.xs }}>
      <SessionTasks
        session={props.session}
        client={props.client}
        projectDir={props.cwd}
        activeBots={props.activeBots}
        onOpenSubagent={props.onOpenSubagent}
      />

      <MemoryAutoCapturePill
        activities={props.memoryActivities}
        knowledgeActivities={props.knowledgeActivities}
        onToggleLock={props.onToggleMemoryLock}
        onUndoMemory={props.onUndoMemoryActivity}
        onOpenKnowledgeNote={props.onOpenKnowledgeNote}
        onUndoKnowledge={props.onUndoKnowledgeActivity}
        fadeOutMs={props.fadeOutMs}
      />

      <If when={k3Count() > 0}>
        <PressableRow
          testID="turn-k3-review-jump-bar"
          accessibilityLabel={zh() ? `前往知识库审阅 ${k3Count()} 处正文改写` : `Review ${k3Count()} pending knowledge rewrites`}
          onPress={() => props.onReviewK3Changes?.()}
          focusVisibleStyle={focusRingStyle({ offset: 1 })}
          style={{
            minHeight: CONTROL_HEIGHT.xs,
            paddingHorizontal: SPACE.mdOptical,
            paddingVertical: SPACE.xs,
            borderRadius: RADIUS.pill,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().warnSurface,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: SPACE.sm,
            ...motionTransition("colors", "micro"),
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.smOptical, flex: 1, minWidth: 0 }}>
            <UiIcon name="file-text" size={12} color={palette().warn} />
            <Text
              style={{
                flex: 1,
                fontSize: TYPOGRAPHY.fontSize.xs,
                color: palette().ink,
                fontVariant: [...TYPOGRAPHY.tabularNums],
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {zh()
                ? `知识库有 ${k3Count()} 处正文改写待审`
                : `${k3Count()} knowledge note rewrite(s) pending review`}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().warn }}>
              {zh() ? "前往知识库审阅 Diff" : "Review Diff"}
            </Text>
            <UiIcon name="chevron-right" size={12} color={palette().warn} />
          </View>
        </PressableRow>
      </If>
    </View>
  );
}
