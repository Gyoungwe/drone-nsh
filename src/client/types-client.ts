import type { DroneCommentsClient, MemoryProposalListFilter, RecentAcceptedMemory, RecentAcceptedMemoryFilter, SessionSendConfig } from "./types-client-comments";
export type * from "./types-client-comments";
import type { DroneSlidesClient } from "./slides-client";
export type { DroneSlidesClient };
import type { McpAppsClient } from "./mcp-apps-client";
import type { DronePluginsClient } from "./plugins-client";
export type { DronePluginsClient };
import type { ResearchLedgerRpcApi } from "./research-ledger-client";
export type { ResearchLedgerRpcApi };
import type { DroneRsiClient, DroneScheduleTemplatesClient } from "./rust-pipe-rsi";
import type { DroneUpdatesClient } from "./rust-pipe-updates";
export type { DroneUpdatesClient };
import type { InsectId } from "../theme";
import type {
  ApproveActionInput, AskRequest, BotSquadronMember, ContextUsageSnapshot, DriverKind, FileDiffPreview,
  InstitutionLoginStatus, KnowledgeDocument, KnowledgeNode, KnowledgeTidyReport, KnowledgeVaultInfo,
  LiteratureRecord, MobileAccessMode, ProjectGoal, ProjectSpace,
  SessionDetail, SessionSummary, SlashCommandInfo, SubagentHandoffSnapshot, WorkspaceEntry,
} from "./session-types";
import type {
  AcpDetectedMeta, AccountQuotaSnapshot, AuthorizeConnectorInput, AuthorizeConnectorResult,
  AuthorizeProviderOptions, CancelAuthorizeResult, ComputeHost, DiscoveredExtensionEntry, DroneSettingsSnapshot,
  FastBrainCorpusClearResult, RespondAuthPromptInput, RespondAuthPromptResult,
  FastBrainCorpusExportMode, FastBrainCorpusExportResult, FastBrainPatchInput,
  InstallCatalogConnectorInput, InstallSkillInput, KnowledgeProposal,
  LocalEmbedStatusSnapshot, LocalEmbedUnloadResult,
  KnowledgeProposalPreview, KnowledgeProposalResolution, LiteratureAnnotation, LiteratureAskOptions,
  CreateLiteratureAnnotationInput, LiteratureDeleteAnnotationResult, LiteratureExportAnnotationsOptions,
  LiteratureOutlineItem, LiteraturePageMetricsResult, LiteratureSearchHit, LiteratureUpdatePatch,
  UpdateLiteratureAnnotationPatch, McpConfigScope, McpExposure,
  McpIntegrationScopeMeta, McpReloadFailure, McpReloadReceipt, McpSecretFieldSummary, McpServerInput,
  McpServerMutationResult, McpServerRefreshWithReloadResult, McpServerView, McpStatusSnapshot,
  MemoryGroomApplyInput, MemoryGroomApplyResult, MemoryGroomPreviewInput, MemoryGroomPreviewResult,
  MemoryItem, MemoryProposal, MobileLinkStatus, RecordUsageEventResult, RemoveMcpServerInput,
  RemoveMcpServerResult, RemoveSkillInput, RemoveSkillRepoInput, RemoveSkillRepoResult, RemoveSkillResult,
  RemoveSkillScopedInput, ResolveKnowledgeProposalOptions, ResolveProposalOptions, SessionLoadedResources,
  UsageStatsQuery, UsageStatsReport, WorkspaceSearchFileEntry,
} from "./protocol.generated";
export type {
  AuthorizeConnectorInput, AuthorizeConnectorResult, McpConfigScope, McpExposure, McpReloadFailure,
  McpReloadReceipt, McpSecretFieldSummary, McpServerInput, McpServerMutationResult,
  McpServerRefreshWithReloadResult, McpServerView, RemoveMcpServerInput, RemoveMcpServerResult,
  RemoveSkillRepoInput, RemoveSkillRepoResult, RemoveSkillScopedInput,
};
import type { DroneCatalogUpdatesSettingsApi } from "./catalog-updates-client";
import type { LocalEmbedActionOptions } from "./local-embed-client";
import type { DroneComputerUseSettingsApi } from "./computer-use-client";
import type { AddComputeHostInput, ComputeRemoteRpcApi, SetProjectRemoteBindingInput, UpdateComputeHostPatch } from "./remote-workspace-client";
import type {
  AddMcpServerInput, LocalLayaStatusView, LocalLayaUpdateCheckResult, McpToolInfo,
  OpsClearFinishedJobsResult, OpsDeleteJobResult, SkillRepoUpdateCheckResult, SkillRepoUpdateResult,
  SkillTranslateInput, UpdateMcpServerPatch,
} from "./types-v0403";
import type { CleanupIdleCapabilityInput, CleanupIdleCapabilityResult } from "./types-wave-c3";
import type {
  AuthorizeProviderResult, BuiltinExtensionInfo, ComputeJob, ConnectorCatalogBrowseParams,
  ConnectorCatalogBrowseResult, DirectInput, DirectReview, DroneEvent, FastBrainStatus,
  InstallCatalogConnectorResult, InstallSkillResult, IntegrationToggleEntry, KnowledgeRelationItem,
  LiteratureAskResult, LiteratureSaveExcerptPayload, LiteratureSaveExcerptResult, LiteratureTranslateResult,
  LocalExtensionEntry, LogoutProviderResult, ModelInfo, PickedAttachment, ProviderAuthInfo,
  RecordUsageEventInput, ResetUsageStatsInput, SaveLiteratureAnnotationInput, ScheduleEntry,
  SkillCatalogBrowseParams, SkillCatalogBrowseResult, SkillCatalogEntry, SkillTranslateResult, StatusBarItem, WebdavCredentialsInput,
  WebdavCredentialsResult, WebdavSyncResult, WebdavTestResult,
} from "./types";

