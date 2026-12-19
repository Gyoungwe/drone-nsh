import type { CustomClientConfig } from "../../src/client";
import { createMockFixtureDriver, type MockDriverConfig } from "./mock-driver";

export { createMockFixtureDriver, type MockDroneClient, type MockDriverConfig } from "./mock-driver";
export * from "./mock-fixtures";
export { applyHistoryTokenDelta } from "../../src/client";

export function mockAppConfig(config?: Omit<MockDriverConfig, "kind">): CustomClientConfig {
  return {
    kind: "custom",
    client: createMockFixtureDriver(config),
    clientFactory: () => createMockFixtureDriver(config),
  };
}

export { buildBreakUiMockDataset, type BreakUiDatasetMode } from "./worst-case-fixtures";
