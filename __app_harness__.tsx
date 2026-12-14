import { mount } from "nsh";
import { DroneApp } from "./DroneApp";
import { createMockFixtureDriver } from "./tests/mocks";

mount(() =>
  DroneApp({
    kind: "custom",
    client: createMockFixtureDriver({ streamChunkDelayMs: 15 }),
    clientFactory: () => createMockFixtureDriver({ streamChunkDelayMs: 15 }),
  }),
);
