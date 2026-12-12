import { RustPipeDriver } from "./rust-pipe-driver";
import { createMockFixtureDriver } from "./mock-driver";
import type { DroneClient, DroneClientConfig } from "./types";

export { RustPipeDriver };
export { createMockFixtureDriver, type MockDroneClient } from "./mock-driver";
export { applyHistoryTokenDelta, buildContextUsage, generateStressTurns } from "./mock-fixtures";
export type * from "./types";

/** The test harness opts into mock fixtures explicitly. */
export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "mock":
      return createMockFixtureDriver(config);
    case "rust-pipe":
      return new RustPipeDriver(config);
  }
}
