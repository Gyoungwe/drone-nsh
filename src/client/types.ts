import type { UiIconName } from "../primitives/UiIcon";
import type { InsectId } from "../theme";
import type {
  DriverKind,
  ConnectionState,
  MobileAccessMode,
  PermissionDecision,
  SessionSummary,
  SlashCommandInfo,
  ProcessTraceStep,
  SubagentHandoffSnapshot,
  ContextUsageSnapshot,
  AskRequest,
  PermissionRequest,
  SessionTodoItem,
  SessionDetail,
  WorkspaceEntry,
  FileDiffPreview,
  KnowledgeNode,
  KnowledgeDocument,
  KnowledgeVaultInfo,
  KnowledgeTidyReport,
  LiteratureRecord,
  InstitutionLoginStatus,
  BotSquadronMember,
  ProjectGoal,
  ProjectSpace,
} from "./session-types";

export type * from "./session-types";
export type * from "./types-v0403";
export type * from "./types-memory";

import type {
  MemoryItem,
  MemoryProposal,
  ResolveProposalOptions,
  MemoryGroomPreviewInput,
  MemoryGroomPreviewResult,
  MemoryGroomApplyInput,
  MemoryGroomApplyResult,
} from "./types-memory";

import type {
  LocalLayaInstallState,
  LocalLayaStatusView,
  AddMcpServerInput,
  UpdateMcpServerPatch,
  OpsDeleteJobResult,
  OpsClearFinishedJobsResult,
  SkillRepoUpdateCheckResult,
  SkillRepoUpdateResult,
  SkillTranslateInput,
  McpToolInfo,
  McpServerRefreshResult,
  LocalLayaUpdateCheckResult,
} from "./types-v0403";

export type {
  AccountQuotaProviderItem, AccountQuotaSnapshot,
  KnowledgeProposal, KnowledgeProposalPreview, ResolveKnowledgeProposalOptions, KnowledgeProposalResolution,
  LiteratureOutlineItem, LiteratureSearchHit, LiteratureCitation, LiteratureAskTurn, LiteratureAskOptions,
  LiteratureUpdatePatch, LiteratureAnnotationKind, LiteratureAnnotationColor, LiteratureAnnotation,
  ComputeHost, ScheduleRunRecord, SkillCatalogSourceId, SkillCatalogSourceInfo, RemoteSkillCatalogItem,
  SkillCatalogBrowseParams, SkillCatalogBrowseResult, InstallSkillInput, InstallSkillScriptFile,
  InstallSkillFinding, RemoveSkillInput, RemoveSkillResult, UsageCategory, UsageStatsRange, UsageStatsQuery,
  UsageDailyPoint, UsageModelItem, UsageTokenTotals, UsageCounterItem, UsageRecommendation, UsageSessionsOverview,
  UsageToolsSummary, UsageTokenBreakdown, UsageTimingBreakdown, UsageProjectRankItem, UsageCommandRankItem,
  UsageRankings, UsageStatsReport, UsageStatsPayload, RecordUsageEventResult, WorkspaceSearchFileEntry,
  ConnectorCatalogExposure, InstallCatalogConnectorInput, DroneSettingsSnapshot, MobileLinkStatus,
  InstallMethod, UpdateChannel, UpdateProgressStage, UpdateProgressEvent, UpdateCheckResult, UpdateStatusSnapshot,
  HotUpdateApplyResult, HomebrewUpgradeResult, AppRestartResult, FastBrainDecisionPointKey, FastBrainDecisionPoint,
  FastBrainCorpusStats, FastBrainCorpusExportMode, FastBrainCorpusExportResult,
  FastBrainCorpusClearResult, FastBrainPatchInput,
} from "./protocol.generated";

