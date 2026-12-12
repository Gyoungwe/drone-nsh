import { mount } from "nsh";
import { DroneApp } from "./DroneApp";

mount(() => DroneApp({ kind: "mock", streamChunkDelayMs: 15 }));
