import { expect, open, test } from "nsh/test";
import type { SessionActivityKind } from "../client";
import { resolveActivityGlyph } from "./activity-icons";
import {
  ACTIVITY_RING_COMPACT_SCALE,
  ACTIVITY_RING_EXPANDED_SCALE,
  isActivityRingExpanded,
  isActivityRingSpinning,
} from "./ActivityRing";

const HARNESS = "../../tests/harnesses/motion/__activity_ring_harness__.tsx";

const opts = (reducedMotion = false) => ({
  width: 960,
  height: 900,
  platform: "macos" as const,
  reducedMotion,
  clock: {},
});

test("ActivityRing keeps fixed outer slot (zero layout reflow) while scaling 0.66 <-> 1.0 across thinking/tools/states", async () => {
  const app = await open(HARNESS, opts(false));

  const initialBox = app.layout("id:solo-ring")!;
  expect(initialBox.width).toBe(22);
  expect(initialBox.height).toBe(22);
  expect(app.accessibility("id:solo-ring")?.role).toBe("progressbar");
  expect(isActivityRingExpanded("thinking")).toBe(false);
  expect(isActivityRingSpinning("thinking")).toBe(true);

  // Switch to python tool -> expands ring to 1.0 inside identical 22x22 outer slot
  await app.press("id:btn-python");
  await app.clock!.runFor(400);
  const pythonBox = app.layout("id:solo-ring")!;
  expect(pythonBox.width).toBe(22);
  expect(pythonBox.height).toBe(22);
  expect(app.accessibility("id:solo-ring")?.role).toBe("progressbar");
  expect(isActivityRingExpanded("python")).toBe(true);
  expect(isActivityRingSpinning("python")).toBe(true);

  // Switch to waiting_user -> stops spinning (role=status) and keeps 22x22 slot
  await app.press("id:btn-wait");
  await app.clock!.runFor(100);
  const waitBox = app.layout("id:solo-ring")!;
  expect(waitBox.width).toBe(22);
  expect(waitBox.height).toBe(22);
  expect(app.accessibility("id:solo-ring")?.role).toBe("status");
  expect(isActivityRingSpinning("waiting_user")).toBe(false);

  // Switch to done & error -> static closed rings with role=status
  await app.press("id:btn-done");
  await app.clock!.runFor(100);
  expect(app.accessibility("id:solo-ring")?.role).toBe("status");
  expect(isActivityRingSpinning("done")).toBe(false);

  await app.press("id:btn-error");
  await app.clock!.runFor(100);
  expect(app.accessibility("id:solo-ring")?.role).toBe("status");
  expect(isActivityRingSpinning("error")).toBe(false);

  // Resize to 18x18 compact variant
  await app.press("id:btn-size-18");
  await app.clock!.runFor(50);
  const smallBox = app.layout("id:solo-ring")!;
  expect(smallBox.width).toBe(18);
  expect(smallBox.height).toBe(18);

  expect(ACTIVITY_RING_COMPACT_SCALE).toBe(0.66);
  expect(ACTIVITY_RING_EXPANDED_SCALE).toBe(1);
});

test("ActivityRing respects reducedMotion and updates all four workbench surfaces in lockstep", async () => {
  const app = await open(HARNESS, opts(true));

  // Verify all 4 surfaces mounted ActivityRing
  expect(app.shows("id:sidebar-session-ring-sess-main")).toBe(true);
  expect(app.shows("id:sidebar-session-pulse-sess-main")).toBe(false);
  expect(app.shows("id:sidebar-icon-rail-running-ring")).toBe(true);
  expect(app.shows("id:sidebar-icon-rail-running-count")).toBe(true);
  expect(app.texts("id:sidebar-icon-rail-running-count").join("")).toBe("2");
  expect(app.shows("id:demo-tab-activity")).toBe(true);
  expect(app.shows("id:process-status-ring-m-demo")).toBe(true);
  expect(app.shows("id:inspector-task-ring")).toBe(true);
  expect(app.shows("id:inspector-todo-ring-t2")).toBe(true);

  // Trigger python activity -> sidebar subtitle and all rings stay synchronized
  await app.press("id:btn-python");
  await app.clock!.runFor(50);
  expect(app.texts("id:sidebar-session-activity-label-sess-main").join("")).toContain("运行 Python 分析");

  // Trigger waiting_user -> icon rail immediately promotes waiting_user (role=status)
  await app.press("id:btn-wait");
  await app.clock!.runFor(50);
  expect(app.accessibility("id:sidebar-icon-rail-running-ring")?.role).toBe("status");
  expect(app.accessibility("id:inspector-task-ring")?.role).toBe("status");
  expect(app.texts("id:process-status-chip-m-demo").join("")).toContain("待确认");

  // Historical completed ProcessHeader must NOT flip to waiting_user or mount ActivityRing
  expect(app.shows("id:process-status-ring-m-history")).toBe(false);
  expect(app.texts("id:process-status-chip-m-history").join("")).toContain("已完成");

  // dock-single tab with leading ActivityRing must NOT render redundant symmetricLeadingSpacer
  expect(app.shows("id:demo-single-tab-activity")).toBe(true);
  expect(app.shows("id:demo-single-tab-leading-spacer")).toBe(false);
});

const ALL_ACTIVITY_KINDS: readonly SessionActivityKind[] = [
  "thinking",
  "terminal",
  "python",
  "r_lang",
  "compute",
  "literature",
  "web",
  "files",
  "knowledge",
  "visual",
  "subagent",
  "mcp",
  "waiting_user",
  "done",
  "error",
];

test("all 15 ActivityRing SVG glyphs use pure vector primitives with zero <text> font dependency", () => {
  const svgKinds: SessionActivityKind[] = [];
  for (const kind of ALL_ACTIVITY_KINDS) {
    const spec = resolveActivityGlyph(kind);
    if (spec.mode !== "svg") continue;
    svgKinds.push(kind);
    expect(spec.uri.startsWith("data:image/svg+xml,")).toBe(true);
    const decoded = decodeURIComponent(spec.uri.slice("data:image/svg+xml,".length));
    expect(/<text\b/i.test(decoded)).toBe(false);
    expect(/<(?:path|circle|rect|polygon)\b/i.test(decoded)).toBe(true);
  }
  expect(svgKinds).toContain("python");
  expect(svgKinds).toContain("r_lang");
  expect(svgKinds).toContain("waiting_user");
  expect(svgKinds).toContain("error");
});