import type {
  AccountQuotaSnapshot,
  WorkspaceSearchFileEntry,
  UsageStatsQuery,
  KnowledgeRelationItem as ProtocolKnowledgeRelationItem,
  KnowledgeProposal,
  KnowledgeProposalPreview,
  ResolveKnowledgeProposalOptions,
  KnowledgeProposalResolution,
  LiteratureOutlineItem,
  LiteratureSearchHit,
  LiteratureCitation,
  LiteratureAskOptions,
  LiteratureUpdatePatch,
  LiteratureAnnotationKind,
  LiteratureAnnotationColor,
  LiteratureAnnotation,
  ComputeHost,
  ComputeJob as ProtocolComputeJob,
  SkillCatalogBrowseParams,
  SkillCatalogBrowseResult,
  InstallSkillInput,
  InstallSkillResult as ProtocolInstallSkillResult,
  SkillTranslateResult as ProtocolSkillTranslateResult,
  RemoveSkillInput,
  RemoveSkillResult,
  UsageCategory,
  UsageStatsReport,
  RecordUsageEventResult,
  ConnectorCatalogSourceId as ProtocolConnectorCatalogSourceId,
  ConnectorCatalogExposure,
  ConnectorCatalogBrowseParams as ProtocolConnectorCatalogBrowseParams,
  InstallCatalogConnectorInput,
  DroneSettingsSnapshot,
  MobileLinkStatus,
  ConnectorTransport,
  ConnectorAuthKind,
  ConnectorAccessMode,
  MobileLinkDevice,
  StatusBarItem as ProtocolStatusBarItem,
  BuiltinExtensionInfo as ProtocolBuiltinExtensionInfo,
  LocalExtensionEntry as ProtocolLocalExtensionEntry,
  ScheduleEntry as ProtocolScheduleEntry,
  ModelInfo as ProtocolModelInfo,
  ProviderAuthInfo as ProtocolProviderAuthInfo,
  SkillCatalogEntry as ProtocolSkillCatalogEntry,
  IntegrationToggleEntry as ProtocolIntegrationToggleEntry,
  ConnectorCatalogSourceInfo as ProtocolConnectorCatalogSourceInfo,
  ConnectorCatalogItem as ProtocolConnectorCatalogItem,
  ConnectorCatalogBrowseResult as ProtocolConnectorCatalogBrowseResult,
  InstallCatalogConnectorResult as ProtocolInstallCatalogConnectorResult,
  FastBrainStatus as ProtocolFastBrainStatus,
  DroneEvent as ProtocolDroneEvent,
  UpdateChannel,
  UpdateStatusSnapshot,
  UpdateCheckResult,
  HotUpdateApplyResult,
  HomebrewUpgradeResult,
  AppRestartResult,
  FastBrainPatchInput,
  FastBrainCorpusExportMode,
  FastBrainCorpusExportResult,
  FastBrainCorpusClearResult,
} from "./protocol.generated";

export interface KnowledgeRelationItem extends Omit<ProtocolKnowledgeRelationItem, "tags"> {
  readonly tags?: readonly string[];
}

export interface ComputeJob extends ProtocolComputeJob {
  hasResult?: boolean;
}

export type ConnectorCatalogSourceId = ProtocolConnectorCatalogSourceId | (string & {});

export interface ConnectorCatalogBrowseParams
  extends Omit<ProtocolConnectorCatalogBrowseParams, "source"> {
  readonly source?: ConnectorCatalogSourceId;
}

export interface StatusBarItem extends ProtocolStatusBarItem {
  readonly onPress?: () => void;
  readonly testID?: string;
  readonly maxWidth?: number;
  readonly providerId?: string;
  readonly providerName?: string;
  readonly icon?: UiIconName;
  readonly active?: boolean;
  readonly separatorAfter?: boolean;
}

export interface BuiltinExtensionInfo extends Omit<ProtocolBuiltinExtensionInfo, "source"> {
  source?: ProtocolBuiltinExtensionInfo["source"];
}

export interface LocalExtensionEntry extends Omit<ProtocolLocalExtensionEntry, "source"> {
  source?: ProtocolLocalExtensionEntry["source"];
}

export interface ScheduleEntry extends Omit<ProtocolScheduleEntry, "botId" | "lastOutcome"> {
  botId: InsectId;
  lastOutcome?: ProtocolScheduleEntry["lastOutcome"] | "pass" | "issue" | "blocked";
}

export interface ModelInfo extends Omit<ProtocolModelInfo, "providerName"> {
  providerName?: string;
}

export interface ProviderAuthInfo extends ProtocolProviderAuthInfo {
  readonly authLabel?: string;
}

export interface SkillCatalogEntry extends Omit<ProtocolSkillCatalogEntry, "summarySource"> {
  readonly summarySource?: ProtocolSkillCatalogEntry["summarySource"];
}

export interface InstallSkillResult extends Omit<ProtocolInstallSkillResult, "installedSkill"> {
  readonly installedSkill?: SkillCatalogEntry | null;
}

export interface SkillTranslateResult extends Omit<ProtocolSkillTranslateResult, "updatedSkills"> {
  readonly updatedSkills: readonly SkillCatalogEntry[];
}

export interface IntegrationToggleEntry extends ProtocolIntegrationToggleEntry {
  readonly env?: Readonly<Record<string, string>>;
}

export interface ConnectorCatalogSourceInfo extends Omit<ProtocolConnectorCatalogSourceInfo, "id"> {
  readonly id: ConnectorCatalogSourceId;
  readonly license?: string;
}

export type ConnectorCatalogTransport = ConnectorTransport;
export type ConnectorCatalogAuthKind = ConnectorAuthKind;
export type ConnectorCatalogAccessMode = ConnectorAccessMode;

export interface ConnectorEnvHint {
  readonly key: string;
  readonly label?: string;
  readonly required?: boolean;
  readonly secret?: boolean;
  readonly placeholder?: string;
  readonly description?: string;
}

