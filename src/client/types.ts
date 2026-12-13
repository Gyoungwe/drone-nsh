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
  id: string;
  title: string;
  cwd: string;
  botId: InsectId;
  updatedAt: number;
  messageCount: number;
  running: boolean;
  archived?: boolean;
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

export interface ContextBreakdownSegment {
  readonly key: "system" | "tools" | "history" | "files" | "memory";
  readonly labelZh: string;
  readonly labelEn: string;
  readonly tokens: number;
  readonly ratio: number;
  readonly itemCount?: number;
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

export interface SessionDetail {
  meta: SessionSummary;
  messages: readonly ChatMessage[];
  context: ContextUsageSnapshot;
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
}

export interface InstitutionLoginStatus {
  readonly loggedIn: boolean;
  readonly institution?: string;
  readonly accountHint?: string;
}

export interface BotRunRecord {
  readonly id: string;
  readonly taskTitle: string;
  readonly status: "running" | "done" | "blocked";
  readonly startedAt: string;
  readonly durationText: string;
  readonly summary: string;
}

export interface BotHandoffRecord {
  readonly id: string;
  readonly toBotId: InsectId;
  readonly title: string;
  readonly summary: string;
  readonly at: string;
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
  soulContent?: string;
  memoryContent?: string;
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
  sourceSessionTitle?: string;
  title: string;
  summary: string;
  suggestedScope: "project" | "global";
  status: "pending" | "accepted" | "dismissed";
}

export interface ResolveProposalOptions {
  readonly projectCwd?: string;
  readonly editedTitle?: string;
  readonly editedContent?: string;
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

export interface DirectInput {
  root: string;
  cwd: string;
  command: string;
  resources: string;
  result: string;
}

export interface DirectReview extends DirectInput {
  id: string;
  host: string;
}

export interface ComputeJob {
  hasResult?: boolean;
  id: string;
  hostId: string;
  name: string;
  state: "queued" | "running" | "succeeded" | "failed" | "cancelled";
  progress: number;
  elapsed: string;
  command?: string;
  logSnippet?: string;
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
  providerName?: string;
  provider: string;
  id: string;
  label: string;
  contextWindow: number;
  enabled?: boolean;
  supportsVision?: boolean;
}

export interface ProviderAuthInfo {
  readonly provider: string;
  readonly label: string;
  readonly authKind: "oauth" | "api-key";
  readonly connected: boolean;
  readonly accountHint?: string;
}

export interface SkillCatalogEntry {
  readonly id: string;
  readonly repo: string;
  readonly name: string;
  readonly version: string;
  readonly summaryZh: string;
  readonly summaryEn: string;
  readonly detailMarkdown: string;
  readonly updatable?: boolean;
}

export interface IntegrationToggleEntry {
  readonly id: string;
  readonly kind: "mcp" | "acp";
  readonly name: string;
  readonly detail: string;
  readonly enabled: boolean;
}

export interface FastBrainStatus {
  installed: boolean;
  mode: "local" | "jev" | null;
  keySet: boolean;
}

export interface DroneSettingsSnapshot {
  language: "zh" | "en";
  defaultModel: string;
  autoCompact: boolean;
  permissionMode: "default" | "full";
  fastBrainEnabled?: boolean;
  fastBrainModel?: string;
  fastBrainLatencyMs?: number;
  translationModel?: string;
  webdavUrl?: string;
  webdavEnabled?: boolean;
}

export interface MobileLinkStatus {
  enabled: boolean;
  connectedDevices: number;
  accessMode: MobileAccessMode;
  gatewayOrigin?: string;
}

export type DroneEvent =
  | { type: "stream_delta"; sessionId: string; messageId: string; delta: string; done?: boolean }
  | { type: "tool_stage"; messageId?: string; steps?: readonly ProcessTraceStep[]; handoff?: SubagentHandoffSnapshot; sessionId: string; stage: string; phase: "running" | "done" | "error"; progress?: number }
  | { type: "ask_request"; request: AskRequest }
  | { type: "ask_resolved"; sessionId: string; requestId: string }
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
    create(input: { cwd: string; title?: string; botId?: InsectId; modelRef?: string; thinkingLevel?: string }): Promise<SessionSummary>;
    reselectWorkspace?(sessionId: string): Promise<boolean>;
    send(sessionId: string, text: string, attachments?: readonly string[], config?: { thinkingLevel?: string; modelRef?: string }): Promise<{ messageId: string }>;
    abort(sessionId: string): Promise<void>;
    respondAsk(requestId: string, answers: Record<string, string | string[]>): Promise<void>;
    archive(sessionId: string): Promise<void>;
    contextUsage(sessionId: string): Promise<ContextUsageSnapshot>;
    sendToChild(childSessionId: string, text: string, parentSessionId?: string): Promise<{ messageId: string }>;
    getChild(childSessionId: string): Promise<SubagentHandoffSnapshot | null>;
  };

  readonly workspace: {
    pickProjectFolder?(): Promise<string | null>;
    pickLiterature?(folder: boolean): Promise<string[]>;
    pickAttachment?(): Promise<{id:string; name:string; path:string; kind:"file"} | null>;
    validateAttachments?(paths: readonly string[]): Promise<void>;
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
    createNote(input: {
      path: string;
      title: string;
      content: string;
      tags?: readonly string[];
    }): Promise<KnowledgeDocument>;
    listVaults(): Promise<KnowledgeVaultInfo[]>;
    bindVault(input: { name: string; path: string }): Promise<KnowledgeVaultInfo>;
    runTidy(vaultPath?: string): Promise<KnowledgeTidyReport>;
  };

