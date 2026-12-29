import type { UiIconName } from "../primitives/UiIcon";
import type { InsectId } from "../theme";
import type {
  ProcessTraceStep,
  SubagentHandoffSnapshot,
  SessionTodoItem,
} from "./session-types";

export type * from "./session-types";
export type * from "./types-v0403";
export type {
  ChatInlineImage, CreateLiteratureAnnotationInput, DeliveredArtifact,
  DiscoveredExtensionEntry, ExtensionSourceKind, LiteratureAnnotationRect,
  LiteratureDeleteAnnotationResult, LiteratureExportAnnotationsOptions,
  LiteraturePageDimension, LiteraturePageMetricsResult, LoadedResourceFile,
  McpStatusSnapshot, MemoryGroomAction, MemoryGroomApplyInput, MemoryGroomApplyResult,
  MemoryGroomDiffItem, MemoryGroomPreviewInput, MemoryGroomPreviewResult,
  MemoryGroomSuggestion, MemoryItem, MemoryProposal, MemoryProposalBasis,
  MemoryProposalType, ResolveProposalOptions, SessionActivityKind, SessionLiveActivity, SessionLoadedResources,
  UpdateLiteratureAnnotationPatch, WorkspaceCopyImageResult, WorkspaceImageThumbnail,
  WorkspacePathInput, WorkspaceReadImageThumbnailInput, WorkspaceRevealResult,
} from "./protocol.generated";
export type * from "./types-wave-c3";
export type * from "./rust-pipe-rsi";
export type * from "./types-client";

import type {
  LocalLayaInstallState,
  LocalLayaStatusView,
} from "./types-v0403";

export type {
  AuthLoginDeviceCodeEvent, AuthLoginEvent, AuthLoginProgressEvent, AuthLoginPromptClearedEvent,
  AuthLoginPromptEvent, AuthLoginPromptOption, AuthLoginUrlEvent, AuthorizeProviderOptions,
  CancelAuthorizeResult, RespondAuthPromptInput, RespondAuthPromptResult,
  AccountQuotaProviderItem, AccountQuotaSnapshot,
  KnowledgeProposal, KnowledgeProposalPreview, ResolveKnowledgeProposalOptions, KnowledgeProposalResolution,
  LiteratureOutlineItem, LiteratureSearchHit, LiteratureCitation, LiteratureAskTurn, LiteratureAskOptions,
  LiteratureUpdatePatch, LiteratureAnnotationKind, LiteratureAnnotationColor, LiteratureAnnotation,
  ComputeHost, ScheduleRunRecord, SkillCatalogSourceId, SkillCatalogSourceInfo, RemoteSkillCatalogItem,
  SkillCatalogBrowseParams, SkillCatalogBrowseResult, InstallSkillInput, InstallSkillScriptFile,
  InstallSkillFinding, RemoveSkillInput, RemoveSkillResult,
  SkillsCheckUpdatesInput, SkillsCheckUpdatesResult, SkillUpdateCheckItem,
  SkillsUpdateInput, SkillsUpdateResult, SkillUpdateDiffItem,
  PluginsCheckUpdatesInput, PluginsCheckUpdatesResult, PluginUpdateCheckItemDto,
  BioContextBrowseParams, BioContextBrowseResult, BioContextCatalogItem,
  BioContextDirectionId, BioContextDirectionMeta, BioContextInstallability,
  BioContextInstallMode, BioContextRuntimeAvailability, BioContextServerToolsParams,
  BioContextServerToolsResult, BioContextToolSummary, UsageCategory, UsageStatsRange, UsageStatsQuery,
  UsageDailyPoint, UsageModelItem, UsageTokenTotals, UsageCounterItem, UsageRecommendation, UsageSessionsOverview,
  UsageToolsSummary, UsageTokenBreakdown, UsageTimingBreakdown, UsageProjectRankItem, UsageCommandRankItem,
  UsageRankings, UsageStatsReport, UsageStatsPayload, RecordUsageEventResult, WorkspaceSearchFileEntry,
  ConnectorCatalogExposure, InstallCatalogConnectorInput, DroneSettingsSnapshot, MobileLinkStatus,
  InstallMethod, UpdateChannel, UpdateCheckInterval, UpdateLifecycleStage, UpdateProgressStage,
  UpdateProgressEvent, UpdatePreferences, UpdatePreferencesPatch, UpdateSkipInput, UpdateChangelogEntry,
  UpdateStateChangedEvent, UpdateCheckResult, UpdateStatusSnapshot, InterruptedOnRestartSnapshot,
  InterruptedRestartSession, HotUpdateApplyResult, HomebrewUpgradeResult, AppRestartResult,
  FastBrainDecisionPointKey, FastBrainDecisionPoint,
  FastBrainCorpusStats, FastBrainCorpusExportMode, FastBrainCorpusExportResult,
  FastBrainCorpusClearResult, FastBrainPatchInput,
  LocalEmbedRuntimeState, LocalEmbedStatusSnapshot, LocalEmbedUnloadResult,
  LocalEmbedProgressEvent, NshLocalEmbedRpcMethods,
  ComputerUseBinarySource, ComputerUseInstallState, ComputerUsePermissionState,
  ComputerUsePermissionTarget, ComputerUsePermissionsSnapshot, ComputerUseStatusSnapshot,
  ComputerUseTestResult, ComputerUseProgressEvent, NshComputerUseRpcMethods,
  ResearchLedgerAuditMeta, ResearchLedgerCitationMatchedSource, ResearchLedgerCitationValidationStatus,
  ResearchLedgerExportBundleParams, ResearchLedgerExportBundleResult, ResearchLedgerExportSkippedFile,
  ResearchLedgerFinding, ResearchLedgerFindingCitation, ResearchLedgerFindingVerdictClass,
  ResearchLedgerGetParams, ResearchLedgerHypothesis, ResearchLedgerHypothesisStatus,
  ResearchLedgerNullCheck, ResearchLedgerSnapshot, ResearchLedgerUpdatedEvent, ResearchLedgerVerdict,
} from "./protocol.generated";

