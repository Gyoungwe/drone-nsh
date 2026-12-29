import { expect, open, test } from "nsh/test";
import { ACTIVITY_RING_FPS } from "./ActivityRing";
import { isActiveEyeMood } from "./bloub-eye-math";
import { BLOUB_LIVE_EYES_FPS, resolveBloubEyeLoopPlan } from "./BloubLiveEyes";
import { BUSY_SPINNER_FPS } from "./BusySpinner";
import {
  isMotionPaused,
  isWindowActive,
  motionAllowed,
  motionReduced,
  resetMotionPreferenceForTests,
  setWindowActiveOverrideForTests,
} from "./env";
import { HORIZON_STREAM_FPS } from "./HorizonStreamBar";
import { MOTION_TOKENS } from "./tokens";

const HARNESS = "../../tests/harnesses/motion/__anti_idle_spin_harness__.tsx";

const opts = (reducedMotion = false) => ({
  width: 960,
  height: 760,
  platform: "macos" as const,
  reducedMotion,
  clock: {},
});

test("frame rate caps and loop plans enforce 0 idle loops and <=30Hz caps across all Canvas primitives", () => {
  expect(BLOUB_LIVE_EYES_FPS).toBe(24);
  expect(ACTIVITY_RING_FPS).toBe(30);
  expect(BUSY_SPINNER_FPS).toBe(30);
  expect(HORIZON_STREAM_FPS).toBe(30);
  expect(MOTION_TOKENS.stream.frameRate).toBe(30);

  expect(isActiveEyeMood("idle")).toBe(false);
  expect(isActiveEyeMood("done")).toBe(false);
  expect(isActiveEyeMood("thinking")).toBe(true);
  expect(isActiveEyeMood("searching")).toBe(true);
  expect(isActiveEyeMood("working")).toBe(true);
  expect(isActiveEyeMood("reviewing")).toBe(true);

  // Idle and done render static resting/smiling eyes with 0 running loops
  expect(resolveBloubEyeLoopPlan("idle", true, true)).toEqual({
    mountCanvas: true,
    runBlinkLoop: false,
    runGazeLoop: false,
    frameRate: 24,
  });
  expect(resolveBloubEyeLoopPlan("done", true, true)).toEqual({
    mountCanvas: true,
    runBlinkLoop: false,
    runGazeLoop: false,
    frameRate: 24,
  });

  // Active moods drive gaze + blink loops at explicit 24Hz
  for (const mood of ["thinking", "searching", "working", "reviewing"] as const) {
    expect(resolveBloubEyeLoopPlan(mood, true, true)).toEqual({
      mountCanvas: true,
      runBlinkLoop: true,
      runGazeLoop: true,
      frameRate: 24,
    });
  }

  // Hidden KeepAlive slot or paused motion unmounts <Canvas> and runs 0 loops
  expect(resolveBloubEyeLoopPlan("thinking", false, true)).toEqual({
    mountCanvas: false,
    runBlinkLoop: false,
    runGazeLoop: false,
    frameRate: 24,
  });
  expect(resolveBloubEyeLoopPlan("working", true, false)).toEqual({
    mountCanvas: false,
    runBlinkLoop: false,
    runGazeLoop: false,
    frameRate: 24,
  });
});

test("motion/env window active override pauses motionAllowed without altering user reduceMotion preference", () => {
  resetMotionPreferenceForTests("full");
  expect(isWindowActive()).toBe(true);
  expect(isMotionPaused()).toBe(false);
  expect(motionAllowed()).toBe(true);
  expect(motionReduced()).toBe(false);

  setWindowActiveOverrideForTests(false);
  expect(isWindowActive()).toBe(false);
  expect(isMotionPaused()).toBe(true);
  expect(motionAllowed()).toBe(false);
  expect(motionReduced()).toBe(false);

  setWindowActiveOverrideForTests(true);
  expect(isWindowActive()).toBe(true);
  expect(isMotionPaused()).toBe(false);
  expect(motionAllowed()).toBe(true);

  resetMotionPreferenceForTests();
});

