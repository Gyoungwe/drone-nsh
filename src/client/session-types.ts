import type { InsectId } from "../theme";

export type DriverKind = "mock" | "rust-pipe";

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "revoked"
  | "disconnected";

export type MobileAccessMode = "readonly" | "collaborate";

export type PermissionDecision = "deny" | "once" | "session" | "always";

export interface SessionSummary {
  thinkingLevel?: string;
  model?: string;
  id: string;
  title: string;
  cwd: string;
  botId: InsectId;
  updatedAt: number;
  messageCount: number;
  running: boolean;
  archived?: boolean;
}

export interface SlashCommandInfo {
  readonly name: string;
  readonly description: string;
  readonly source: "builtin" | "extension" | "skill" | "prompt";
  readonly argumentHint?: string;
}

export interface ProcessTraceStep {
  readonly capability?: { kind: string; name: string; source: string; count: number };
  readonly domains?: readonly string[];
  readonly id?: string;
  readonly sourceCount?: number;
  readonly sources?: readonly { title: string; path?: string; scope?: "project" | "global" }[];
  readonly kind: "jev" | "thinking" | "tool" | "memory" | "knowledge";
  readonly label: string;
  readonly detail?: string;
  readonly durationMs?: number;
  readonly status: "running" | "done" | "error";
}

export interface SubagentHandoffSnapshot {
  revision?: number;
  readOnly?: boolean;
  failedChecks?: number;
  task?: string;
  verdict?: string;
  artifactCount?: number;
  checkCount?: number;
  readonly childSessionId: string;
  readonly botId: InsectId;
  readonly title: string;
  readonly status: "running" | "blocked" | "completed" | "failed";
  readonly summary: string;
  readonly stepCount: number;
  readonly durationMs?: number;
  readonly childMessages: readonly ChatMessage[];
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: number;
  botId?: InsectId;
  tokens?: number;
  durationMs?: number;
  costUsd?: number;
  processSteps?: readonly ProcessTraceStep[];
  subagentHandoff?: SubagentHandoffSnapshot;
  stage?: {
    phase: "running" | "done" | "error";
    label: string;
  };
}

export interface ContextBreakdownItem {
  readonly id: string;
  readonly label: string;
  readonly tokens: number;
  readonly kind?: string;
}

export interface ContextBreakdownSegment {
  readonly key: "system" | "tools" | "skills" | "history" | "files" | "memory";
  readonly labelZh: string;
  readonly labelEn: string;
  readonly tokens: number;
  readonly ratio: number;
  readonly itemCount?: number;
  readonly items?: readonly ContextBreakdownItem[];
}

export interface ContextUsageSnapshot {
  usedTokens: number;
  maxTokens: number;
  ratio: number;
  readonly breakdown?: readonly ContextBreakdownSegment[];
}

export interface AskQuestionItem {
  id: string;
  prompt: string;
  options: readonly string[];
  multiSelect?: boolean;
}

export interface AskRequest {
  requestId: string;
  sessionId: string;
  title: string;
  questions: readonly AskQuestionItem[];
}

export interface PermissionRequest {
  requestId: string;
  sessionId: string;
  action: string;
  subject: string;
  risk: "low" | "medium" | "high";
  sessionOnly?: boolean;
  explicit?: boolean;
  sessionScope?: "ssh-host-routine";
  notes?: string;
}

export interface SessionTodoItem {
  readonly content: string;
  readonly status: "pending" | "in_progress" | "completed";
}

export interface SessionDetail {
  meta: SessionSummary;
  messages: readonly ChatMessage[];
  context: ContextUsageSnapshot;
  readonly todos?: readonly SessionTodoItem[];
  pendingAsk?: AskRequest;
  pendingAsks?: readonly AskRequest[];
  pendingPermissions?: readonly PermissionRequest[];
  pendingPermission?: PermissionRequest;
}

export interface WorkspaceEntry {
  path: string;
  name: string;
  kind: "file" | "dir";
  size?: number;
}

export interface FileDiffPreview {
  path: string;
  before: string;
  after: string;
  unifiedDiff: string;
}

export interface KnowledgeNode {
  id: string;
  path: string;
  title: string;
  kind: "folder" | "note";
  tags?: readonly string[];
  children?: readonly KnowledgeNode[];
}

export interface KnowledgeDocument {
  path: string;
  title: string;
  content: string;
  updatedAt: number;
  tags: readonly string[];
}

export interface KnowledgeVaultInfo {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly noteCount: number;
  readonly active: boolean;
}

export interface KnowledgeTidyReport {
  readonly checkedFiles: number;
  readonly issuesFound: number;
  readonly fixedCount: number;
  readonly summary: string;
}

export interface LiteratureSuggestedMetadata {
  readonly title?: string;
  readonly authors?: string;
  readonly journal?: string;
  readonly year?: number;
  readonly doi?: string;
}

export interface LiteratureRecord {
  id: string;
  title: string;
  authors: string;
  journal: string;
  year: number;
  doi: string;
  verification: "verified" | "pending" | "conflict";
  abstractZh: string;
  abstractEn: string;
  previewKind: "pdf" | "html";
  previewPath: string;
  category?: string;
  lastPage?: number;
  pageCount?: number;
  importedAt?: number;
  url?: string;
  suggestedMetadata?: LiteratureSuggestedMetadata;
}

export interface InstitutionLoginStatus {
  readonly loggedIn: boolean;
  readonly institution?: string;
  readonly accountHint?: string;
}

export interface BotRunRecord {
  readonly id: string;
  readonly title?: string;
  readonly taskTitle?: string;
  readonly status: "running" | "done" | "failed" | "queued" | "blocked" | "skipped";
  readonly startedAt?: string;
  readonly finishedAt?: string;
  readonly durationMs?: number;
  readonly durationText?: string;
  readonly summary?: string;
}

export interface BotHandoffRecord {
  readonly id: string;
  readonly peerBotId?: InsectId | string;
  readonly toBotId?: InsectId;
  readonly peerName?: string;
  readonly direction?: "in" | "out";
  readonly title: string;
  readonly status?: string;
  readonly summary?: string;
  readonly updatedAt?: string;
  readonly at?: string;
}

export interface BotSquadronMember {
  /** Undefined on older hosts, null when following the workspace default. */
  model?: string | null;
  modelFallback?: boolean;
  id: InsectId;
  nameZh: string;
  nameEn: string;
  role: string;
  status: "idle" | "running" | "blocked" | "completed";
  progressText: string;
  handoffSummary?: string;
  soulContent: string;
  memoryContent: string;
  recentRuns?: readonly BotRunRecord[];
  handoffs?: readonly BotHandoffRecord[];
}

export interface ProjectGoal {
  id: string;
  title: string;
  done: boolean;
}

export interface ProjectRunBatch {
  readonly id: string;
  readonly title: string;
  readonly status: "running" | "done" | "failed";
  readonly updatedAt: string;
  readonly summary: string;
}

export interface ProjectSpace {
  id: string;
  name: string;
  cwd: string;
  trusted: boolean;
  sessionCount: number;
  goals?: readonly ProjectGoal[];
  background?: string;
  archived?: boolean;
  recentBatches?: readonly ProjectRunBatch[];
}