/** `settings.listExtensions(cwd?)`; `discovered` is absent on hosts older than the Pi resource-truth round. */
export interface ExtensionListSnapshot {
  readonly builtin: BuiltinExtensionInfo[];
  readonly local: LocalExtensionEntry[];
  readonly discovered?: DiscoveredExtensionEntry[];
}

/** Scope + secret-summary metadata a project-aware host adds to MCP / ACP integration rows. */
export type IntegrationScopeMeta = Partial<McpIntegrationScopeMeta> &
  Partial<AcpDetectedMeta> &
  Pick<McpServerView, "headers" | "envKeys" | "cwd" | "timeout" | "description">;

export type ScopedIntegrationEntry = IntegrationToggleEntry & IntegrationScopeMeta;
export interface McpServerScopedExtras {
  readonly headers?: Readonly<Record<string, string | null>>;
  readonly cwd?: string | null;
  readonly stdioCwd?: string | null;
  readonly timeout?: number | null;
  readonly description?: string | null;
  readonly exposure?: McpExposure;
  readonly enabled?: boolean;
  readonly scope?: McpConfigScope;
  readonly projectCwd?: string;
}

export type AddMcpServerScopedInput = AddMcpServerInput & McpServerScopedExtras;
export type UpdateMcpServerScopedPatch = UpdateMcpServerPatch & McpServerScopedExtras;
export type ScopedMcpMutationResult = ScopedIntegrationEntry & { readonly reload?: McpReloadReceipt };

export interface SessionsListFilter {
  readonly cwd?: string;
  readonly includeArchived?: boolean;
}

export interface OpsProjectFilter {
  readonly projectDir?: string;
}

export interface OpsListJobsFilter {
  readonly projectDir?: string;
  readonly sessionId?: string;
  readonly hostId?: string;
  readonly includeGlobal?: boolean;
}

export interface OpsJobLogOptions {
  readonly projectDir?: string;
}

