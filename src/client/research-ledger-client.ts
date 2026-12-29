import { normalizeScopePath } from "../lib/format";
import type {
  ActiveResearchScope,
  ArtifactFactStatus,
  DomainCheckFactStatus,
  EvidenceFourFacts,
  ExecutionFactStatus,
  ExplanationFactStatus,
  FileFreshnessStatus,
  FindingFreshnessEval,
  FindingHumanReview,
  FindingScopeStamp,
  FindingScopeWaiver,
  HumanReviewValidity,
  PendingScopeChange,
  ResearchLedgerExportBundleParams,
  ResearchLedgerExportBundleResult,
  ResearchLedgerExtractFromSessionParams,
  ResearchLedgerExtractFromSessionResult,
  ResearchLedgerFileDigestMode,
  ResearchLedgerFindingOrigin,
  ResearchLedgerGetParams,
  ResearchLedgerSetScopeParams,
  ResearchLedgerSnapshot,
  ResearchLedgerTrackedFileRole,
  ResearchLedgerUpdatedEvent,
  ResearchLedgerUpdateHumanReviewParams,
  ResearchLedgerWaiveScopeDriftParams,
  ScopeAlignmentStatus,
  TrackedFileDigest,
} from "./protocol.generated";

export type {
  ActiveResearchScope,
  ArtifactFactStatus,
  DomainCheckFactStatus,
  EvidenceFourFacts,
  ExecutionFactStatus,
  ExplanationFactStatus,
  FileFreshnessStatus,
  FindingFreshnessEval,
  FindingHumanReview,
  FindingScopeStamp,
  FindingScopeWaiver,
  HumanReviewValidity,
  PendingScopeChange,
  ResearchLedgerExtractFromSessionParams,
  ResearchLedgerExtractFromSessionResult,
  ResearchLedgerFileDigestMode,
  ResearchLedgerFindingOrigin,
  ResearchLedgerSetScopeParams,
  ResearchLedgerTrackedFileRole,
  ResearchLedgerUpdateHumanReviewParams,
  ResearchLedgerWaiveScopeDriftParams,
  ScopeAlignmentStatus,
  TrackedFileDigest,
};

export interface ResearchLedgerRpcApi {
  readonly get: (params: ResearchLedgerGetParams) => Promise<ResearchLedgerSnapshot | null>;
  readonly exportBundle: (
    params: ResearchLedgerExportBundleParams,
  ) => Promise<ResearchLedgerExportBundleResult>;
  readonly updateHumanReview?: (
    params: ResearchLedgerUpdateHumanReviewParams,
  ) => Promise<ResearchLedgerSnapshot>;
  readonly setScope?: (
    params: ResearchLedgerSetScopeParams,
  ) => Promise<ResearchLedgerSnapshot>;
  readonly waiveScopeDrift?: (
    params: ResearchLedgerWaiveScopeDriftParams,
  ) => Promise<ResearchLedgerSnapshot>;
  readonly extractFromSession?: (
    params: ResearchLedgerExtractFromSessionParams,
  ) => Promise<ResearchLedgerExtractFromSessionResult>;
}

/**
 * RPC client wrapper for workspace research ledger snapshots, whitebox human review,
 * scope versioning, session extraction, and discovery bundle export.
 */
export function createResearchLedgerRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): ResearchLedgerRpcApi {
  return {
    get: (params: ResearchLedgerGetParams) =>
      invoke<ResearchLedgerSnapshot | null>("researchLedger.get", [params]),
    exportBundle: (params: ResearchLedgerExportBundleParams) =>
      invoke<ResearchLedgerExportBundleResult>("researchLedger.exportBundle", [params]),
    updateHumanReview: (params: ResearchLedgerUpdateHumanReviewParams) =>
      invoke<ResearchLedgerSnapshot>("researchLedger.updateHumanReview", [params]),
    setScope: (params: ResearchLedgerSetScopeParams) =>
      invoke<ResearchLedgerSnapshot>("researchLedger.setScope", [params]),
    waiveScopeDrift: (params: ResearchLedgerWaiveScopeDriftParams) =>
      invoke<ResearchLedgerSnapshot>("researchLedger.waiveScopeDrift", [params]),
    extractFromSession: (params: ResearchLedgerExtractFromSessionParams) =>
      invoke<ResearchLedgerExtractFromSessionResult>("researchLedger.extractFromSession", [params]),
  };
}

/** Returns true when the ledger is missing or holds zero hypotheses, findings, null checks, and no verdict. */
export function isResearchLedgerEmpty(snapshot: ResearchLedgerSnapshot | null | undefined): boolean {
  if (!snapshot || typeof snapshot !== "object") return true;
  const hypotheses = Array.isArray(snapshot.hypotheses) ? snapshot.hypotheses : [];
  const findings = Array.isArray(snapshot.findings) ? snapshot.findings : [];
  const nullChecks = Array.isArray(snapshot.nullChecks) ? snapshot.nullChecks : [];
  const verdict = snapshot.currentVerdict ?? "not_tested";
  return (
    hypotheses.length === 0 &&
    findings.length === 0 &&
    nullChecks.length === 0 &&
    verdict === "not_tested"
  );
}

/** Counts findings needing human recheck due to file staleness, scope drift, or invalidated review. */
export function countPendingLedgerReviews(snapshot: ResearchLedgerSnapshot | null | undefined): number {
  if (!snapshot || !Array.isArray(snapshot.findings)) return 0;
  const freshMap = snapshot.freshnessByFindingId ?? {};
  const validityMap = snapshot.humanReviewValidityByFindingId ?? {};
  let count = 0;
  for (const f of snapshot.findings) {
    const fresh = freshMap[f.id];
    const validity = validityMap[f.id];
    const hasFileDrift = fresh?.fileFreshness === "stale_file" || fresh?.fileFreshness === "missing_file";
    const hasScopeDrift = fresh?.scopeStatus === "scope_drift";
    const hasReviewInvalid =
      Boolean(f.humanReview?.dataVerified || f.humanReview?.interpretationEndorsed) &&
      Boolean(validity && validity !== "current");
    if (hasFileDrift || hasScopeDrift || hasReviewInvalid) count += 1;
  }
  return count;
}

/** Lists finding IDs currently flagged with `scope_drift`. */
export function listScopeDriftedFindingIds(snapshot: ResearchLedgerSnapshot | null | undefined): string[] {
  if (!snapshot || !Array.isArray(snapshot.findings)) return [];
  const freshMap = snapshot.freshnessByFindingId ?? {};
  const out: string[] = [];
  for (const f of snapshot.findings) {
    if (freshMap[f.id]?.scopeStatus === "scope_drift") out.push(f.id);
  }
  return out;
}

/** Normalize a workspace path: preserves POSIX case while folding Windows drive/UNC case. */
export function normalizeResearchLedgerDir(dir: string | null | undefined): string {
  return normalizeScopePath(dir, { foldMacPrivate: false });
}

/** Type guard for live `research_ledger_updated` events emitted by the host. */
export function isResearchLedgerUpdatedEvent(
  event: unknown,
): event is ResearchLedgerUpdatedEvent {
  if (!event || typeof event !== "object") return false;
  const record = event as { readonly type?: unknown; readonly projectDir?: unknown };
  return record.type === "research_ledger_updated" && typeof record.projectDir === "string";
}
