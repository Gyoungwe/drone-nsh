import { createMobileGatewayWsDriver } from "./mobile-gateway-driver";
import { createMockFixtureDriver } from "./mock-driver";
import type { DroneClient, DroneClientConfig } from "./types";

export {
  createMobileGatewayWsDriver,
  MobileGatewayAuthError,
  rewriteHtmlPreviewUrl,
  toMobileWsUrl,
} from "./mobile-gateway-driver";
export { createMockFixtureDriver, type MockDroneClient } from "./mock-driver";
export { applyHistoryTokenDelta, buildContextUsage, generateStressTurns } from "./mock-fixtures";
export type * from "./types";

/**
 * Factory creating a unified `DroneClient` backed by either:
 * - `mock`: High-fidelity bioinformatics fixtures (zero backend required)
 * - `mobile-gateway`: Live WebSocket connection to Drone Electron `/mobile/ws`
 * - `rust-pipe`: Reserved slot for Step 2 native Rust/Node pipe (`ext/drone-host-nshm`)
 */
export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "mock":
      return createMockFixtureDriver(config);
    case "mobile-gateway":
      return createMobileGatewayWsDriver(config);
    case "rust-pipe":
      throw new Error(
        `RustPipeDriver (${config.socketPath}) is reserved for Step 2 (ext/drone-host-nshm) and not yet connected.`,
      );
  }
}
