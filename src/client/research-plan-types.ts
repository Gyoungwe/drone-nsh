export type ResearchTicketKind = "task" | "blind_review" | "question" | "param_card" | "blocker";

export type ResearchTicketStatus =
  | "pending" | "ready" | "claimed" | "running" | "parked"
  | "done" | "blocked" | "invalidated" | "failed";

export type ResearchPlanStatus = "active" | "paused" | "completed" | "failed" | "cancelled";
export type ResearchBlindVisibility = "isolated" | "revealed";
export type ResearchPlanStorageBackend = "sqlite" | "jsonl";
export type ResearchParamValue = number | boolean | string | readonly string[];

export interface ResearchParamExcerptView {
  readonly sourcePath: string;
  readonly page?: number;
  readonly lineStart?: number;
  readonly lineEnd?: number;
  readonly sourceSha256?: string;
}

export interface ResearchParamEntryView {
  readonly name: string;
  readonly paperValue: ResearchParamValue;
  readonly localConventionValue?: ResearchParamValue;
  readonly selectedValue: ResearchParamValue;
  readonly diffReasonCode: string;
  readonly diffRationale?: string;
  readonly excerpt: ResearchParamExcerptView;
}

export interface ResearchParamCardView {
  readonly cardId: string;
  readonly studyId: string;
  readonly domain: string;
  readonly parameters: readonly ResearchParamEntryView[];
  readonly approvedBy?: string;
  readonly approvedAt?: string;
  readonly frozenPlanId?: string;
  readonly frozenPlanSha256?: string;
}

export interface ResearchFrozenPlanRefView {
  readonly planId: string;
  readonly planPath?: string;
  readonly planSha256: string;
  readonly cardId: string;
  readonly cardSha256?: string;
  readonly tainted: false;
}

export interface ResearchArtifactDigestView {
  readonly path: string;
  readonly sha256: string;
  readonly sizeBytes?: number;
  readonly label?: string;
}

export interface ResearchTicketSnapshot {
  readonly ticketId: string;
  readonly planId: string;
  readonly kind: ResearchTicketKind;
  readonly status: ResearchTicketStatus;
  readonly title: string;
  readonly botId?: string;
  readonly deps: readonly string[];
  readonly artifactDigests: readonly ResearchArtifactDigestView[];
  readonly reworkRound: number;
  readonly maxReworkRounds: number;
  readonly blindVisibility: ResearchBlindVisibility;
  readonly tainted: boolean;
  readonly taintSources?: readonly string[];
  readonly operationId?: string;
  readonly claimedBy?: string;
  readonly attemptId?: string;
  readonly childSessionId?: string;
  readonly parentTicketId?: string;
  readonly summary?: string;
  readonly retryReason?: string;
  readonly blockerReason?: string;
  readonly invalidatedBy?: string;
  readonly pendingParamCard?: ResearchParamCardView;
  readonly frozenPlanRef?: ResearchFrozenPlanRefView;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ResearchPlanSnapshot {
  readonly planId: string;
  readonly swarmId: string;
  readonly title: string;
  readonly projectDir?: string;
  readonly planHash: string;
  readonly status: ResearchPlanStatus;
  readonly storageBackend?: ResearchPlanStorageBackend;
  readonly rootBudgetLimit: number;
  readonly rootBudgetUsed: number;
  readonly revision?: number;
  readonly tickets: readonly ResearchTicketSnapshot[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ListResearchPlansParams {
  readonly projectDir?: string;
  readonly status?: string;
}

export interface ResearchPlanUpdatedEvent {
  readonly type: "researchPlan.updated";
  readonly plan: ResearchPlanSnapshot;
  readonly revision?: number;
}

export interface ResearchPlanRpcApi {
  listResearchPlans(params?: ListResearchPlansParams): Promise<ResearchPlanSnapshot[]>;
  getResearchPlan(planId: string): Promise<ResearchPlanSnapshot | null>;
}
