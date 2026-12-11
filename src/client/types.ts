import type { InsectId } from "../theme";

export type DriverKind = "mock" | "mobile-gateway" | "rust-pipe";

export type ConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "revoked"
  | "disconnected";

export type MobileAccessMode = "readonly" | "collaborate";

export type PermissionDecision = "deny" | "once" | "session" | "always";

export interface SessionSummary {
  id: string;
  title: string;
  cwd: string;
  botId: InsectId;
  updatedAt: number;
  messageCount: number;
  running: boolean;
  archived?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: number;
  botId?: InsectId;
  tokens?: number;
  stage?: {
    phase: "running" | "done" | "error";
    label: string;
  };
}

export interface ContextUsageSnapshot {
  usedTokens: number;
  maxTokens: number;
  ratio: number;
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
  notes?: string;
}

export interface SessionDetail {
  meta: SessionSummary;
  messages: readonly ChatMessage[];
  context: ContextUsageSnapshot;
  pendingAsk?: AskRequest;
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
}

export interface BotSquadronMember {
  id: InsectId;
  nameZh: string;
  nameEn: string;
  role: string;
  status: "idle" | "running" | "blocked" | "completed";
  progressText: string;
  handoffSummary?: string;
}

export interface ProjectGoal {
  id: string;
  title: string;
  done: boolean;
}

export interface ProjectSpace {
  id: string;
  name: string;
  cwd: string;
  trusted: boolean;
  sessionCount: number;
  goals?: readonly ProjectGoal[];
}

export interface StatusBarItem {
  readonly id: string;
  readonly align: "left" | "right";
  readonly label: string;
  readonly detail?: string;
  readonly tone?: "neutral" | "ok" | "working" | "warn" | "err";
  readonly onPress?: () => void;
  readonly testID?: string;
}

export interface AccountQuotaSnapshot {
  accountName: string;
  fiveHourRemainingPct: number;
  sevenDayRemainingPct: number;
}

export interface MemoryItem {
  id: string;
  scope: "project" | "global";
  title: string;
  content: string;
  projectCwd?: string;
  updatedAt: number;
}

export interface MemoryProposal {
  id: string;
  sourcePath: string;
  title: string;
  summary: string;
  suggestedScope: "project" | "global";
  status: "pending" | "accepted" | "dismissed";
}

export interface BuiltinExtensionInfo {
  id: string;
  name: string;
  version: string;
  description: string;
  enabled: boolean;
}

export interface LocalExtensionEntry {
  id: string;
  path: string;
  label: string;
  enabled: boolean;
  loadedAt: number;
}

export interface ComputeHost {
  id: string;
  label: string;
  address: string;
  scheduler: "slurm" | "ssh";
  online: boolean;
  cpuUsage: number;
  memUsage: number;
}

export interface ComputeJob {
  id: string;
  hostId: string;
  name: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress: number;
  elapsed: string;
}

export interface ScheduleEntry {
  id: string;
  botId: InsectId;
  title: string;
  rhythm: string;
  enabled: boolean;
  nextRunAt: string;
  lastOutcome?: "pass" | "issue" | "blocked";
}

export interface ModelInfo {
  provider: string;
  id: string;
  label: string;
  contextWindow: number;
}

export interface DroneSettingsSnapshot {
  language: "zh" | "en";
  defaultModel: string;
  autoCompact: boolean;
  permissionMode: "default" | "full";
  fastBrainEnabled?: boolean;
  fastBrainModel?: string;
  fastBrainLatencyMs?: number;
}

export interface MobileLinkStatus {
  enabled: boolean;
  connectedDevices: number;
  accessMode: MobileAccessMode;
  gatewayOrigin?: string;
}

export type DroneEvent =
  | { type: "stream_delta"; sessionId: string; messageId: string; delta: string; done?: boolean }
  | { type: "tool_stage"; sessionId: string; stage: string; phase: "running" | "done" | "error"; progress?: number }
  | { type: "ask_request"; request: AskRequest }
  | { type: "permission_request"; request: PermissionRequest }
  | { type: "permission_resolved"; requestId: string; decision: PermissionDecision }
  | { type: "job_updated"; job: ComputeJob }
  | { type: "connection_state"; state: ConnectionState; detail?: string }
  | { type: "access_mode"; mode: MobileAccessMode };

