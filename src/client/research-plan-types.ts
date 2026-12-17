export type ResearchTicketKind = "task" | "blind_review" | "question" | "param_card" | "blocker";

export type ResearchTicketStatus =
  | "pending"
  | "ready"
  | "claimed"
  | "running"
  | "parked"
  | "done"
  | "blocked"
  | "invalidated"
  | "failed";

export type ResearchBlindVisibility = "isolated" | "revealed";

export type ResearchPlanStatus = "active" | "completed" | "blocked" | "failed";

export type ResearchPlanStorageBackend = "sqlite" | "jsonl";

export type ResearchParamValue = number | boolean | string | readonly string[];

export interface ResearchArtifactDigestView {
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes?: number;
  readonly label?: string;
}

export interface ResearchParamExcerptPointer {
  readonly path: string;
  readonly lineStart: number;
  readonly lineEnd: number;
  readonly note?: string;
  readonly page?: number;
  readonly sourceSha256?: string;
}

export interface ResearchParamConventionDiff {
  readonly key: string;
  readonly paperValue: string;
  readonly localValue: string;
  readonly rationale: string;
}

export interface ResearchFrozenPlanRef {
  readonly planId: string;
  readonly planPath: string;
  readonly planSha256: string;
}

export interface ResearchParamCardView {
  readonly cardId: string;
  readonly studyId: string;
  readonly parameters: Readonly<Record<string, ResearchParamValue>>;
  readonly excerptPointers: readonly ResearchParamExcerptPointer[];
  readonly conventionDiffs?: readonly ResearchParamConventionDiff[];
  readonly frozenPlanRef?: ResearchFrozenPlanRef;
  readonly domain?: string;
}

export interface ResearchTicketSnapshot {
  readonly id: string;
  readonly title: string;
  readonly kind: ResearchTicketKind;
  readonly status: ResearchTicketStatus;
  readonly assigneeBotId?: string;
  readonly childSessionId?: string;
  readonly deps: readonly string[];
  readonly artifactDigests: readonly ResearchArtifactDigestView[];
  readonly reworkRound: number;
  readonly maxReworkRounds: number;
  readonly blindVisibility: ResearchBlindVisibility;
  readonly tainted: boolean;
  readonly taintSources: readonly string[];
  readonly operationId?: string;
  readonly retryReason?: string;
  readonly blockerReason?: string;
  readonly pendingParamCard?: ResearchParamCardView;
  readonly frozenPlanRef?: ResearchFrozenPlanRef;
  readonly updatedAt: string;
  readonly summary?: string;
  readonly invalidatedBy?: string;
  readonly createdAt?: string;
}

export type ResearchSwarmMemberStatus =
  | "working"
  | "waiting"
  | "idle"
  | "done"
  | "failed"
  | "stopped";

export interface ResearchSwarmMemberCapabilities {
  readonly exec: boolean;
  readonly egress: boolean;
}

export interface ResearchSwarmMemberSnapshot {
  readonly memberId: string;
  readonly displayName: string;
  readonly roleSummary: string;
  readonly brief: string;
  readonly ephemeral: boolean;
  readonly presetBotId?: string;
  readonly status: ResearchSwarmMemberStatus;
  readonly capabilities: ResearchSwarmMemberCapabilities;
  readonly model?: string;
  readonly currentTicketId?: string;
  readonly childSessionId?: string;
  readonly spawnedAt: string;
  readonly updatedAt: string;
  readonly stoppedAt?: string;
}

export type ResearchSwarmBoardPostKind =
  | "brief"
  | "progress"
  | "handoff"
  | "review"
  | "question"
  | "decision"
  | "system";

export interface ResearchSwarmBoardPostSnapshot {
  readonly seq: number;
  readonly authorId: string;
  readonly authorName?: string;
  readonly targetIds: readonly string[];
  readonly kind: ResearchSwarmBoardPostKind;
  readonly ticketId?: string;
  readonly text: string;
  readonly artifacts?: readonly ResearchArtifactDigestView[];
  readonly createdAt: string;
}

export interface ResearchPlanSnapshot {
  readonly planId: string;
  readonly title: string;
  readonly projectDir?: string;
  readonly status: ResearchPlanStatus;
  readonly storageBackend: ResearchPlanStorageBackend;
  readonly rootBudgetUsed: number;
  readonly rootBudgetLimit: number;
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly members?: readonly ResearchSwarmMemberSnapshot[];
  readonly boardPosts?: readonly ResearchSwarmBoardPostSnapshot[];
  readonly redactedBoardPostCount?: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly planHash?: string;
  readonly revision?: number;
}

export interface ResearchPlanUpdatedEvent {
  readonly type: "researchPlan.updated";
  readonly planId: string;
  readonly plan: ResearchPlanSnapshot;
  readonly revision?: number;
}

export interface ResearchPlansListInput {
  readonly projectDir?: string;
  readonly status?: string;
}

export type ListResearchPlansParams = ResearchPlansListInput;

export interface ResearchPlansListResult {
  readonly plans: ResearchPlanSnapshot[];
}

export interface ResearchPlansGetInput {
  readonly planId: string;
}

export interface ResearchPlansGetResult {
  readonly plan: ResearchPlanSnapshot | null;
}

export interface ResearchPlanRpcApi {
  listResearchPlans(params?: ResearchPlansListInput): Promise<ResearchPlanSnapshot[]>;
  getResearchPlan(planId: string): Promise<ResearchPlanSnapshot | null>;
}
