import type {
  EnableScheduleTemplateInput,
  EnableScheduleTemplateResult,
  RsiApplyProposalInput,
  RsiApplyResult,
  RsiAuditReport,
  RsiAuditReportSummary,
  RsiAuditStatus,
  RsiBlockedCandidate,
  RsiCalibrationSample,
  RsiDismissProposalInput,
  RsiDismissResult,
  RsiEvidencePointer,
  RsiGateStatus,
  RsiHarnessPatchPayload,
  RsiHealthSnapshot,
  RsiLayaRegressionPayload,
  RsiListReportsInput,
  RsiMemoryGroomSummary,
  RsiProposalCard,
  RsiProposalKind,
  RsiProposalStatus,
  RsiRegressionGateResult,
  RsiRunAuditNowInput,
  RsiSkillDraftPayload,
  ScheduleRunUpdatedEvent,
  ScheduleTemplate,
  ScheduleTemplateCapabilities,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";

export type {
  EnableScheduleTemplateInput,
  EnableScheduleTemplateResult,
  RsiApplyProposalInput,
  RsiApplyResult,
  RsiAuditReport,
  RsiAuditReportSummary,
  RsiAuditStatus,
  RsiBlockedCandidate,
  RsiCalibrationSample,
  RsiDismissProposalInput,
  RsiDismissResult,
  RsiEvidencePointer,
  RsiGateStatus,
  RsiHarnessPatchPayload,
  RsiHealthSnapshot,
  RsiLayaRegressionPayload,
  RsiListReportsInput,
  RsiMemoryGroomSummary,
  RsiProposalCard,
  RsiProposalKind,
  RsiProposalStatus,
  RsiRegressionGateResult,
  RsiRunAuditNowInput,
  RsiSkillDraftPayload,
  ScheduleRunUpdatedEvent,
  ScheduleTemplate,
  ScheduleTemplateCapabilities,
};

export interface DroneScheduleTemplatesClient {
  listScheduleTemplates(): Promise<ScheduleTemplate[]>;
  enableScheduleTemplate(input: EnableScheduleTemplateInput): Promise<EnableScheduleTemplateResult>;
}

export interface DroneRsiClient {
  listReports(input?: RsiListReportsInput): Promise<RsiAuditReportSummary[]>;
  getReport(runId: string): Promise<RsiAuditReport>;
  runAuditNow(input?: RsiRunAuditNowInput): Promise<RsiAuditReport>;
  applyProposal(input: RsiApplyProposalInput): Promise<RsiApplyResult>;
  dismissProposal(input: RsiDismissProposalInput): Promise<RsiDismissResult>;
}

const RSI_MISSING_RE =
  /method\s*not\s*found|unknown\s*(?:rpc\s*)?method|unsupported\s*method|not\s*implemented|no\s*handler|-32601/i;

export function isRsiMethodNotFound(err: unknown): boolean {
  const code =
    err && typeof err === "object" && "code" in err && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";
  if (code === "METHOD_NOT_FOUND" || code === "UNSUPPORTED_METHOD") return true;
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return RSI_MISSING_RE.test(msg);
}

export function createScheduleTemplatesRpcApi(invoke: RpcInvokeFn): DroneScheduleTemplatesClient {
  return {
    listScheduleTemplates: () => invoke("ops.listScheduleTemplates", []),
    enableScheduleTemplate: (input) => invoke("ops.enableScheduleTemplate", [input]),
  };
}

export function createRsiRpcApi(invoke: RpcInvokeFn): DroneRsiClient {
  return {
    listReports: (input) => invoke("rsi.listReports", input !== undefined ? [input] : []),
    getReport: (runId) => invoke("rsi.getReport", [runId]),
    runAuditNow: (input) => invoke("rsi.runAuditNow", input !== undefined ? [input] : []),
    applyProposal: (input) => invoke("rsi.applyProposal", [input]),
    dismissProposal: (input) => invoke("rsi.dismissProposal", [input]),
  };
}
