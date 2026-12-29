import { RustPipeDriver } from "./rust-pipe-driver";
import type { DroneClient, DroneClientConfig } from "./types";

export { RustPipeDriver };
export { applyHistoryTokenDelta } from "./context-usage";
export {
  createResearchPlanRpcApi,
  getResearchPlan,
  isBlindDraftIsolated,
  isResearchPlanMethodNotFound,
  isResearchPlanUpdatedEvent,
  listResearchPlans,
  normalizeResearchPlanSnapshot,
  normalizeResearchTicket,
  parseResearchPlanUpdatedEvent,
  type DroneClientWithResearchPlans,
} from "./research-plan-client";
export type * from "./research-plan-ui-types";
export {
  createHarnessConfigRpcApi,
  getHarnessConfigApi,
  type DroneClientWithHarnessConfig,
} from "./harness-config-client";
export {
  createUiOverridesRpcApi,
  getUiOverridesApi,
  type DroneClientWithUiOverrides,
  type UiOverridesClient,
} from "./ui-overrides-client";
export type {
  DockCustomPreset,
  HomeShortcutCard,
  HomeShortcutCardAction,
  UiAccentPalette,
  UiBuiltinDockPreset,
  UiDockOverrides,
  UiFontSize,
  UiHideableInspectorTab,
  UiHideableSidebarRoute,
  UiInspectorOverrides,
  UiNavRouteTarget,
  UiOverrideScope,
  UiOverridesEffective,
  UiOverridesGetParams,
  UiOverridesHistoryEntry,
  UiOverridesResetParams,
  UiOverridesRollbackParams,
  UiOverridesSaveParams,
  UiOverridesSnapshot,
  UiOverridesStatus,
  UiOverridesV1,
  UiReadingLineHeight,
  UiSafeModeReason,
  UiSafeModeStatus,
  UiSidebarOverrides,
  UiSidebarRoute,
  UiTableDensity,
  UiThemePreset,
} from "./protocol.generated";
export type {
  HarnessConfigClient,
  HarnessConfigDiff,
  HarnessConfigGetParams,
  HarnessConfigHistoryEntry,
  HarnessConfigProvenance,
  HarnessConfigResetParams,
  HarnessConfigRollbackParams,
  HarnessConfigSaveParams,
  HarnessConfigSnapshot,
  HarnessDeliveryStyle,
  HarnessEffective,
  HarnessEvaporationKey,
  HarnessEvaporationOverride,
  HarnessOverridePayload,
  HarnessPromptFragment,
  HarnessScope,
  HarnessSealStatus,
  HarnessSection,
} from "./protocol.generated";
export {
  createRsiRpcApi,
  createScheduleTemplatesRpcApi,
  isRsiMethodNotFound,
  type DroneRsiClient,
  type DroneScheduleTemplatesClient,
} from "./rust-pipe-rsi";
export {
  createLocalEmbedSettingsRpcApi,
  isLocalEmbedProgressEvent,
  type DroneLocalEmbedSettingsApi,
  type LocalEmbedActionOptions,
  type LocalEmbedModelId,
} from "./local-embed-client";
export {
  createCatalogUpdatesSettingsRpcApi,
  type DroneCatalogUpdatesSettingsApi,
  type RedundancyArchiveEntryDto,
  type RedundancyArchiveManifestDto,
  type RedundancyArchiveResult,
  type RedundancyAuditItemDto,
  type RedundancyAuditResult,
  type RedundancyAuditSummaryDto,
  type RedundancyClassification,
  type RedundancyRestoreResult,
} from "./catalog-updates-client";
export {
  createComputerUseSettingsRpcApi,
  isComputerUseProgressEvent,
  type ComputerUseOpenPermissionOptions,
  type DroneComputerUseSettingsApi,
} from "./computer-use-client";
export {
  createPluginsClient,
  isAccountsChangedEvent,
  isPluginsChangedEvent,
  isSidecarStatusChangedEvent,
  type DronePluginAccountsClient,
  type DronePluginsClient,
} from "./plugins-client";
export {
  createSlidesRpcApi,
  extractSlideErrorCode,
  isSlideDeckUpdatedEvent,
  isSlideRuntimeProgressEvent,
  sanitizeSlideError,
  subscribeSlideDeckUpdated,
  subscribeSlideRuntimeProgress,
  type DroneSlidesClient,
  type SlideHistoryListResult,
  type SlideLockResult,
  type SlideRpcError,
  type SlideStructuredErrorCode,
} from "./slides-client";
export {
  countPendingLedgerReviews,
  createResearchLedgerRpcApi,
  isResearchLedgerEmpty,
  isResearchLedgerUpdatedEvent,
  listScopeDriftedFindingIds,
  normalizeResearchLedgerDir,
  type ResearchLedgerRpcApi,
} from "./research-ledger-client";
export type {
  ActiveResearchScope,
  ArtifactFactStatus,
  DomainCheckFactStatus,
  EvidenceFourFacts,
  ExecutionFactStatus,
  ExplanationFactStatus,
  FileFreshnessStatus,
  FindingFreshnessEval,
  FindingHumanReview,
  FindingScopeStamp,
  FindingScopeWaiver,
  HumanReviewValidity,
  PendingScopeChange,
  ResearchLedgerExtractFromSessionParams,
  ResearchLedgerExtractFromSessionResult,
  ResearchLedgerFileDigestMode,
  ResearchLedgerFindingOrigin,
  ResearchLedgerSetScopeParams,
  ResearchLedgerTrackedFileRole,
  ResearchLedgerUpdateHumanReviewParams,
  ResearchLedgerWaiveScopeDriftParams,
  ScopeAlignmentStatus,
  TrackedFileDigest,
} from "./research-ledger-client";
export {
  applyRemoteBindingUpdatedEvent,
  createOpsRemoteBindingRpcApi,
  createRemoteWorkspaceRpcApi,
  discoverLocalSsh,
  isRemoteBindingUpdatedEvent,
  isRemoteMethodNotFound,
  listRemoteDir,
  mkdirRemote,
  notifyLocalWorkspaceFilesChanged,
  pullRemoteFile,
  readProjectRemoteBinding,
  readRemoteFile,
  safeProjectSlug,
  setProjectRemoteBinding,
  subscribeLocalWorkspaceFilesChanged,
  subscribeRemoteBindingEvents,
  suggestRemoteProjectDir,
  type AddComputeHostInput,
  type ComputeHostAuthType,
  type ComputeHostExtended,
  type ComputeRemoteRpcApi,
  type DiscoveredSshHost,
  type DiscoveredSshKey,
  type DroneClientWithRemoteWorkspace,
  type ListRemoteDirInput,
  type ListRemoteDirResult,
  type LocalSshDiscoveryResult,
  type MkdirRemoteInput,
  type MkdirRemoteResult,
  type OpsRemoteBindingRpcApi,
  type ProjectRemoteBinding,
  type ProjectSpaceWithRemoteBinding,
  type PullRemoteFileInput,
  type PullRemoteFileResult,
  type ReadRemoteFileInput,
  type ReadRemoteFileResult,
  type RemoteBindingUpdatedEvent,
  type RemoteDirEntry,
  type SetProjectRemoteBindingInput,
  type UpdateComputeHostPatch,
} from "./remote-workspace-client";
export type * from "./types";
export type * from "./types-wave-c3";
export { isMethodMissingError } from "./resource-truth-utils";

export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "custom":
      return config.clientFactory ? config.clientFactory() : config.client;
    case "rust-pipe":
      return new RustPipeDriver(config);
  }
}
