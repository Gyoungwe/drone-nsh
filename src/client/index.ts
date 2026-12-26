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
  createResearchLedgerRpcApi,
  isResearchLedgerEmpty,
  isResearchLedgerUpdatedEvent,
  normalizeResearchLedgerDir,
  type ResearchLedgerRpcApi,
} from "./research-ledger-client";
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
