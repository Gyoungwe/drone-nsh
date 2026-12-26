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
  if (!snapshot) return true;
  return (
    snapshot.hypotheses.length === 0 &&
    snapshot.findings.length === 0 &&
    snapshot.nullChecks.length === 0 &&
    snapshot.currentVerdict === "not_tested"
  );
}

/** Normalize a workspace path for case-insensitive trailing-slash-agnostic comparison. */
export function normalizeResearchLedgerDir(dir: string | null | undefined): string {
  if (!dir) return "";
  const trimmed = dir.trim().replace(/\\/g, "/");
  if (trimmed === "/") return "/";
  return trimmed.replace(/\/+$/, "");
}

/** Type guard for live `research_ledger_updated` events emitted by the host. */
export function isResearchLedgerUpdatedEvent(
  event: unknown,
): event is ResearchLedgerUpdatedEvent {
  if (!event || typeof event !== "object") return false;
  const record = event as { readonly type?: unknown; readonly projectDir?: unknown };
  return record.type === "research_ledger_updated" && typeof record.projectDir === "string";
}
