/**
 * UI view of the research-plan protocol. Wire types come from `protocol.generated.ts`
 * (canonical source: Drone `packages/contracts/src/nsh-protocol/research-plan-types.ts`).
 *
 * The optional fields added here are read by the research-plan screens but the Drone host
 * does not send them today: `projectTicket` / `projectParamCard` / `projectPlan` in Drone
 * `packages/backend/src/nsh-host/handlers/research-plans-project.ts` build the snapshot from a
 * fixed field list, and `researchPlan.updated` carries only `{ type, planId, plan }`
 * (`research-plans-watcher.ts`). The screens degrade when they are absent. If the host starts
 * sending one, add it to the Drone contract and regenerate instead of extending it here.
 */
import type * as P from "./protocol.generated";

export type {
  ResearchBlindVisibility,
  ResearchFrozenPlanRef,
  ResearchParamConventionDiff,
  ResearchPlanStatus,
  ResearchPlanStorageBackend,
  ResearchPlansGetInput,
  ResearchPlansListInput,
  ResearchSwarmBoardPostKind,
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberCapabilities,
  ResearchSwarmMemberSnapshot,
  ResearchSwarmMemberStatus,
  ResearchTicketKind,
  ResearchTicketStatus,
  ResearchArtifactDigestView,
} from "./protocol.generated";

export type ResearchParamValue = P.ResearchParamCardView["parameters"][string];

export type ResearchParamExcerptPointer = P.ResearchParamExcerptPointer & {
  /** UI only: page number shown next to the excerpt path. */
  readonly page?: number;
};

export type ResearchParamCardView = Omit<P.ResearchParamCardView, "excerptPointers"> & {
  readonly excerptPointers: readonly ResearchParamExcerptPointer[];
  /** UI only: card tag; falls back to `studyId`. */
  readonly domain?: string;
};

export type ResearchTicketSnapshot = Omit<P.ResearchTicketSnapshot, "pendingParamCard"> & {
  readonly pendingParamCard?: ResearchParamCardView;
  /** UI only: step summary; falls back to blocker/retry reason. */
  readonly summary?: string;
  /** UI only: upstream ticket that invalidated this one. */
  readonly invalidatedBy?: string;
  /** UI only: start time for duration; falls back to `updatedAt`. */
  readonly createdAt?: string;
};

export type ResearchPlanSnapshot = Omit<P.ResearchPlanSnapshot, "tickets"> & {
  readonly tickets: readonly ResearchTicketSnapshot[];
  /** Enriched project label returned by host `readPlanMeta` (falls back to basename of `projectDir`). */
  readonly projectName?: string;
  /** Enriched originating session ID (`root_session_id` / `session_id`) returned by host `readPlanMeta`. */
  readonly sessionId?: string;
  /** UI only: ordering of snapshots; falls back to `updatedAt`. */
  readonly revision?: number;
};

export type ResearchPlanUpdatedEvent = Omit<P.ResearchPlanUpdatedEvent, "plan"> & {
  readonly plan: ResearchPlanSnapshot;
  readonly revision?: number;
};

export interface ResearchPlansListResult {
  readonly plans: ResearchPlanSnapshot[];
}

export interface ResearchPlansGetResult {
  readonly plan: ResearchPlanSnapshot | null;
}

export interface ResearchPlanRpcApi {
  listResearchPlans(params?: P.ResearchPlansListInput): Promise<ResearchPlanSnapshot[]>;
  getResearchPlan(planId: string, expectedProjectDir?: string): Promise<ResearchPlanSnapshot | null>;
  listGroupedResearchPlans?(
    params?: P.ResearchPlansListInput,
  ): Promise<import("./research-plan-grouped").ResearchPlanProjectGroup[] | null>;
}