test("BloubLiveEyes runs 0 loops in idle/done, animates in thinking/working, and unmounts Canvas when active=false", async () => {
  const app = await open(HARNESS, opts(false));

  // Cold start idle: 0 Animated.loop running across all 4 live-eye mounts
  expect(app.texts("id:telemetry").join("")).toBe("loops=0;window=true;paused=false;allowed=true");
  expect(app.shows("id:direct-eyes")).toBe(true);
  expect(app.shows("id:avatar-eyes-live-eyes")).toBe(true);

  // Switch to active thinking mood -> 2 loops per active BloubLiveEyes (direct + avatar + keepalive probe = 6)
  await app.press("id:btn-mood-thinking");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");

  // Switch to working mood -> keeps 6 active 24Hz loops
  await app.press("id:btn-mood-working");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");

  // Switch to done -> drops back to 0 loops (static happy arc)
  await app.press("id:btn-mood-done");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=0;window=true;paused=false;allowed=true");

  // Back to thinking, then hide KeepAlive slot (active=false) -> stops all loops & unmounts Canvas
  await app.press("id:btn-mood-thinking");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");

  await app.press("id:btn-slot-off");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=2;window=true;paused=false;allowed=true");
  expect(app.shows("id:direct-eyes")).toBe(false);
  expect(app.shows("id:avatar-eyes-live-eyes")).toBe(false);
  expect(app.shows("id:avatar-eyes-static")).toBe(true);

  // Hiding the KeepAliveSlot stops un-prop-drilled subtree loops & unmounts its Canvas via MotionSurfaceScope
  await app.press("id:btn-keepalive-off");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=0;window=true;paused=false;allowed=true");
  expect(app.shows("id:keepalive-unpropdrilled-eyes")).toBe(false);

  // Re-activating both slots resumes cleanly without duplicating loops
  await app.press("id:btn-keepalive-on");
  await app.press("id:btn-slot-on");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");
  expect(app.texts("id:keepalive-probe").join("")).toBe("surface=true;allowed=true");
  expect(app.shows("id:direct-eyes")).toBe(true);
  expect(app.shows("id:avatar-eyes-live-eyes")).toBe(true);
  expect(app.shows("id:keepalive-unpropdrilled-eyes")).toBe(true);
});

test("app lifecycle inactive/background immediately stops all loops & unmounts Canvas, and repeated blur/focus cycles resume cleanly without duplicate loops", async () => {
  const app = await open(HARNESS, opts(false));

  await app.press("id:btn-mood-thinking");
  await app.clock!.runFor(50);
  expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");
  expect(app.shows("id:direct-eyes")).toBe(true);
  expect(app.shows("id:avatar-eyes-live-eyes")).toBe(true);

  for (let round = 0; round < 3; round++) {
    // Window blur ("inactive") immediately pauses motion, stops loops, and unmounts Canvas
    await app.setLifecycle("inactive");
    await app.clock!.runFor(50);
    expect(app.texts("id:telemetry").join("")).toBe("loops=0;window=false;paused=true;allowed=false");
    expect(app.shows("id:direct-eyes")).toBe(false);
    expect(app.shows("id:avatar-eyes-live-eyes")).toBe(false);
    expect(app.shows("id:avatar-eyes-static")).toBe(true);

    // App hidden/minimized ("background") remains at 0 loops & 0 Canvas
    await app.setLifecycle("background");
    await app.clock!.runFor(50);
    expect(app.texts("id:telemetry").join("")).toBe("loops=0;window=false;paused=true;allowed=false");
    expect(app.shows("id:direct-eyes")).toBe(false);

    // Returning to foreground ("active") resumes exact loop count with zero stacking/freeze
    await app.setLifecycle("active");
    await app.clock!.runFor(50);
    expect(app.texts("id:telemetry").join("")).toBe("loops=6;window=true;paused=false;allowed=true");
    expect(app.shows("id:direct-eyes")).toBe(true);
    expect(app.shows("id:avatar-eyes-live-eyes")).toBe(true);
  }
});
