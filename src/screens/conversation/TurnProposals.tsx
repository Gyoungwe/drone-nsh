import { View } from "nsh";
import type { DroneClient, SubagentHandoffSnapshot } from "../../client";
import type { KnowledgeActivityEvent, MemoryActivityEntry } from "../../client/memory-lifecycle-client";
import { SPACE } from "../../theme";
import { MemoryAutoCapturePill, type PillUndoOutcome } from "./MemoryAutoCapturePill";
import { SessionTasks } from "./SessionTasks";

export interface TurnProposalsProps {
  readonly active?: boolean;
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
 * 2. Strict single-line (28px) `MemoryAutoCapturePill` combining L1/L2 memories, K1/K2 notes, and K3 review badge.
 */
export function TurnProposals(props: TurnProposalsProps) {
  return (
    <View style={{ gap: SPACE.xs }}>
      <SessionTasks
        active={props.active}
        session={props.session}
        client={props.client}
        projectDir={props.cwd}
        activeBots={props.activeBots}
        onOpenSubagent={props.onOpenSubagent}
      />

      <MemoryAutoCapturePill
        activities={props.memoryActivities}
        knowledgeActivities={props.knowledgeActivities}
        pendingK3Count={props.pendingK3Count}
        onToggleLock={props.onToggleMemoryLock}
        onUndoMemory={props.onUndoMemoryActivity}
        onOpenKnowledgeNote={props.onOpenKnowledgeNote}
        onUndoKnowledge={props.onUndoKnowledgeActivity}
        onReviewK3Changes={props.onReviewK3Changes}
        fadeOutMs={props.fadeOutMs}
      />
    </View>
  );
}
