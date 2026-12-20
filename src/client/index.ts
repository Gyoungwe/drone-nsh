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
export type * from "./protocol.generated";
export {
  createHarnessConfigRpcApi,
  getHarnessConfigApi,
  type DroneClientWithHarnessConfig,
} from "./harness-config-client";
export type * from "./protocol.generated";
export type * from "./types";
export type * from "./types-wave-c3";
export type * from "./resource-truth-utils";
export { isMethodMissingError } from "./resource-truth-utils";

export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "custom":
      return config.clientFactory ? config.clientFactory() : config.client;
    case "rust-pipe":
      return new RustPipeDriver(config);
  }
}
