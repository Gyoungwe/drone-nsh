import { normalizeScopePath } from "../lib/format";
import type {
  ResearchLedgerExportBundleParams,
  ResearchLedgerExportBundleResult,
  ResearchLedgerGetParams,
  ResearchLedgerSnapshot,
  ResearchLedgerUpdatedEvent,
} from "./protocol.generated";

export interface ResearchLedgerRpcApi {
  readonly get: (params: ResearchLedgerGetParams) => Promise<ResearchLedgerSnapshot | null>;
  readonly exportBundle: (
    params: ResearchLedgerExportBundleParams,
  ) => Promise<ResearchLedgerExportBundleResult>;
}

/**
 * RPC client wrapper for workspace research ledger snapshots and discovery bundle export.
 */
export function createResearchLedgerRpcApi(
  invoke: <T>(method: string, args: unknown[]) => Promise<T>,
): ResearchLedgerRpcApi {
  return {
    get: (params: ResearchLedgerGetParams) =>
      invoke<ResearchLedgerSnapshot | null>("researchLedger.get", [params]),
    exportBundle: (params: ResearchLedgerExportBundleParams) =>
      invoke<ResearchLedgerExportBundleResult>("researchLedger.exportBundle", [params]),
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
