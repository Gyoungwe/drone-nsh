import { expect, open, test } from "nsh/test";
import type { ResearchTicketSnapshot } from "../../client";
import { motionAllowed, setReducedMotionOverrideForTests } from "../../motion/env";
import { groupActivity, isRunningStep, stepActivity } from "./StepActivity";

function ticket(status: ResearchTicketSnapshot["status"]): ResearchTicketSnapshot {
  return {
    id: status, title: status, status, kind: "task", deps: [], artifactDigests: [],
    reworkRound: 0, maxReworkRounds: 2, blindVisibility: "revealed",
    tainted: false, taintSources: [], updatedAt: "2026-12-16T10:00:00Z",
  };
}

test("only executing rows and groups with an executing row use the native spinner", () => {
  const idle = (["pending", "ready", "parked", "claimed", "blocked", "failed", "done", "invalidated"] as const).map(ticket);
  expect(groupActivity([])).toBe("waiting");
  expect(groupActivity(idle)).toBe("waiting");
  for (const row of idle) {
    expect(isRunningStep(row)).toBe(false);
    expect(stepActivity(row.status)).not.toBe("running");
  }
  expect(groupActivity([...idle, ticket("running")])).toBe("running");
  expect(groupActivity([ticket("running")], () => true)).toBe("waiting");
  expect(groupActivity([ticket("running"), ticket("claimed")], (t) => t.status === "running")).toBe("waiting");
  expect(stepActivity("running")).toBe("running");
  expect(stepActivity("running", true)).toBe("alert");
  expect(stepActivity("claimed")).toBe("claimed");
  for (const status of ["pending", "ready", "queued", "parked"] as const) {
    expect(stepActivity(status)).toBe("waiting");
  }
  expect(stepActivity("failed")).toBe("alert");
  expect(stepActivity("blocked")).toBe("alert");
  expect(stepActivity("done")).toBe("done");
  expect(stepActivity("completed")).toBe("done");
});

test("reduced motion disables the spinner loop so BusySpinner falls back to a static open arc", () => {
  try {
    setReducedMotionOverrideForTests(true);
    expect(motionAllowed()).toBe(false);
    setReducedMotionOverrideForTests(false);
    expect(motionAllowed()).toBe(true);
  } finally {
    setReducedMotionOverrideForTests(null);
  }
});

test("mixed overview has one running row plus its header and a static blocker", async () => {
  const app = await open("../../../tests/harnesses/screens/research-plan/__research_plan_harness__.tsx",
    { width: 1120, height: 820, platform: "macos" });
  await app.waitFor("id:swarm-step-branches");
  expect(app.count("id:step-arc-running")).toBe(2);
  expect(app.count("id:step-arc-alert")).toBe(1);
  expect(app.texts().join("\n")).toContain("阻塞待决");
  expect(app.shows("id:ticket-blind-banner-T5")).toBe(true);
  expect(app.texts().join("\n")).not.toContain("SECRET_");
});
