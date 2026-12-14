import type { InsectId } from "../theme";
import type { DriverKind, ConnectionState, MobileAccessMode, PermissionDecision, SessionSummary, SlashCommandInfo, ProcessTraceStep, SubagentHandoffSnapshot, ContextUsageSnapshot, AskRequest, PermissionRequest, SessionTodoItem, SessionDetail, WorkspaceEntry, FileDiffPreview, KnowledgeNode, KnowledgeDocument, KnowledgeVaultInfo, KnowledgeTidyReport, LiteratureRecord, InstitutionLoginStatus, BotSquadronMember, ProjectGoal, ProjectSpace } from "./session-types";
export type * from "./session-types";

export interface StatusBarItem {
  readonly id: string;
  readonly align: "left" | "right";
  readonly label: string;
  readonly detail?: string;
  readonly tone?: "neutral" | "ok" | "working" | "warn" | "err";
  readonly onPress?: () => void;
  readonly testID?: string;
  readonly maxWidth?: number;
}

export interface AccountQuotaProviderItem {
  readonly provider?: string;
  readonly accountName: string;
  readonly tier?: string;
  readonly fiveHourRemainingPct: number;
  readonly sevenDayRemainingPct: number;
}

export interface AccountQuotaSnapshot {
  accountName: string;
  fiveHourRemainingPct: number;
  sevenDayRemainingPct: number;
  provider?: string;
  tier?: string;
  providers?: readonly AccountQuotaProviderItem[];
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

export interface KnowledgeRelationItem {
  readonly id?: string;
  readonly path: string;
  readonly title: string;
  readonly kind?: "note" | "folder";
  readonly tags?: readonly string[];
  readonly sharedTags?: readonly string[];
}

export interface KnowledgeProposal {
  id: string;
  proposalHash: string;
  title: string;
  targetPath: string;
  summary: string;
  kind: "create" | "update";
  sourceProjectCwd?: string;
  sourceProjectName?: string;
  sourceSessionTitle?: string;
  modelReviewSummary?: string;
  diffPreview?: string;
  createdAt: string;
  status: "pending" | "applied" | "rejected";
}

export interface KnowledgeProposalPreview {
  id: string;
  proposalHash: string;
  title: string;
  targetPath: string;
  diffPreview: string;
  proposedMarkdown: string;
  currentMarkdown?: string;
  modelReviewSummary?: string;
  warnings?: string[];
}

export interface ResolveKnowledgeProposalOptions {
  readonly proposalHash?: string;
  readonly projectCwd?: string;
}

export interface KnowledgeProposalResolution {
  id: string;
  status: "applied" | "rejected";
  targetPath?: string;
}

export interface LiteratureOutlineItem {
  readonly title: string;
  readonly page: number;
  readonly level: number;
}

export interface LiteratureSearchHit {
  readonly page: number;
  readonly snippet: string;
  readonly matchCount: number;
}

export interface LiteratureTranslationTerm {
  readonly source: string;
  readonly target: string;
  readonly note?: string;
}

export interface LiteratureHostTerm {
  readonly term: string;
  readonly meaning: string;
}

export interface LiteratureTranslateResult {
  readonly translated: string;
  readonly translatedText?: string;
  readonly model: string;
  readonly terms?: readonly (LiteratureTranslationTerm | LiteratureHostTerm)[];
}

export interface LiteratureCitation {
  readonly page?: number;
  readonly label: string;
  readonly snippet?: string;
}

export interface LiteratureAskTurn {
  readonly role: "user" | "assistant";
  readonly text: string;
}

export interface LiteratureAskOptions {
  readonly passage?: string;
  readonly page?: number;
  readonly history?: readonly LiteratureAskTurn[];
}

export interface LiteratureAskResult {
  readonly answer: string;
  readonly citations: readonly (string | LiteratureCitation)[];
  readonly model?: string;
}

export interface LiteratureUpdatePatch {
  readonly title?: string;
  readonly authors?: string;
  readonly journal?: string;
  readonly year?: number;
  readonly doi?: string;
  readonly category?: string;
  readonly lastPage?: number;
  readonly abstractZh?: string;
  readonly abstractEn?: string;
}

export interface LiteratureSaveExcerptPayload {
  readonly title?: string;
  readonly quote?: string;
  readonly translation?: string;
  readonly qaSummary?: string;
  readonly page?: number;
  readonly tags?: readonly string[];
}

export interface LiteratureSaveExcerptResult {
  readonly path: string;
  readonly title?: string;
  readonly vaultName?: string;
}

export type LiteratureAnnotationKind = "highlight" | "underline" | "note" | "bookmark";
export type LiteratureAnnotationColor = "yellow" | "green" | "blue" | "pink";

export interface LiteratureAnnotation {
  readonly id: string;
  readonly paperId: string;
  readonly page: number;
  readonly kind: LiteratureAnnotationKind;
  readonly color: LiteratureAnnotationColor;
  readonly quote: string;
  readonly note?: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface SaveLiteratureAnnotationInput {
  readonly id?: string;
  readonly paperId?: string;
  readonly page: number;
  readonly kind: LiteratureAnnotationKind;
  readonly color: LiteratureAnnotationColor;
  readonly quote: string;
  readonly note?: string;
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
  sessionId?: string;
  started?: number;
  finished?: number;
  exitCode?: number;
  cwd?: string;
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

export interface ScheduleRunRecord {
  readonly id: string;
  readonly startedAt: string;
  readonly finishedAt?: string;
  readonly outcome: "passed" | "failed" | "running" | "skipped";
  readonly summary?: string;
}

export interface ScheduleEntry {
  id: string;
  botId: InsectId;
  title: string;
  task?: string;
  rhythm: string;
  enabled: boolean;
  nextRunAt: string;
  lastRunAt?: string;
  lastOutcome?: "passed" | "failed" | "running" | "idle" | "pass" | "issue" | "blocked" | "skipped";
  lastError?: string;
  recentRuns?: readonly ScheduleRunRecord[];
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
  readonly authLabel?: string;
}

export type AuthorizeProviderResult =
  | ProviderAuthInfo
  | {
      readonly ok: boolean;
      readonly accountHint?: string | null;
      readonly message?: string;
      readonly provider?: string;
      readonly connected?: boolean;
    };

export type LogoutProviderResult =
  | ProviderAuthInfo[]
  | ProviderAuthInfo
  | { readonly ok: boolean };

export interface PickedAttachment {
  readonly id?: string;
  readonly path: string;
  readonly name: string;
  readonly kind?: "image" | "file";
  readonly sizeBytes?: number;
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
  readonly source?: "builtin" | "user" | "project" | string;
  readonly removable?: boolean;
  readonly usageCount?: number;
  readonly lastUsedAt?: string | null;
}

export type SkillCatalogSourceId =
  | "k-dense-scientific"
  | "anthropic-life-sciences"
  | "anthropic-skills"
  | "openai-skills"
  | "pi-packages"
  | "tooluniverse-skills"
  | "deepmind-science-skills"
  | "anthropic-knowledge-work"
  | "posit-skills"
  | "skills-sh"
  | "custom"
  | (string & {});

export interface SkillCatalogSourceInfo {
  readonly id: SkillCatalogSourceId;
  readonly label: string;
  readonly repo: string;
  readonly description: string;
  readonly license: string;
  readonly kind: "agentskills" | "claude-marketplace" | "pi-packages" | (string & {});
  readonly homepage: string;
}

export interface RemoteSkillCatalogItem {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly sourceId: string;
  readonly sourceRepo: string;
  readonly subdirPath: string;
  readonly ref: string;
  readonly commitSha?: string | null;
  readonly license: string;
  readonly tags: readonly string[];
  readonly hasScripts: boolean;
  readonly installed: boolean;
  readonly installedScope?: "global" | "project" | null;
  readonly homepageUrl: string;
  readonly installSpec: string;
}

export interface SkillCatalogBrowseParams {
  readonly source?: string;
  readonly query?: string;
  readonly refresh?: boolean;
}

export interface SkillCatalogBrowseResult {
  readonly sources: readonly SkillCatalogSourceInfo[];
  readonly activeSource: string;
  readonly items: readonly RemoteSkillCatalogItem[];
  readonly totalCount: number;
  readonly cached: boolean;
  readonly warning?: string | null;
}

export interface InstallSkillInput {
  readonly source: string;
  readonly slug?: string;
  readonly scope?: "global" | "project";
  readonly projectCwd?: string;
  readonly previewOnly?: boolean;
  readonly overwrite?: boolean;
}

export interface InstallSkillScriptFile {
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly previewLines: readonly string[];
}

export interface InstallSkillFinding {
  readonly severity: "block" | "warn";
  readonly code: string;
  readonly file: string;
  readonly message: string;
}

export interface InstallSkillResult {
  readonly ok: boolean;
  readonly previewOnly: boolean;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly sourceRepo?: string | null;
  readonly commitSha?: string | null;
  readonly license: string;
  readonly scope: "global" | "project";
  readonly targetPath: string;
  readonly fileCount: number;
  readonly totalBytes: number;
  readonly hasScripts: boolean;
  readonly requiresScriptApproval: true;
  readonly scriptsReview: readonly InstallSkillScriptFile[];
  readonly securityFindings: readonly InstallSkillFinding[];
  readonly skippedUnsupported: readonly string[];
  readonly blocked: boolean;
  readonly installedSkill?: SkillCatalogEntry | null;
}

export interface RemoveSkillInput {
  readonly id: string;
}

export interface RemoveSkillResult {
  readonly ok: true;
  readonly removedId: string;
}

export type UsageCategory = "skills" | "mcp" | "connectors" | "plugins" | "tools" | "ui";

export interface UsageDailyPoint {
  readonly date: string;
  readonly total: number;
  readonly skills: number;
  readonly mcp: number;
  readonly connectors: number;
  readonly plugins: number;
  readonly tools: number;
  readonly ui: number;
  readonly tokens: number;
  readonly requests: number;
  readonly costUsd: number;
}

export interface UsageModelItem {
  readonly key: string;
  readonly requests: number;
  readonly totalTokens: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly costUsd: number;
  readonly lastUsedAt: string;
}

export interface UsageTokenTotals {
  readonly totalTokens: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly requests: number;
  readonly costUsd: number;
}

export interface UsageCounterItem {
  readonly key: string;
  readonly count: number;
  readonly lastUsedAt: string;
}

export interface UsageRecommendation {
  readonly kind: "promote" | "retire_candidate";
  readonly category: UsageCategory;
  readonly key: string;
  readonly count: number;
  readonly reason: string;
}

export interface UsageStatsReport {
  readonly version: 1;
  readonly updatedAt: string | null;
  readonly totals: {
    readonly all: number;
    readonly skills: number;
    readonly mcp: number;
    readonly connectors: number;
    readonly plugins: number;
    readonly tools: number;
    readonly ui: number;
  };
  readonly tokenTotals: UsageTokenTotals;
  readonly heatmap: readonly UsageDailyPoint[];
  readonly skills: readonly UsageCounterItem[];
  readonly mcp: readonly UsageCounterItem[];
  readonly connectors: readonly UsageCounterItem[];
  readonly plugins: readonly UsageCounterItem[];
  readonly tools: readonly UsageCounterItem[];
  readonly ui: readonly UsageCounterItem[];
  readonly models: readonly UsageModelItem[];
  readonly recommendations: readonly UsageRecommendation[];
}

export interface RecordUsageEventInput {
  readonly category: UsageCategory;
  readonly key: string;
}

export interface RecordUsageEventResult {
  readonly ok: true;
  readonly category: UsageCategory;
  readonly key: string;
  readonly count: number;
  readonly lastUsedAt: string;
}

export interface ResetUsageStatsInput {
  readonly category?: UsageCategory | "all";
}

export interface IntegrationToggleEntry {
  readonly id: string;
  readonly kind: "mcp" | "acp";
  readonly name: string;
  readonly detail: string;
  readonly enabled: boolean;
  readonly binaryPath?: string;
  readonly version?: string;
  readonly fullPermission?: boolean;
  readonly fullPermissions?: boolean;
  readonly toolRouting?: boolean;
  readonly available?: boolean;
  readonly routeCapabilities?: readonly string[];
  readonly transport?: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface AddMcpServerInput {
  readonly name: string;
  readonly transport: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface UpdateMcpServerPatch {
  readonly transport?: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
  readonly enabled?: boolean;
}

export type ConnectorCatalogSourceId =
  | "curated-research"
  | "biocontext-registry"
  | "official-mcp-registry"
  | "github-mcp-registry"
  | (string & {});

export type ConnectorCatalogTransport = "streamable-http" | "stdio";

export type ConnectorCatalogAuthKind =
  | "none"
  | "oauth"
  | "api-key"
  | "local-runtime";

export type ConnectorCatalogAccessMode = "read-only" | "read-write";

export type ConnectorCatalogExposure = "deferred" | "codemode";

export interface ConnectorCatalogSourceInfo {
  readonly id: ConnectorCatalogSourceId;
  readonly label: string;
  readonly description: string;
  readonly homepage: string;
  readonly license?: string;
}

export interface ConnectorEnvHint {
  readonly key: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly secret?: boolean;
  readonly placeholder?: string;
  readonly description?: string;
}

export interface ConnectorCatalogItem {
  readonly id: string;
  readonly serverName?: string;
  readonly name: string;
  readonly description: string;
  readonly sourceId: ConnectorCatalogSourceId;
  readonly category?: string;
  readonly transport: ConnectorCatalogTransport;
  readonly authKind: ConnectorCatalogAuthKind;
  readonly readOnly?: boolean;
  readonly accessMode?: ConnectorCatalogAccessMode;
  readonly defaultExposure: ConnectorCatalogExposure;
  readonly license: string;
  readonly runtimeNote?: string | null;
  readonly homepage?: string;
  readonly homepageUrl?: string;
  readonly url?: string | null;
  readonly urlEditable?: boolean;
  readonly urlPlaceholder?: string;
  readonly command?: string | null;
  readonly args?: readonly string[];
  readonly envHints?: readonly (ConnectorEnvHint | string)[];
  readonly connectorId?: string;
  readonly tags?: readonly string[];
  readonly toolCountHint?: string;
  readonly installed: boolean;
  readonly installedServerName?: string | null;
}

export interface ConnectorCatalogBrowseParams {
  readonly source?: ConnectorCatalogSourceId;
  readonly query?: string;
  readonly refresh?: boolean;
}

export interface ConnectorCatalogBrowseResult {
  readonly sources: readonly ConnectorCatalogSourceInfo[];
  readonly activeSource: ConnectorCatalogSourceId;
  readonly items: readonly ConnectorCatalogItem[];
  readonly totalCount: number;
  readonly cached: boolean;
  readonly warning?: string | null;
}

export interface InstallCatalogConnectorInput {
  readonly id: string;
  readonly name: string;
  readonly transport: ConnectorCatalogTransport;
  readonly exposure?: ConnectorCatalogExposure;
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly env?: Readonly<Record<string, string>>;
}

export interface InstallCatalogConnectorResult {
  readonly ok: true;
  readonly serverName: string;
  readonly exposure: ConnectorCatalogExposure;
  readonly entry?: IntegrationToggleEntry;
  readonly connectorId?: string;
  readonly authKind?: ConnectorCatalogAuthKind;
  readonly integration?: IntegrationToggleEntry;
}

export type LocalLayaInstallState =
  | "not_installed"
  | "not-installed"
  | "downloading"
  | "installing"
  | "ready"
  | "ready-idle"
  | "running"
  | "error";

export interface LocalLayaInstallProgress {
  readonly stage?: string;
  readonly downloadedBytes?: number;
  readonly totalBytes?: number;
  readonly file?: string;
}

export interface LocalLayaStatusView {
  readonly installed: boolean;
  readonly state: LocalLayaInstallState;
  readonly runtimeReady?: boolean;
  readonly platformSupported?: boolean;
  readonly modelId?: string | null;
  readonly modelSource?: string | null;
  readonly modelDir?: string | null;
  readonly diskBytes?: number;
  readonly dir?: string;
  readonly repoId?: string;
  readonly fileName?: string;
  readonly percent?: number;
  readonly downloadedBytes?: number;
  readonly totalBytes?: number;
  readonly progress?: LocalLayaInstallProgress;
  readonly error?: string;
}

export interface FastBrainStatus {
  installed: boolean;
  mode: "local" | "jev" | null;
  keySet: boolean;
  model?: string;
  availableModels?: string[];
  latencyMs?: number;
  localLaya?: LocalLayaStatusView;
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
  webdavUsername?: string;
  webdavPasswordSet?: boolean;
  webdavEnabled?: boolean;
}

export interface MobileDeviceInfo {
  readonly id: string;
  readonly name: string;
  readonly lastSeenAt?: string | number;
  readonly online: boolean;
}

export interface MobileLinkStatus {
  enabled: boolean;
  connectedDevices: number;
  accessMode: MobileAccessMode;
  gatewayOrigin?: string;
  pairingCode?: string;
  pairingUrl?: string;
  devices?: MobileDeviceInfo[];
}

export interface WebdavCredentialsInput {
  readonly url: string;
  readonly username: string;
  readonly password?: string;
  readonly enabled: boolean;
}

export interface WebdavCredentialsResult {
  readonly ok: boolean;
  readonly url: string;
  readonly username: string;
  readonly passwordSet?: boolean;
  readonly enabled: boolean;
  readonly message?: string;
}

export interface WebdavTestResult {
  readonly ok: boolean;
  readonly latencyMs?: number;
  readonly message: string;
}

export interface WebdavSyncResult {
  readonly ok: boolean;
  readonly uploaded?: number;
  readonly downloaded?: number;
  readonly message?: string;
  readonly detail?: string;
  readonly syncedAt?: string;
}

export type DroneEvent =
  | { type: "stream_delta"; sessionId: string; messageId: string; delta: string; done?: boolean; readonly todos?: readonly SessionTodoItem[] }
  | { type: "tool_stage"; messageId?: string; steps?: readonly ProcessTraceStep[]; handoff?: SubagentHandoffSnapshot; sessionId: string; stage: string; phase: "running" | "done" | "error"; progress?: number }
  | { type: "ask_request"; request: AskRequest }
  | { type: "ask_resolved"; sessionId: string; requestId: string }
  | { type: "permission_request"; request: PermissionRequest }
  | { type: "permission_resolved"; requestId: string; decision: PermissionDecision }
  | { type: "job_updated"; job: ComputeJob }
  | { type: "connection_state"; state: ConnectionState; detail?: string }
  | { type: "access_mode"; mode: MobileAccessMode }
  | {
      type: "local_laya_progress";
      state?: LocalLayaInstallState;
      fileName?: string;
      percent?: number;
      downloadedBytes?: number;
      totalBytes?: number;
      message?: string;
      error?: string;
      status?: LocalLayaStatusView;
    };

export interface DroneClient {
  readonly driverKind: DriverKind;
  connect(): Promise<void>;
  disconnect(): void;

  readonly sessions: {
    list(): Promise<SessionSummary[]>;
    get(sessionId: string): Promise<SessionDetail>;
    create(input: { cwd: string; title?: string; botId?: InsectId; modelRef?: string; thinkingLevel?: string }): Promise<SessionSummary>;
    reselectWorkspace?(sessionId: string): Promise<boolean>;
    send(sessionId: string, text: string, attachments?: readonly string[], config?: { thinkingLevel?: string; modelRef?: string; [key: string]: unknown }): Promise<{ messageId: string }>;
    abort(sessionId: string): Promise<void>;
    respondAsk(requestId: string, answers: Record<string, string | string[]>): Promise<void>;
    archive(sessionId: string): Promise<void>;
    rename?(sessionId: string, title: string): Promise<{ sessionId: string; title: string }>;
    delete?(sessionId: string): Promise<{ deleted: boolean; sessionId: string }>;
    moveToProject?(sessionId: string, targetCwd: string): Promise<{ sessionId: string; cwd: string }>;
    contextUsage(sessionId: string): Promise<ContextUsageSnapshot>;
    listSlashCommands?(sessionId?: string, cwd?: string): Promise<SlashCommandInfo[]>;
    sendToChild(childSessionId: string, text: string, parentSessionId?: string): Promise<{ messageId: string }>;
    getChild(childSessionId: string): Promise<SubagentHandoffSnapshot | null>;
  };

  readonly workspace: {
    pickProjectFolder?(): Promise<string | null>;
    pickLiterature?(folder: boolean): Promise<string[]>;
    pickAttachment?(preselectedPath?: string): Promise<PickedAttachment | null>;
    validateAttachments?(paths: readonly string[]): Promise<void>;
    listFiles(cwd: string, subPath?: string): Promise<WorkspaceEntry[]>;
    readFile(path: string): Promise<string>;
    writeFile(path: string, content: string): Promise<void>;
    diff(path: string, nextContent: string): Promise<FileDiffPreview>;
  };

  readonly knowledge: {
    tree(options?: { includeHidden?: boolean }): Promise<KnowledgeNode[]>;
    read(path: string): Promise<KnowledgeDocument>;
    search(query: string): Promise<KnowledgeDocument[]>;
    applyPatch(
      path: string,
      nextContent: string,
      options?: { expectedUpdatedAt?: string },
    ): Promise<FileDiffPreview>;
    createNote(input: {
      path: string;
      title: string;
      content: string;
      tags?: readonly string[];
    }): Promise<KnowledgeDocument>;
    renameNote?(oldRelPath: string, newRelPath: string): Promise<KnowledgeDocument | KnowledgeNode>;
    deleteNote?(relPath: string): Promise<{ deleted: true; path: string } | void>;
    relations?(relPath: string): Promise<{
      path?: string;
      backlinks: readonly KnowledgeRelationItem[];
      related: readonly KnowledgeRelationItem[];
    }>;
    pickVaultFolder?(): Promise<string | null>;
    listVaults(): Promise<KnowledgeVaultInfo[]>;
    bindVault(input: { name: string; path: string }): Promise<KnowledgeVaultInfo>;
    runTidy(
      vaultPath?: string,
      options?: { mode?: "auto-fix" | "check-only" },
    ): Promise<KnowledgeTidyReport>;
    listProposals(projectCwd?: string): Promise<KnowledgeProposal[]>;
    previewProposal(id: string, projectCwd?: string): Promise<KnowledgeProposalPreview>;
    resolveProposal(
      id: string,
      decision: "accept" | "reject",
      options?: ResolveKnowledgeProposalOptions,
    ): Promise<KnowledgeProposalResolution>;
  };

  readonly literature: {
    search(query: string): Promise<LiteratureRecord[]>;
    list(): Promise<LiteratureRecord[]>;
    inspect(id: string): Promise<LiteratureRecord>;
    previewUrl(id: string, page?: number): Promise<string>;
    previewPage?(id: string, page: number): Promise<{ html: string; pages: number; pageCount?: number; page?: number; text?: string }>;
    importPaths?(input: { paths: string[]; category?: string }): Promise<LiteratureRecord[]>;
    importRecord(input: { queryOrDoi: string; category?: string }): Promise<LiteratureRecord>;
    translateSelection(
      text: string,
      targetLang: "zh" | "en",
    ): Promise<LiteratureTranslateResult>;
    askAboutPaper(
      paperId: string,
      question: string,
      options?: LiteratureAskOptions,
    ): Promise<LiteratureAskResult>;
    outline?(id: string): Promise<LiteratureOutlineItem[]>;
    searchInPaper?(id: string, query: string): Promise<LiteratureSearchHit[]>;
    update?(id: string, patch: LiteratureUpdatePatch): Promise<LiteratureRecord>;
    remove?(id: string): Promise<{ deleted?: boolean } | void>;
    reverify?(id: string, options?: { applySuggested?: boolean }): Promise<LiteratureRecord>;
    generateSummary?(id: string): Promise<LiteratureRecord>;
    saveExcerptToVault?(
      id: string,
      payload: LiteratureSaveExcerptPayload,
    ): Promise<LiteratureSaveExcerptResult>;
    listAnnotations?(paperId: string): Promise<LiteratureAnnotation[]>;
    saveAnnotation?(
      paperId: string,
      input: SaveLiteratureAnnotationInput,
    ): Promise<LiteratureAnnotation>;
    deleteAnnotation?(paperId: string, annotationId: string): Promise<{ deleted?: boolean } | void>;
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
      cwd?: string;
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
    updateHost?(
      id: string,
      patch: { label?: string; address?: string; scheduler?: "slurm" | "ssh" },
    ): Promise<ComputeHost>;
    deleteHost?(id: string): Promise<void>;
    testHost(id: string, fingerprint?: string): Promise<{ ok: boolean; latencyMs: number; message: string; direct?: boolean; fingerprint?: string; address?: string; changed?: boolean }>;
    prepareDirect(id: string, input: DirectInput): Promise<DirectReview>;
    reviewDirect(id: string, allow: boolean): Promise<ComputeJob | void>;
    getJobResult(id: string): Promise<string>;
    listJobs(): Promise<ComputeJob[]>;
    cancelJob(id: string): Promise<ComputeJob>;
    getJobPage?(id: string, cursor?: string): Promise<{ text: string; cursor?: string }>;
    getJobLog(id: string): Promise<string>;
    listSchedules(): Promise<ScheduleEntry[]>;
    createSchedule(input: {
      botId: InsectId;
      title: string;
      task?: string;
      rhythm: string;
    }): Promise<ScheduleEntry>;
    updateSchedule(
      id: string,
      patch: { enabled?: boolean; rhythm?: string; title?: string; task?: string },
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
    remove(id: string, projectCwd?: string): Promise<void>;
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
    setFastBrainModel?(model: string): Promise<FastBrainStatus>;
    testFastBrain?(): Promise<{ ok: boolean; latencyMs: number; message?: string; detail?: string; model?: string }>;
    getLocalLayaStatus?(): Promise<LocalLayaStatusView>;
    installLocalLaya?(): Promise<LocalLayaStatusView>;
    cancelLocalLayaInstall?(): Promise<LocalLayaStatusView>;
    uninstallLocalLaya?(): Promise<LocalLayaStatusView>;
    importLocalLayaDir?(dir?: string): Promise<LocalLayaStatusView>;
    get(): Promise<DroneSettingsSnapshot>;
    patch(patch: Partial<DroneSettingsSnapshot>): Promise<DroneSettingsSnapshot>;
    // Optional host capabilities. Credential entry stays in the host's authorization window.
    authorizeProvider?(provider: string, kind?: ProviderAuthInfo["authKind"]): Promise<AuthorizeProviderResult>;
    logoutProvider?(provider: string): Promise<LogoutProviderResult>;
    configureModel?(ref: string, patch: { contextWindow?: number; supportsVision?: boolean }): Promise<ModelInfo[]>;
    setExtensionEnabled?(id: string, enabled: boolean): Promise<void>;
    pickExtensionFolder?(): Promise<string | null>;
    addMcpServer?(input?: AddMcpServerInput): Promise<IntegrationToggleEntry>;
    updateMcpServer?(name: string, patch: UpdateMcpServerPatch): Promise<IntegrationToggleEntry>;
    removeMcpServer?(id: string): Promise<void>;
    listMcpTools?(id: string): Promise<{ name: string; exposure: string }[]>;
    listConnectors?(): Promise<{ id: string; name: string; connected: boolean }[]>;
    authorizeConnector?(id: string): Promise<void>;
    browseConnectorCatalog?(params?: ConnectorCatalogBrowseParams): Promise<ConnectorCatalogBrowseResult>;
    installCatalogConnector?(params: InstallCatalogConnectorInput): Promise<InstallCatalogConnectorResult>;
    listModels(): Promise<ModelInfo[]>;
    listProviders(): Promise<ProviderAuthInfo[]>;
    toggleModelEnabled(modelId: string, enabled: boolean): Promise<ModelInfo[]>;
    syncUpstreamModels(
      provider: string,
    ): Promise<{ added: number; total: number; models: ModelInfo[] }>;
    listSkills(): Promise<SkillCatalogEntry[]>;
    updateSkill(id: string): Promise<SkillCatalogEntry>;
    browseSkillCatalog?(params?: SkillCatalogBrowseParams): Promise<SkillCatalogBrowseResult>;
    installSkill?(params: InstallSkillInput): Promise<InstallSkillResult>;
    removeSkill?(params: RemoveSkillInput): Promise<RemoveSkillResult>;
    listIntegrations(): Promise<IntegrationToggleEntry[]>;
    toggleIntegration(id: string, enabled: boolean): Promise<IntegrationToggleEntry>;
    updateBuiltinExtension(name: string): Promise<BuiltinExtensionInfo & { updated?: boolean; upToDate?: boolean; message?: string }>;
    testProvider(provider: string): Promise<{ ok: boolean; latencyMs: number; message: string }>;
    mobileLinkStatus(): Promise<MobileLinkStatus>;
    setMobileLinkPrefs?(patch: { enabled?: boolean; accessMode?: MobileAccessMode }): Promise<MobileLinkStatus>;
    rotateMobilePairing?(): Promise<MobileLinkStatus>;
    revokeMobileDevice?(deviceId: string): Promise<MobileLinkStatus>;
    saveWebdavCredentials?(input: WebdavCredentialsInput): Promise<WebdavCredentialsResult>;
    testWebdav?(): Promise<WebdavTestResult>;
    syncWebdavNow?(): Promise<WebdavSyncResult>;
    getUsageStats?(): Promise<UsageStatsReport>;
    recordUsageEvent?(input: RecordUsageEventInput): Promise<RecordUsageEventResult>;
    resetUsageStats?(input?: ResetUsageStatsInput): Promise<UsageStatsReport>;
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
