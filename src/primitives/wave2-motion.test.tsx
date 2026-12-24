import { expect, open, test } from "nsh/test";
import {
  droneToast,
  resolveToastDuration,
  TOAST_SEMANTIC_DURATION,
  toastDuration,
  toastDurationFor,
} from "./ToastHost";

const HARNESS = "../../tests/harnesses/motion/__wave2_motion_harness__.tsx";

const opts = (params: Record<string, unknown> = {}) => ({
  width: 680,
  height: 760,
  platform: "macos" as const,
  host: { params },
});

test("SlidingTabBar switches tabs, honors disabled tabs, and updates SlidingTabPanel", async () => {
  const app = await open(HARNESS, opts());
  expect(app.texts().join("\n")).toContain("ActiveTab:overview");
  expect(app.texts().join("\n")).toContain("3");

  await app.press("id:wave2-tab-swarm");
  await app.waitUntil(() => app.texts().join("\n").includes("ActiveTab:swarm"));

  // Disabled tab is non-interactive
  let disabledRejected = false;
  try {
    await app.press("id:wave2-tab-compute");
  } catch {
    disabledRejected = true;
  }
  expect(disabledRejected).toBe(true);
  expect(app.texts().join("\n")).toContain("ActiveTab:swarm");

  // Instant motion preference switches cleanly
  await app.press("id:wave2-motion-instant");
  await app.press("id:wave2-tab-files");
  await app.waitUntil(() => app.texts().join("\n").includes("ActiveTab:files"));
});

test("CopyActionButton morphs to check on success, resets timer on rapid clicks, and handles failure", async () => {
  const app = await open(HARNESS, opts({ copyFeedbackMs: 800 }));
  expect(app.texts().join("\n")).toContain("复制路径");

  await app.press("id:wave2-copy-labeled");
  await app.waitUntil(() => app.texts().join("\n").includes("已复制"));
  expect(app.texts().join("\n")).toContain("Copies:1");

  // Rapid second click safely resets timer
  await new Promise((r) => setTimeout(r, 120));
  await app.press("id:wave2-copy-labeled");
  expect(app.texts().join("\n")).toContain("Copies:2");
  expect(app.texts().join("\n")).toContain("已复制");

  // Auto-reverts back to idle label after feedbackMs
  await app.waitUntil(() => app.texts().join("\n").includes("复制路径"));

  // Failure path shows errorLabel instead of check
  await app.press("id:wave2-toggle-copy-fail");
  await app.press("id:wave2-copy-labeled");
  await app.waitUntil(() => app.texts().join("\n").includes("复制失败"));

  // Icon-only button without errorLabel: success -> immediate failed re-click clears check instead of sticking
  await app.press("id:wave2-toggle-copy-fail");
  await app.press("id:wave2-copy-icon");
  await app.waitFor("id:wave2-copy-icon-checked");
  await app.press("id:wave2-toggle-copy-fail");
  await app.press("id:wave2-copy-icon");
  await app.waitUntil(() => !app.shows("id:wave2-copy-icon-checked"));
});

test("TextShimmer renders thinking shimmer and degrades cleanly under reduced motion", async () => {
  const app = await open(HARNESS, opts());
  expect(app.texts().join("\n")).toContain("等待模型响应 · 12s");

  // Reduced motion drops shimmer overlay to single static text
  await app.press("id:wave2-motion-reduced");
  await app.waitUntil(() => app.texts().filter((t) => t === "等待模型响应 · 12s").length === 1);

  await app.press("id:wave2-toggle-shimmer");
  expect(app.texts().filter((t) => t === "等待模型响应 · 12s").length).toBe(1);
});

test("ToastHost semantic durations and hover-pause auto-dismiss", async () => {
  expect(TOAST_SEMANTIC_DURATION).toEqual({ confirm: 2200, info: 3500, error: 5500 });
  expect(toastDurationFor("confirm")).toBe(2200);
  expect(toastDurationFor("info")).toBe(3500);
  expect(toastDurationFor("error")).toBe(5500);

  expect(resolveToastDuration({ tone: "success" })).toBe(2200);
  expect(resolveToastDuration({ tone: "info" })).toBe(3500);
  expect(resolveToastDuration({ tone: "error" })).toBe(5500);
  expect(resolveToastDuration({ tone: "warn" })).toBe(5500);
  expect(resolveToastDuration({ tone: "success", action: { label: "Undo", onPress: () => {} } })).toBe(5500);
  expect(resolveToastDuration({ tone: "info", kind: "confirm" })).toBe(2200);
  expect([2000, undefined, 6000, null].map(toastDuration)).toEqual([2400, 4200, 7000, null]);

  const app = await open(HARNESS, opts({ toastDurationMs: 250 }));
  await app.press("id:wave2-push-toast");
  await app.waitUntil(() => app.texts().join("\n").includes("已保存研究笔记"));

  // Enable hover pause and wait past timeout -> toast stays visible
  await app.press("id:wave2-hover-pause");
  await new Promise((r) => setTimeout(r, 340));
  await app.press("id:wave2-advance-toast");
  expect(app.texts().join("\n")).toContain("已保存研究笔记");

  // Release hover pause -> toast resumes countdown and dismisses
  await app.press("id:wave2-hover-pause");
  await new Promise((r) => setTimeout(r, 320));
  await app.press("id:wave2-advance-toast");
  await app.waitUntil(() => !app.texts().join("\n").includes("已保存研究笔记"));

  // Hover + manual dismiss of last toast must clear hover-pause lock for future toasts
  droneToast.resetForTests({ duration: 10, exitDuration: 10 });
  const manualId = droneToast.push({ title: "ManualClose", durationMs: 250 });
  droneToast.setHoverPaused(true);
  expect(droneToast.isPaused()).toBe(true);
  // Second toast pushed while hovered must keep pause active
  const secondId = droneToast.push({ title: "SecondWhileHovered", durationMs: 250 });
  expect(droneToast.isPaused()).toBe(true);
  droneToast.dismiss(manualId);
  droneToast.dismiss(secondId);
  await new Promise((r) => setTimeout(r, 30));
  droneToast.advanceNow();
  expect(droneToast.visible().length).toBe(0);
  expect(droneToast.isPaused()).toBe(false);
  droneToast.resetForTests();
});