export interface OpsReviewDirectOptions {
  readonly sessionId?: string;
  readonly projectDir?: string;
}

export interface DroneClient {
  readonly driverKind: DriverKind;
  connect(): Promise<void>;
  disconnect(): void;

  readonly sessions: {
    list(filter?: SessionsListFilter): Promise<SessionSummary[]>;
    get(sessionId: string): Promise<SessionDetail>;
    create(input: { cwd: string; title?: string; botId?: InsectId; modelRef?: string; thinkingLevel?: string }): Promise<SessionSummary>;
    reselectWorkspace?(sessionId: string): Promise<boolean>;
    send(sessionId: string, text: string, attachments?: readonly string[], config?: SessionSendConfig): Promise<{ messageId: string }>;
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
    /** Context files / SYSTEM / APPEND_SYSTEM the session really loaded (absent on older hosts). */
    loadedResources?(sessionId: string): Promise<SessionLoadedResources>;
  };

  readonly workspace: {
    pickProjectFolder?(): Promise<string | null>;
    pickLiterature?(folder: boolean): Promise<string[]>;
    pickAttachment?(preselectedPath?: string): Promise<PickedAttachment | null>;
    validateAttachments?(paths: readonly string[]): Promise<void>;
    listFiles(cwd: string, subPath?: string): Promise<WorkspaceEntry[]>;
    searchFiles?(cwd: string, query: string, limit?: number): Promise<WorkspaceSearchFileEntry[]>;
    readFile(path: string): Promise<string>;
    readImageThumbnail?(
      input: import("./protocol.generated").WorkspaceReadImageThumbnailInput | string,
      cwd?: string,
    ): Promise<import("./protocol.generated").WorkspaceImageThumbnail>;
    readAttachmentThumbnail?(
      input: import("./protocol.generated").WorkspaceReadAttachmentThumbnailInput,
    ): Promise<import("./protocol.generated").WorkspaceReadAttachmentThumbnailResult>;
    revealInFolder?(
      input: import("./protocol.generated").WorkspacePathInput | string,
      cwd?: string,
    ): Promise<import("./protocol.generated").WorkspaceRevealResult>;
    copyImage?(
      input: import("./protocol.generated").WorkspacePathInput | string,
      cwd?: string,
    ): Promise<import("./protocol.generated").WorkspaceCopyImageResult>;
    writeFile(path: string, content: string): Promise<void>;
    diff(path: string, nextContent: string): Promise<FileDiffPreview>;
  };

  readonly knowledge: {
    tree(options?: { includeHidden?: boolean }): Promise<KnowledgeNode[]>;
    read(path: string): Promise<KnowledgeDocument>;
    search(query: string): Promise<KnowledgeDocument[]>;
    applyPatch(path: string, nextContent: string, options?: { expectedUpdatedAt?: string }): Promise<FileDiffPreview>;
    createNote(input: { path: string; title: string; content: string; tags?: readonly string[] }): Promise<KnowledgeDocument>;
    renameNote?(oldRelPath: string, newRelPath: string): Promise<KnowledgeDocument | KnowledgeNode>;
    deleteNote?(relPath: string): Promise<{ deleted: true; path: string } | void>;
    relations?(relPath: string): Promise<{ path?: string; backlinks: readonly KnowledgeRelationItem[]; related: readonly KnowledgeRelationItem[] }>;
    pickVaultFolder?(): Promise<string | null>;
    listVaults(): Promise<KnowledgeVaultInfo[]>;
    bindVault(input: { name: string; path: string }): Promise<KnowledgeVaultInfo>;
    runTidy(vaultPath?: string, options?: { mode?: "auto-fix" | "check-only" }): Promise<KnowledgeTidyReport>;
    listProposals(projectCwd?: string): Promise<KnowledgeProposal[]>;
    previewProposal(id: string, projectCwd?: string): Promise<KnowledgeProposalPreview>;
    resolveProposal(id: string, decision: "accept" | "reject", options?: ResolveKnowledgeProposalOptions): Promise<KnowledgeProposalResolution>;
  };

