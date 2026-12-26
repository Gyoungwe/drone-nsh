import { createMockFixtureDriver } from "../../tests/mocks";
import { signal } from "nsh";
import { expect, test } from "nsh/test";
import { createDroneClient, type ScheduleEntry, type ComputeHost, type ComputeJob, type BotSquadronMember } from "../client";
import { isCompactWidth } from "../theme/page";
import { fieldStyle } from "../primitives/fields";
import { textStats } from "../text";
import { interpolate } from "../i18n";
import { createOpsActions } from "./ops/actions";
import { mapJobState } from "./ops/job-state";

test("page and shell use the M3 compact (< 600pt) boundary", () => {
  expect([598, 599, 600, 840].map(isCompactWidth)).toEqual([true, true, false, false]);
  const compact = fieldStyle({ density: "compact" });
  expect("height" in compact && compact.height).toBe(32);
  expect("height" in fieldStyle({ multiline: true })).toBe(false);
  expect(mapJobState("cancelled").tone).toBe("warn");
});

test("text stats distinguish terminal lines without changing UTF-16 counts", () => {
  expect(textStats("", "keep")).toEqual({ lines: 0, chars: 0 });
  expect(textStats("\n", "drop-one")).toEqual({ lines: 0, chars: 1 });
  expect(textStats("🐝\n", "keep")).toEqual({ lines: 2, chars: 3 });
  expect(textStats("🐝\n\n", "drop-one")).toEqual({ lines: 2, chars: 4 });
  expect(interpolate("{n}/{n}/{missing}", { n: 0 })).toBe("0/0/{missing}");
});

test("both ops surfaces roll back failed toggles and propagate failure", async () => {
  const client = createMockFixtureDriver();
  client.ops.updateSchedule = async () => { throw new Error("offline"); };
  const schedules = signal<ScheduleEntry[]>([
    { id: "daily", botId: "bee", title: "Research", enabled: true, rhythm: "daily", nextRunAt: "" },
  ]);
  const actions = createOpsActions({ client }, {
    schedules, jobs: signal<ComputeJob[]>([]), hosts: signal<ComputeHost[]>([]), bots: signal<BotSquadronMember[]>([]),
  });
  const pending = actions.handleToggleSchedule("daily", false);
  expect(schedules()[0]!.enabled).toBe(false);
  expect(await pending.then(() => "resolved", error => error.message)).toBe("offline");
  expect(schedules()[0]!.enabled).toBe(true);
});

test("ops actions scope pending locks and drop stale writes after client switch or lifecycle epoch change", async () => {
  let rejectToggleA!: (err: Error) => void;
  let resolveCreateA!: (entry: ScheduleEntry) => void;
  const clientA = createMockFixtureDriver();
  clientA.ops.updateSchedule = () => new Promise((_, reject) => { rejectToggleA = reject; });
  clientA.ops.createSchedule = () => new Promise(resolve => { resolveCreateA = resolve; });

  const clientB = createMockFixtureDriver();
  let bToggleCalls = 0;
  clientB.ops.updateSchedule = async (id, patch) => {
    bToggleCalls += 1;
    return { id, botId: "bee", title: "Research", enabled: Boolean(patch.enabled), rhythm: "daily", nextRunAt: "" };
  };

  let epoch = 1;
  const props = { client: clientA, epoch: () => epoch };
  const schedules = signal<ScheduleEntry[]>([
    { id: "daily", botId: "bee", title: "Research", enabled: true, rhythm: "daily", nextRunAt: "" },
  ]);
  const actions = createOpsActions(props, {
    schedules, jobs: signal<ComputeJob[]>([]), hosts: signal<ComputeHost[]>([]), bots: signal<BotSquadronMember[]>([]),
  });

  // Start pending toggle and create on clientA
  const toggleA = actions.handleToggleSchedule("daily", false);
  const createA = actions.handleCreateSchedule({ botId: "bee", title: "Stale", rhythm: "daily" });

  // Switch client to clientB before clientA settles
  props.client = clientB;
  schedules.set([{ id: "daily", botId: "bee", title: "Research", enabled: true, rhythm: "daily", nextRunAt: "" }]);

  // ClientB toggle must not be blocked by clientA's pending lock
  await actions.handleToggleSchedule("daily", false);
  expect(bToggleCalls).toBe(1);
  expect(schedules()[0]!.enabled).toBe(false);

  // Late settlement from clientA must not corrupt clientB's schedules
  rejectToggleA(new Error("stale-offline"));
  resolveCreateA({ id: "stale", botId: "bee", title: "Stale", enabled: true, rhythm: "daily", nextRunAt: "" });
  await Promise.all([toggleA, createA]);
  expect(schedules().map(s => s.id)).toEqual(["daily"]);
  expect(schedules()[0]!.enabled).toBe(false);

  // Same client, but lifecycle epoch advances (e.g. OpsDrawer closed/reopened or unmounted)
  let rejectToggleB!: (err: Error) => void;
  clientB.ops.updateSchedule = () => new Promise((_, reject) => { rejectToggleB = reject; });
  const staleSameClient = actions.handleToggleSchedule("daily", true);
  epoch += 1;
  // Fresh reload sets enabled = false
  schedules.set([{ id: "daily", botId: "bee", title: "Research", enabled: false, rhythm: "daily", nextRunAt: "" }]);
  rejectToggleB(new Error("late-failure"));
  // Stale rejection after epoch change must not throw or roll back fresh state
  expect(await staleSameClient.then(() => "ignored", e => e.message)).toBe("ignored");
  expect(schedules()[0]!.enabled).toBe(false);
});