  readonly literature: {
    search(query: string): Promise<LiteratureRecord[]>;
    list(): Promise<LiteratureRecord[]>;
    inspect(id: string): Promise<LiteratureRecord>;
    previewUrl(id: string): Promise<string>;
    previewPage?(id: string, page: number): Promise<{ html: string; pages: number }>;
    importPaths?(input: { paths: string[]; category?: string }): Promise<LiteratureRecord[]>;
    importRecord(input: { queryOrDoi: string; category?: string }): Promise<LiteratureRecord>;
    translateSelection(
      text: string,
      targetLang: "zh" | "en",
    ): Promise<{ translated: string; model: string }>;
    askAboutPaper(
      paperId: string,
      question: string,
    ): Promise<{ answer: string; citations: readonly string[] }>;
    institutionStatus(): Promise<InstitutionLoginStatus>;
    toggleInstitutionLogin(institution?: string): Promise<InstitutionLoginStatus>;
  };

  readonly ops: {
    listBots(): Promise<BotSquadronMember[]>;
    setBotModel?(botId: InsectId, providerAndId: string | null): Promise<void>;
    updateBotDoc(
      botId: InsectId,
      docKind: "soul" | "memory",
      content: string,
    ): Promise<BotSquadronMember>;
    listProjects(): Promise<ProjectSpace[]>;
    createProject(input: {
      name: string;
      cwd: string;
      trusted?: boolean;
      background?: string;
    }): Promise<ProjectSpace>;
    updateProject(
      id: string,
      patch: {
        name?: string;
        cwd?: string;
        goals?: readonly ProjectGoal[];
        trusted?: boolean;
        background?: string;
        archived?: boolean;
      },
    ): Promise<ProjectSpace>;
    archiveProject(id: string): Promise<void>;
    listHosts(): Promise<ComputeHost[]>;
    addHost(input: {
      label: string;
      address: string;
      scheduler: "slurm" | "ssh";
    }): Promise<ComputeHost>;
    testHost(id: string, fingerprint?: string): Promise<{ ok: boolean; latencyMs: number; message: string; direct?: boolean; fingerprint?: string; address?: string; changed?: boolean }>;
    prepareDirect(id: string, input: DirectInput): Promise<DirectReview>;
    reviewDirect(id: string, allow: boolean): Promise<ComputeJob | void>;
    getJobResult(id: string): Promise<string>;
    listJobs(): Promise<ComputeJob[]>;
    cancelJob(id: string): Promise<ComputeJob>;
    getJobLog(id: string): Promise<string>;
    listSchedules(): Promise<ScheduleEntry[]>;
    createSchedule(input: {
      botId: InsectId;
      title: string;
      rhythm: string;
    }): Promise<ScheduleEntry>;
    updateSchedule(
      id: string,
      patch: { enabled?: boolean; rhythm?: string; title?: string },
    ): Promise<ScheduleEntry>;
    triggerScheduleNow(id: string): Promise<ScheduleEntry>;
    deleteSchedule(id: string): Promise<void>;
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
      projectCwdOrOptions?: string | ResolveProposalOptions,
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
    getFastBrain(): Promise<FastBrainStatus>;
    setFastBrainMode(mode: FastBrainStatus["mode"]): Promise<FastBrainStatus>;
    setFastBrainKey(key: string | null): Promise<FastBrainStatus>;
    get(): Promise<DroneSettingsSnapshot>;
    patch(patch: Partial<DroneSettingsSnapshot>): Promise<DroneSettingsSnapshot>;
    // Optional host capabilities. Credential entry stays in the host's authorization window.
    authorizeProvider?(provider: string, kind: ProviderAuthInfo["authKind"]): Promise<ProviderAuthInfo>;
    configureModel?(ref: string, patch: { contextWindow?: number; supportsVision?: boolean }): Promise<ModelInfo[]>;
    setExtensionEnabled?(id: string, enabled: boolean): Promise<void>;
    addMcpServer?(): Promise<IntegrationToggleEntry>;
    removeMcpServer?(id: string): Promise<void>;
    listMcpTools?(id: string): Promise<{ name: string; exposure: string }[]>;
    listConnectors?(): Promise<{ id: string; name: string; connected: boolean }[]>;
    authorizeConnector?(id: string): Promise<void>;
    listModels(): Promise<ModelInfo[]>;
    listProviders(): Promise<ProviderAuthInfo[]>;
    toggleModelEnabled(modelId: string, enabled: boolean): Promise<ModelInfo[]>;
    syncUpstreamModels(
      provider: string,
    ): Promise<{ added: number; total: number; models: ModelInfo[] }>;
    listSkills(): Promise<SkillCatalogEntry[]>;
    updateSkill(id: string): Promise<SkillCatalogEntry>;
    listIntegrations(): Promise<IntegrationToggleEntry[]>;
    toggleIntegration(id: string, enabled: boolean): Promise<IntegrationToggleEntry>;
    updateBuiltinExtension(name: string): Promise<BuiltinExtensionInfo>;
    testProvider(provider: string): Promise<{ ok: boolean; latencyMs: number; message: string }>;
    mobileLinkStatus(): Promise<MobileLinkStatus>;
  };

  readonly events: {
    subscribe(onEvent: (event: DroneEvent) => void): () => void;
  };
}

export interface PipeTransport {
  listen(onLine: (line: string) => void, onExit: (error?: string, code?: string) => void): void;
  write(text: string): void;
  close(): void;
}

export interface RustPipeDriverConfig {
  kind: "rust-pipe";
  helloTimeoutMs?: number;
  invokeTimeoutMs?: number;
  pipeFactory?: () => PipeTransport;
}

export interface MockDriverConfig {
  kind: "mock";
  streamChunkDelayMs?: number;
}

export type DroneClientConfig =
  | MockDriverConfig
  | RustPipeDriverConfig;