  readonly literature: {
    search(query: string): Promise<LiteratureRecord[]>;
    list(): Promise<LiteratureRecord[]>;
    inspect(id: string): Promise<LiteratureRecord>;
    previewUrl(id: string, page?: number): Promise<string>;
    previewPage?(id: string, page: number): Promise<{ html: string; pages: number; pageCount?: number; page?: number; text?: string; blocks?: readonly { readonly id?: string; readonly kind: "heading" | "subheading" | "paragraph" | "code" | "list" | "caption" | "figure"; readonly level?: number; readonly text?: string; readonly items?: readonly string[]; readonly src?: string; readonly imageUrl?: string; readonly width?: number; readonly height?: number; readonly caption?: string; readonly label?: string }[]; figures?: readonly { readonly id?: string; readonly src: string; readonly caption?: string; readonly label?: string }[] }>;
    pageMetrics?(paperId: string): Promise<LiteraturePageMetricsResult>;
    importPaths?(input: { paths: string[]; category?: string }): Promise<LiteratureRecord[]>;
    importRecord(input: { queryOrDoi: string; category?: string }): Promise<LiteratureRecord>;
    translateSelection(text: string, targetLang: "zh" | "en"): Promise<LiteratureTranslateResult>;
    askAboutPaper(paperId: string, question: string, options?: LiteratureAskOptions): Promise<LiteratureAskResult>;
    outline?(id: string): Promise<LiteratureOutlineItem[]>;
    searchInPaper?(id: string, query: string): Promise<LiteratureSearchHit[]>;
    update?(id: string, patch: LiteratureUpdatePatch): Promise<LiteratureRecord>;
    remove?(id: string): Promise<{ deleted?: boolean } | void>;
    reverify?(id: string, options?: { applySuggested?: boolean }): Promise<LiteratureRecord>;
    generateSummary?(id: string): Promise<LiteratureRecord>;
    saveExcerptToVault?(id: string, payload: LiteratureSaveExcerptPayload): Promise<LiteratureSaveExcerptResult>;
    annotations?: {
      list(paperId: string): Promise<LiteratureAnnotation[]>;
      create(paperId: string, input: CreateLiteratureAnnotationInput): Promise<LiteratureAnnotation>;
      update(paperId: string, annotationId: string, patch: UpdateLiteratureAnnotationPatch): Promise<LiteratureAnnotation>;
      delete(paperId: string, annotationId: string): Promise<LiteratureDeleteAnnotationResult>;
      exportToVault(paperId: string, options?: LiteratureExportAnnotationsOptions): Promise<LiteratureSaveExcerptResult>;
    };
    listAnnotations?(paperId: string): Promise<LiteratureAnnotation[]>;
    saveAnnotation?(paperId: string, input: SaveLiteratureAnnotationInput): Promise<LiteratureAnnotation>;
    deleteAnnotation?(paperId: string, annotationId: string): Promise<{ deleted?: boolean } | void>;
    institutionStatus(): Promise<InstitutionLoginStatus>;
    toggleInstitutionLogin(institution?: string): Promise<InstitutionLoginStatus>;
  };

