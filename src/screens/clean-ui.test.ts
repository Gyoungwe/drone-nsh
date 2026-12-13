import { signal } from "nsh";
import { expect, test } from "nsh/test";
import { createDroneClient, type ScheduleEntry, type ComputeHost, type ComputeJob, type BotSquadronMember } from "../client";
import { isCompactWidth } from "../theme/page";
import { fieldStyle } from "../primitives/fields";
import { textStats } from "../text";
import { interpolate } from "../i18n";
import { createOpsActions } from "./ops/actions";
import { mapJobState } from "./ops/job-state";

test("page and shell use the same 800 point boundary", () => {
  expect([759, 760, 799, 800].map(isCompactWidth)).toEqual([true, true, true, false]);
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
  const client = createDroneClient({ kind: "mock" });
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