export interface DroneClient {
  readonly driverKind: DriverKind;
  connect(): Promise<void>;
  disconnect(): void;

  readonly sessions: {
    list(): Promise<SessionSummary[]>;
    get(sessionId: string): Promise<SessionDetail>;
    create(input: { cwd: string; title?: string; botId?: InsectId }): Promise<SessionSummary>;
    send(sessionId: string, text: string): Promise<{ messageId: string }>;
    abort(sessionId: string): Promise<void>;
    respondAsk(requestId: string, answers: Record<string, string | string[]>): Promise<void>;
    archive(sessionId: string): Promise<void>;
    contextUsage(sessionId: string): Promise<ContextUsageSnapshot>;
  };

  readonly workspace: {
    listFiles(cwd: string, subPath?: string): Promise<WorkspaceEntry[]>;
    readFile(path: string): Promise<string>;
    writeFile(path: string, content: string): Promise<void>;
    diff(path: string, nextContent: string): Promise<FileDiffPreview>;
  };

  readonly knowledge: {
    tree(): Promise<KnowledgeNode[]>;
    read(path: string): Promise<KnowledgeDocument>;
    search(query: string): Promise<KnowledgeDocument[]>;
    applyPatch(path: string, nextContent: string): Promise<FileDiffPreview>;
  };

  readonly literature: {
    search(query: string): Promise<LiteratureRecord[]>;
    list(): Promise<LiteratureRecord[]>;
    inspect(id: string): Promise<LiteratureRecord>;
    previewUrl(id: string): Promise<string>;
  };

  readonly ops: {
    listBots(): Promise<BotSquadronMember[]>;
    listProjects(): Promise<ProjectSpace[]>;
    updateProject?(
      id: string,
      patch: { name?: string; cwd?: string; goals?: readonly ProjectGoal[] },
    ): Promise<ProjectSpace>;
    listHosts(): Promise<ComputeHost[]>;
    listJobs(): Promise<ComputeJob[]>;
    listSchedules(): Promise<ScheduleEntry[]>;
    approveAction(requestId: string, decision: PermissionDecision): Promise<void>;
  };

  readonly memory?: {
    list(scope?: "project" | "global", projectCwd?: string): Promise<MemoryItem[]>;
    upsert(
      item: Omit<MemoryItem, "id" | "updatedAt"> & { id?: string },
    ): Promise<MemoryItem>;
    remove(id: string): Promise<void>;
    listProposals(): Promise<MemoryProposal[]>;
    resolveProposal(
      id: string,
      action: "accept_project" | "accept_global" | "dismiss",
      projectCwd?: string,
    ): Promise<MemoryItem | null>;
  };

  readonly extensions?: {
    listBuiltin(): Promise<BuiltinExtensionInfo[]>;
    listLocal(): Promise<LocalExtensionEntry[]>;
    addLocal(path: string): Promise<LocalExtensionEntry>;
    removeLocal(id: string): Promise<void>;
  };

  readonly statusBar?: {
    listItems(): Promise<StatusBarItem[]>;
    quota(): Promise<AccountQuotaSnapshot>;
  };

  readonly settings: {
    get(): Promise<DroneSettingsSnapshot>;
    patch(patch: Partial<DroneSettingsSnapshot>): Promise<DroneSettingsSnapshot>;
    listModels(): Promise<ModelInfo[]>;
    testProvider(provider: string): Promise<{ ok: boolean; latencyMs: number; message: string }>;
    mobileLinkStatus(): Promise<MobileLinkStatus>;
  };

  readonly events: {
    subscribe(onEvent: (event: DroneEvent) => void): () => void;
  };
}

/** Reserved slot for Step 2 native Rust/Node bidirectional pipe driver (`ext/drone-host-nshm`). */
export interface RustPipeDriverConfig {
  kind: "rust-pipe";
  socketPath: string;
}

export interface MobileGatewayDriverConfig {
  kind: "mobile-gateway";
  gatewayOrigin: string;
  deviceToken: string;
  deviceName?: string;
  platform?: string;
  helloTimeoutMs?: number;
  invokeTimeoutMs?: number;
  webSocketFactory?: (url: string) => WebSocket;
}

export interface MockDriverConfig {
  kind: "mock";
  streamChunkDelayMs?: number;
}

export type DroneClientConfig =
  | MockDriverConfig
  | MobileGatewayDriverConfig
  | RustPipeDriverConfig;