  readonly ops: {
    listBots(filter?: OpsProjectFilter): Promise<BotSquadronMember[]>;
    setBotModel?(botId: InsectId, providerAndId: string | null): Promise<void>;
    setBotAvatar?(botId: InsectId, avatar: InsectId | null): Promise<BotSquadronMember>;
    updateBotDoc(botId: InsectId, docKind: "soul" | "memory", content: string): Promise<BotSquadronMember>;
    listProjects(): Promise<ProjectSpace[]>;
    createProject(input: { name: string; cwd?: string; trusted?: boolean; background?: string }): Promise<ProjectSpace>;
    updateProject(id: string, patch: { name?: string; cwd?: string; goals?: readonly ProjectGoal[]; trusted?: boolean; background?: string; archived?: boolean }): Promise<ProjectSpace>;
    archiveProject(id: string): Promise<void>;
    listHosts(): Promise<ComputeHost[]>;
    addHost(input: AddComputeHostInput): Promise<ComputeHost>;
    updateHost?(id: string, patch: UpdateComputeHostPatch): Promise<ComputeHost>;
    deleteHost?(id: string): Promise<void>;
    setProjectRemoteBinding?(projectId: string, binding: SetProjectRemoteBindingInput | null): Promise<ProjectSpace>;
    discoverLocalSsh?: ComputeRemoteRpcApi["discoverLocalSsh"];
    testHost(id: string, fingerprint?: string): Promise<{ ok: boolean; latencyMs: number; message: string; direct?: boolean; fingerprint?: string; address?: string; changed?: boolean }>;
    prepareDirect(id: string, input: DirectInput): Promise<DirectReview>;
    reviewDirect(id: string, allow: boolean, options?: OpsReviewDirectOptions): Promise<ComputeJob | void>;
    getJobResult(id: string, options?: OpsJobLogOptions): Promise<string>;
    listJobs(filter?: OpsListJobsFilter): Promise<ComputeJob[]>;
    cancelJob(id: string): Promise<ComputeJob>;
    deleteJob?(id: string): Promise<OpsDeleteJobResult>;
    clearFinishedJobs?(): Promise<OpsClearFinishedJobsResult>;
    getJobPage?(id: string, cursor?: string, options?: OpsJobLogOptions): Promise<{ text: string; cursor?: string }>;
    getJobLog(id: string, options?: OpsJobLogOptions): Promise<string>;
    listSchedules(filter?: OpsProjectFilter): Promise<ScheduleEntry[]>;
    createSchedule(input: { botId: InsectId | (string & {}); title: string; task?: string; rhythm: string }): Promise<ScheduleEntry>;
    updateSchedule(id: string, patch: { enabled?: boolean; rhythm?: string; title?: string; task?: string }): Promise<ScheduleEntry>;
    triggerScheduleNow(id: string): Promise<ScheduleEntry>;
    deleteSchedule(id: string): Promise<void>;
    listScheduleTemplates?: DroneScheduleTemplatesClient["listScheduleTemplates"];
    enableScheduleTemplate?: DroneScheduleTemplatesClient["enableScheduleTemplate"];
    approveAction(requestId: string, decision: ApproveActionInput): Promise<void>;
  };

  readonly memory?: {
    list(scope?: "project" | "global", projectCwd?: string): Promise<MemoryItem[]>;
    upsert(item: Omit<MemoryItem, "id" | "updatedAt"> & { id?: string }): Promise<MemoryItem>;
    remove(id: string, projectCwd?: string): Promise<void>;
    listProposals(filter?: MemoryProposalListFilter): Promise<MemoryProposal[]>;
    listRecentAccepted?(filter?: RecentAcceptedMemoryFilter): Promise<RecentAcceptedMemory[]>;
    resolveProposal(id: string, action: "accept_project" | "accept_global" | "dismiss", projectCwdOrOptions?: string | ResolveProposalOptions): Promise<MemoryItem | null>;
    groomPreview?(input?: MemoryGroomPreviewInput): Promise<MemoryGroomPreviewResult>;
    groomApply?(input: MemoryGroomApplyInput): Promise<MemoryGroomApplyResult>;
  };

  readonly extensions?: {
    listBuiltin(): Promise<BuiltinExtensionInfo[]>;
    listLocal(): Promise<LocalExtensionEntry[]>;
    addLocal(path: string): Promise<LocalExtensionEntry>;
    removeLocal(id: string): Promise<void>;
  };

  readonly statusBar?: {
    listItems(): Promise<StatusBarItem[]>;
    quota(force?: boolean): Promise<AccountQuotaSnapshot>;
  };