export interface ConnectorCatalogItem
  extends Omit<
    ProtocolConnectorCatalogItem,
    "sourceId" | "category" | "envHints" | "readOnly" | "serverName" | "homepage"
  > {
  readonly sourceId: ConnectorCatalogSourceId;
  readonly serverName?: string;
  readonly readOnly?: boolean;
  readonly homepage?: string;
  readonly homepageUrl?: string;
  readonly category?: string;
  readonly envHints?: readonly (ConnectorEnvHint | string)[];
  readonly connectorId?: string;
  readonly tags?: readonly string[];
  readonly toolCountHint?: string;
}

export interface ConnectorCatalogBrowseResult
  extends Omit<ProtocolConnectorCatalogBrowseResult, "sources" | "items" | "activeSource"> {
  readonly sources: readonly ConnectorCatalogSourceInfo[];
  readonly activeSource: ConnectorCatalogSourceId;
  readonly items: readonly ConnectorCatalogItem[];
}

export interface InstallCatalogConnectorResult
  extends Omit<ProtocolInstallCatalogConnectorResult, "entry" | "integration"> {
  readonly entry?: IntegrationToggleEntry;
  readonly connectorId?: string;
  readonly authKind?: ConnectorCatalogAuthKind;
  readonly integration?: IntegrationToggleEntry;
}

export interface FastBrainStatus extends Omit<ProtocolFastBrainStatus, "localLaya"> {
  localLaya?: LocalLayaStatusView;
}

export type DroneEvent =
  | Exclude<ProtocolDroneEvent, { type: "stream_delta" | "tool_stage" | "local_laya_progress" | "subagent_handoff" }>
  | {
      type: "stream_delta";
      sessionId: string;
      messageId: string;
      delta: string;
      done?: boolean;
      readonly todos?: readonly SessionTodoItem[];
    }
  | {
      type: "tool_stage";
      messageId?: string;
      steps?: readonly ProcessTraceStep[];
      handoff?: SubagentHandoffSnapshot;
      sessionId: string;
      stage: string;
      phase: "running" | "done" | "error";
      progress?: number;
    }
  | {
      type: "subagent_handoff";
      sessionId: string;
      messageId?: string;
      handoff: SubagentHandoffSnapshot;
    }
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

export interface LiteratureAskResult {
  readonly answer: string;
  readonly citations: readonly (string | LiteratureCitation)[];
  readonly model?: string;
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

export interface SaveLiteratureAnnotationInput {
  readonly id?: string;
  readonly paperId?: string;
  readonly page: number;
  readonly kind: LiteratureAnnotationKind;
  readonly color: LiteratureAnnotationColor;
  readonly quote: string;
  readonly note?: string;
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

export interface RecordUsageEventInput {
  readonly category: UsageCategory;
  readonly key: string;
}

export interface ResetUsageStatsInput {
  readonly category?: UsageCategory | "all";
}

export type MobileDeviceInfo = MobileLinkDevice;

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
    searchFiles?(cwd: string, query: string, limit?: number): Promise<WorkspaceSearchFileEntry[]>;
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
    previewPage?(id: string, page: number): Promise<{ html: string; pages: number; pageCount?: number; page?: number; text?: string; blocks?: readonly { readonly id?: string; readonly kind: "heading" | "subheading" | "paragraph" | "code" | "list" | "caption" | "figure"; readonly level?: number; readonly text?: string; readonly items?: readonly string[]; readonly src?: string; readonly imageUrl?: string; readonly width?: number; readonly height?: number; readonly caption?: string; readonly label?: string }[]; figures?: readonly { readonly id?: string; readonly src: string; readonly caption?: string; readonly label?: string }[] }>;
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
    deleteJob?(id: string): Promise<OpsDeleteJobResult>;
    clearFinishedJobs?(): Promise<OpsClearFinishedJobsResult>;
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
    quota(): Promise<AccountQuotaSnapshot>;
  };

  readonly updates?: {
    status(): Promise<UpdateStatusSnapshot>;
    check(): Promise<UpdateCheckResult>;
    applyHotUpdate(): Promise<HotUpdateApplyResult>;
    upgradeHomebrew(): Promise<HomebrewUpgradeResult>;
    setUpdateChannel(channel: UpdateChannel): Promise<UpdateStatusSnapshot>;
    restartApp(): Promise<AppRestartResult>;
  };

  readonly settings: {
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
    listMcpServers?(): Promise<IntegrationToggleEntry[]>;
    listMcpTools?(id: string): Promise<McpToolInfo[]>;
    refreshMcpServer?(name: string): Promise<McpServerRefreshResult>;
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
    checkSkillRepoUpdates?(): Promise<SkillRepoUpdateCheckResult>;
    updateSkillRepo?(repo: string): Promise<SkillRepoUpdateResult>;
    translateSkills?(input?: SkillTranslateInput): Promise<SkillTranslateResult>;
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
    getUsageStats?(input?: UsageStatsQuery): Promise<UsageStatsReport>;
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

export interface CustomClientConfig {
  kind: "custom";
  client: DroneClient;
  clientFactory?: () => DroneClient;
}

export type DroneClientConfig =
  | RustPipeDriverConfig
  | CustomClientConfig;
