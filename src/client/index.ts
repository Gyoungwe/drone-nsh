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
export type * from "./research-plan-types";
export {
  createHarnessConfigRpcApi,
  getHarnessConfigApi,
  type DroneClientWithHarnessConfig,
} from "./harness-config-client";
export type * from "./harness-config-types";
export type * from "./types";
export type * from "./types-wave-c3";
export type * from "./types-resource-truth";
export { isMethodMissingError } from "./types-resource-truth";

export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "custom":
      return config.clientFactory ? config.clientFactory() : config.client;
    case "rust-pipe":
      return new RustPipeDriver(config);
  }
}