  readonly updates?: DroneUpdatesClient;

  readonly settings: Partial<DroneComputerUseSettingsApi> & Partial<DroneCatalogUpdatesSettingsApi> & {
    getFastBrain(): Promise<FastBrainStatus>;
    setFastBrainMode(mode: FastBrainStatus["mode"]): Promise<FastBrainStatus>;
    setFastBrainKey(key: string | null): Promise<FastBrainStatus>;
    setFastBrainModel?(model: string): Promise<FastBrainStatus>;
    setFastBrain?(patch: FastBrainPatchInput): Promise<FastBrainStatus>;
    exportFastBrainCorpus?(input?: { mode?: FastBrainCorpusExportMode }): Promise<FastBrainCorpusExportResult>;
    clearFastBrainCorpus?(): Promise<FastBrainCorpusClearResult>;
    testFastBrain?(): Promise<{ ok: boolean; latencyMs: number; message?: string; detail?: string; model?: string }>;
    getLocalLayaStatus?(): Promise<LocalLayaStatusView>;
    installLocalLaya?(): Promise<LocalLayaStatusView>;
    cancelLocalLayaInstall?(): Promise<LocalLayaStatusView>;
    uninstallLocalLaya?(): Promise<LocalLayaStatusView>;
    importLocalLayaDir?(dir?: string): Promise<LocalLayaStatusView>;
    checkLocalLayaUpdate?(): Promise<LocalLayaUpdateCheckResult>;
    updateLocalLaya?(): Promise<LocalLayaStatusView>;
    localEmbedStatus?(): Promise<LocalEmbedStatusSnapshot>;
    localEmbedInstall?(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
    localEmbedUpdate?(options?: LocalEmbedActionOptions): Promise<LocalEmbedStatusSnapshot>;
    localEmbedUnload?(): Promise<LocalEmbedUnloadResult>;
    get(): Promise<DroneSettingsSnapshot>;
    patch(patch: Partial<DroneSettingsSnapshot>): Promise<DroneSettingsSnapshot>;
    authorizeProvider?(
      provider: string,
      kind?: ProviderAuthInfo["authKind"],
      options?: AuthorizeProviderOptions,
    ): Promise<AuthorizeProviderResult>;
    respondAuthPrompt?(
      input: RespondAuthPromptInput | string,
      value?: string,
    ): Promise<RespondAuthPromptResult | void>;
    cancelAuthorize?(provider?: string): Promise<CancelAuthorizeResult | void>;
    logoutProvider?(provider: string): Promise<LogoutProviderResult>;
    accountQuota?(force?: boolean): Promise<AccountQuotaSnapshot>;
    configureModel?(ref: string, patch: { contextWindow?: number; supportsVision?: boolean }): Promise<ModelInfo[]>;
    listExtensions?(cwd?: string): Promise<ExtensionListSnapshot>;
    setExtensionEnabled?(id: string, enabled: boolean, cwd?: string): Promise<void>;
    pickExtensionFolder?(): Promise<string | null>;
    addMcpServer?(input?: AddMcpServerScopedInput, cwd?: string): Promise<ScopedMcpMutationResult>;
    updateMcpServer?(name: string, patch: UpdateMcpServerScopedPatch, cwd?: string): Promise<ScopedMcpMutationResult>;
    removeMcpServer?(idOrInput: string | RemoveMcpServerInput, cwd?: string): Promise<RemoveMcpServerResult | void>;
    listMcpServers?(cwd?: string | { readonly cwd?: string; readonly projectCwd?: string }): Promise<ScopedIntegrationEntry[]>;
    listMcpTools?(id: string, cwd?: string): Promise<McpToolInfo[]>;
    refreshMcpServer?(name: string, cwd?: string): Promise<McpServerRefreshWithReloadResult>;
    listConnectors?(): Promise<{ id: string; name: string; connected: boolean }[]>;
    authorizeConnector?(idOrInput: string | AuthorizeConnectorInput, cwd?: string): Promise<AuthorizeConnectorResult | void>;
    browseConnectorCatalog?(params?: ConnectorCatalogBrowseParams): Promise<ConnectorCatalogBrowseResult>;
    installCatalogConnector?(params: InstallCatalogConnectorInput): Promise<InstallCatalogConnectorResult>;
    listModels(): Promise<ModelInfo[]>;
    listProviders(): Promise<ProviderAuthInfo[]>;
    toggleModelEnabled(modelId: string, enabled: boolean): Promise<ModelInfo[]>;
    syncUpstreamModels(provider: string): Promise<{ added: number; total: number; models: ModelInfo[] }>;
    listSkills(cwd?: string): Promise<SkillCatalogEntry[]>;
    updateSkill(id: string): Promise<SkillCatalogEntry>;
    checkSkillRepoUpdates?(): Promise<SkillRepoUpdateCheckResult>;
    updateSkillRepo?(repo: string): Promise<SkillRepoUpdateResult>;
    translateSkills?(input?: SkillTranslateInput): Promise<SkillTranslateResult>;
    browseSkillCatalog?(params?: SkillCatalogBrowseParams): Promise<SkillCatalogBrowseResult>;
    installSkill?(params: InstallSkillInput): Promise<InstallSkillResult>;
    removeSkill?(params: RemoveSkillInput | RemoveSkillScopedInput): Promise<RemoveSkillResult>;
    removeSkillRepo?(params: RemoveSkillRepoInput): Promise<RemoveSkillRepoResult>;
    listIntegrations(cwd?: string): Promise<ScopedIntegrationEntry[]>;
    toggleIntegration(id: string, enabled: boolean, cwd?: string): Promise<ScopedIntegrationEntry>;
    getMcpStatus?(cwd?: string): Promise<McpStatusSnapshot>;
    enableBuiltinMcp?(cwd?: string): Promise<McpStatusSnapshot>;
    updateBuiltinExtension(name: string): Promise<BuiltinExtensionInfo & { updated?: boolean; upToDate?: boolean; message?: string }>;
    testProvider(provider: string): Promise<{ ok: boolean; latencyMs: number; message: string }>;
    mobileLinkStatus(): Promise<MobileLinkStatus>;
    setMobileLinkPrefs?(patch: { enabled?: boolean; accessMode?: MobileAccessMode }): Promise<MobileLinkStatus>;
    rotateMobilePairing?(): Promise<MobileLinkStatus>;
    revokeMobileDevice?(deviceId: string): Promise<MobileLinkStatus>;
    saveWebdavCredentials?(input: WebdavCredentialsInput): Promise<WebdavCredentialsResult>;
    testWebdav?(): Promise<WebdavTestResult>;
    syncWebdavNow?(): Promise<WebdavSyncResult>;
    getUsageStats?(input?: UsageStatsQuery): Promise<UsageStatsReport>;
    recordUsageEvent?(input: RecordUsageEventInput): Promise<RecordUsageEventResult>;
    resetUsageStats?(input?: ResetUsageStatsInput): Promise<UsageStatsReport>;
    cleanupIdleCapability?(input: CleanupIdleCapabilityInput): Promise<CleanupIdleCapabilityResult>;
  };

  readonly comments?: DroneCommentsClient;
  readonly rsi?: DroneRsiClient;
  readonly slides?: DroneSlidesClient;
  readonly plugins?: DronePluginsClient;
  readonly mcpApps?: McpAppsClient;
  readonly researchLedger?: ResearchLedgerRpcApi;
  readonly compute?: Partial<ComputeRemoteRpcApi>;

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

export interface CustomClientConfig {
  kind: "custom";
  client: DroneClient;
  clientFactory?: () => DroneClient;
}

export type DroneClientConfig = RustPipeDriverConfig | CustomClientConfig;
