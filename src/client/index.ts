import { RustPipeDriver } from "./rust-pipe-driver";
import type { DroneClient, DroneClientConfig } from "./types";

export { RustPipeDriver };
export { applyHistoryTokenDelta } from "./context-usage";
export type * from "./types";

export function createDroneClient(config: DroneClientConfig): DroneClient {
  switch (config.kind) {
    case "custom":
      return config.clientFactory ? config.clientFactory() : config.client;
    case "rust-pipe":
      return new RustPipeDriver(config);
  }
}