import type {
  KnowledgeRelationItem as ProtocolKnowledgeRelationItem,
  LiteratureCitation,
  LiteratureAnnotationKind,
  LiteratureAnnotationColor,
  ComputeJob as ProtocolComputeJob,
  InstallSkillResult as ProtocolInstallSkillResult,
  SkillTranslateResult as ProtocolSkillTranslateResult,
  UsageCategory,
  ConnectorCatalogSourceId as ProtocolConnectorCatalogSourceId,
  ConnectorCatalogBrowseParams as ProtocolConnectorCatalogBrowseParams,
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
  botId: InsectId | (string & {});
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
  readonly pluginBundle?: import("./types-wave-c3").PluginBundleSummary;
  readonly installedSkill?: SkillCatalogEntry | null;
}

export interface SkillTranslateResult extends Omit<ProtocolSkillTranslateResult, "updatedSkills"> {
  readonly updatedSkills: readonly SkillCatalogEntry[];
}

export interface IntegrationToggleEntry extends ProtocolIntegrationToggleEntry {
  readonly usageCount?: number;
  readonly lastUsedAt?: string | null;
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
      readonly deliverables?: readonly import("./protocol.generated").DeliveredArtifact[];
      readonly images?: readonly import("./protocol.generated").ChatInlineImage[];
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
      readonly activityKind?: import("./protocol.generated").SessionActivityKind;
      readonly activityLabel?: string;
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
  readonly rects?: readonly import("./protocol.generated").LiteratureAnnotationRect[];
  readonly quote: string;
  readonly comment?: string;
  readonly note?: string;
}

export interface DirectInput {
  root: string;
  cwd: string;
  command: string;
  resources: string;
  result: string;
  sessionId?: string;
  projectDir?: string;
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
