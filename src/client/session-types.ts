import type { InsectId } from "../theme";
import type {
  BotHandoffRecord as ProtocolBotHandoffRecord,
  BotRunRecord as ProtocolBotRunRecord,
  BotSquadronMember as ProtocolBotSquadronMember,
  ChatMessage as ProtocolChatMessage,
  LiteratureRecord as ProtocolLiteratureRecord,
  ProcessTraceStep as ProtocolProcessTraceStep,
  SessionDetail as ProtocolSessionDetail,
  SessionSummary as ProtocolSessionSummary,
  SubagentHandoffSnapshot as ProtocolSubagentHandoffSnapshot,
  TodoItem,
} from "./protocol.generated";

export type DriverKind = "mock" | "rust-pipe";
export type SessionTodoItem = TodoItem;

export interface SessionSummary extends Omit<ProtocolSessionSummary, "botId"> {
  botId: InsectId;
  model?: string;
}

export interface SubagentHandoffSnapshot
  extends Omit<ProtocolSubagentHandoffSnapshot, "botId" | "childMessages"> {
  readonly botId: InsectId;
  readonly childMessages: readonly ChatMessage[];
}

export interface ContextRecallRerankSummary {
  readonly totalCandidates?: number;
  readonly keptCount?: number;
  readonly topScore?: number;
  readonly titles?: readonly string[];
  readonly fallbackReason?: string;
  readonly degradedToLexical?: boolean;
  readonly embeddingUnavailableReason?: string;
}

export interface ContextRecallSummary {
  readonly durableCount?: number;
  readonly observationCount?: number;
  readonly knowledgeCount?: number;
  readonly memoryTitles?: readonly string[];
  readonly knowledgeItems?: readonly { readonly path: string; readonly title: string }[];
  readonly engine?: "laya-local" | "hosted-jev";
  readonly recallRerank?: ContextRecallRerankSummary;
  readonly degradedToLexical?: boolean;
  readonly embeddingUnavailableReason?: string;
}

export interface ProcessTraceStep extends ProtocolProcessTraceStep {
  readonly degradedToLexical?: boolean;
  readonly embeddingUnavailableReason?: string;
}

export interface ChatMessage
  extends Omit<ProtocolChatMessage, "botId" | "subagentHandoff" | "processSteps"> {
  botId?: InsectId;
  processSteps?: readonly ProcessTraceStep[];
  subagentHandoff?: SubagentHandoffSnapshot;
  readonly contextRecall?: ContextRecallSummary;
}

export interface SessionDetail
  extends Omit<ProtocolSessionDetail, "meta" | "messages" | "todos" | "pendingAsks" | "pendingPermissions"> {
  meta: SessionSummary;
  messages: readonly ChatMessage[];
  readonly todos?: readonly SessionTodoItem[];
  pendingAsks?: readonly import("./protocol.generated").AskRequest[];
  pendingPermissions?: readonly import("./protocol.generated").PermissionRequest[];
}

export interface LiteratureRecord extends ProtocolLiteratureRecord {
  importedAt?: number;
  url?: string;
}

export interface BotRunRecord extends Omit<ProtocolBotRunRecord, "title" | "status"> {
  readonly title?: string;
  readonly status: ProtocolBotRunRecord["status"] | "blocked";
}

export interface BotHandoffRecord
  extends Omit<ProtocolBotHandoffRecord, "peerName" | "direction" | "status" | "peerBotId"> {
  readonly peerBotId?: InsectId | string;
  readonly toBotId?: InsectId;
  readonly peerName?: string;
  readonly direction?: "in" | "out";
  readonly status?: string;
  readonly at?: string;
}

export interface BotSquadronMember
  extends Omit<ProtocolBotSquadronMember, "id" | "model" | "modelFallback" | "status" | "recentRuns" | "handoffs"> {
  id: InsectId;
  model?: string | null;
  modelFallback?: boolean;
  status: ProtocolBotSquadronMember["status"] | "completed";
  recentRuns?: readonly BotRunRecord[];
  handoffs?: readonly BotHandoffRecord[];
}

export type {
  ApprovalScenario,
  ApproveActionInput,
  ApproveActionOptionPayload,
  AskQuestionOption,
  AskQuestionOptionObject,
  AskQuestionRecommendation,
  AskRequestSource,
  ConnectionState,
  ContextualApprovalOption,
  ContextualDecisionEffect,
  MobileAccessMode,
  PermissionCredentialConsumer,
  PermissionCredentialContext,
  PermissionDecision,
  PermissionResourceProposalContext,
  SlashCommandInfo,
  ScientificVerdict,
  SubBotReceipt,
  SubBotReceiptArtifact,
  ContextBreakdownItem,
  ContextBreakdownSegment,
  ContextUsageSnapshot,
  AskQuestionItem,
  AskRequest,
  PermissionRequest,
  WorkspaceEntry,
  FileDiffPreview,
  KnowledgeNode,
  KnowledgeDocument,
  KnowledgeVaultInfo,
  KnowledgeTidyReport,
  LiteratureSuggestedMetadata,
  InstitutionLoginStatus,
  ProjectGoal,
  ProjectRunBatch,
  ProjectSpace,
} from "./protocol.generated";
