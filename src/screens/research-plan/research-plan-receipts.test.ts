import { expect, test } from "nsh/test";
import type {
  ResearchSwarmBoardPostSnapshot,
  ResearchSwarmMemberSnapshot,
  ResearchTicketSnapshot,
} from "../../client";
import {
  displayMemberId,
  goalHeadline,
  latestReceiptForMember,
  latestReceiptForTicket,
  normalizeMemberId,
  stepSubtitle,
} from "./research-plan-receipts";
import { isRunningStep } from "./ResearchPlanOverviewSection";
import { taintLabel } from "./taint-label";

function ticket(overrides: Partial<ResearchTicketSnapshot> & Pick<ResearchTicketSnapshot, "id">): ResearchTicketSnapshot {
  return {
    title: overrides.id,
    kind: "task",
    status: "running",
    deps: [],
    artifactDigests: [],
    reworkRound: 0,
    maxReworkRounds: 2,
    blindVisibility: "revealed",
    tainted: false,
    taintSources: [],
    updatedAt: "2026-12-17T08:00:00Z",
    ...overrides,
  };
}

function post(seq: number, overrides: Partial<ResearchSwarmBoardPostSnapshot>): ResearchSwarmBoardPostSnapshot {
  return {
    seq,
    authorId: "hic-scaffold",
    targetIds: [],
    kind: "progress",
    text: `post ${seq}`,
    createdAt: "2026-12-17T08:00:00Z",
    ...overrides,
  };
}

const MEMBERS: readonly ResearchSwarmMemberSnapshot[] = [
  {
    memberId: "hic-scaffold",
    displayName: "Hi-C",
    roleSummary: "负责 Hi-C 挂载",
    brief: "",
    ephemeral: true,
    status: "working",
    capabilities: { exec: true, egress: false },
    spawnedAt: "2026-12-17T07:50:00Z",
    updatedAt: "2026-12-17T08:00:00Z",
  },
];

test("member ids normalize for matching and fall back to the coordinator for display", () => {
  expect(normalizeMemberId(" @Hic-Scaffold ")).toBe("hic-scaffold");
  expect(normalizeMemberId(undefined)).toBe("");
  expect(displayMemberId("@busco-qc")).toBe("busco-qc");
  expect(displayMemberId("  ")).toBe("scheduler");
});

test("a running step's subtitle follows the newest receipt tagged with it, by seq not array order", () => {
  const t2 = ticket({ id: "T2", assigneeBotId: "@hic-scaffold", summary: "旧的步骤摘要" });
  const posts = [
    post(5, { ticketId: "T2", text: "最新：锚定率 99.1%" }),
    post(3, { ticketId: "T2", text: "较早：已锚定 12 条" }),
    post(9, { ticketId: "T9", text: "别的步骤" }),
    post(10, { ticketId: "T2", kind: "brief", text: "任务分工不算回执" }),
    post(11, { ticketId: "T2", text: "   " }),
  ];
  expect(latestReceiptForTicket(t2, posts)).toBe("最新：锚定率 99.1%");
  // The newest receipt wins over the step's own (stale) summary.
  expect(stepSubtitle(t2, posts, MEMBERS)).toBe("最新：锚定率 99.1%");
  // Why a step is stuck still comes first.
  expect(stepSubtitle({ ...t2, blockerReason: "等待人工裁决" }, posts, MEMBERS)).toBe("等待人工裁决");
});

test("untagged receipts of the assignee count; summary then role summary are the fallbacks", () => {
  const t2 = ticket({ id: "T2", assigneeBotId: "hic-scaffold" });
  expect(latestReceiptForTicket(t2, [post(4, { authorId: "@HIC-scaffold", text: "未关联步骤的进展" })])).toBe("未关联步骤的进展");
  // A receipt tagged with another step never borrows across steps.
  expect(latestReceiptForTicket(t2, [post(4, { ticketId: "T7", text: "T7 的回执" })])).toBe(undefined);
  expect(stepSubtitle({ ...t2, summary: "步骤摘要" }, [], MEMBERS)).toBe("步骤摘要");
  expect(stepSubtitle(t2, [], MEMBERS)).toBe("负责 Hi-C 挂载");
  expect(stepSubtitle(ticket({ id: "T3" }), [], MEMBERS)).toBe(undefined);
});

test("member receipts and the goal headline", () => {
  const posts = [post(1, { text: "第一条" }), post(6, { text: "第六条" }), post(7, { authorId: "busco-qc", text: "别人" })];
  expect(latestReceiptForMember("@hic-scaffold", posts)).toBe("第六条");
  expect(latestReceiptForMember("nobody", posts)).toBe(undefined);

  const brief = post(1, { authorId: "coordinator", kind: "brief", text: "并行完成挂载与完整性评估" });
  // Valid human-readable plan.title takes precedence over playbook/brief prompts.
  expect(goalHeadline("基因组挂载", [brief], MEMBERS)).toBe("基因组挂载");
  expect(goalHeadline("Genome assembly", [brief], MEMBERS)).toBe("Genome assembly");
  // Empty or slug-like plan IDs fall back to a clean summary from the brief.
  expect(goalHeadline("e2e-readonly-2tickets", [brief], MEMBERS)).toBe("并行完成挂载与完整性评估");
  expect(goalHeadline("", [{ ...brief, text: "## Playbook Step 1\nLong template details" }], [])).toBe("Playbook Step 1");
  expect(goalHeadline("e2e-readonly-2tickets", [], [])).toBe("e2e-readonly-2tickets");
});

test("only done and superseded steps leave the running list", () => {
  expect(isRunningStep(ticket({ id: "a", status: "done" }))).toBe(false);
  expect(isRunningStep(ticket({ id: "b", status: "invalidated" }))).toBe(false);
  for (const status of ["pending", "ready", "claimed", "running", "parked", "blocked", "failed"] as const) {
    expect(isRunningStep(ticket({ id: status, status }))).toBe(true);
  }
});

test("taint labels keep the same state/freeze composition with plain wording", () => {
  expect(taintLabel(true, true)).toBe("含外部未确认输入");
  expect(taintLabel(false, false)).toBe("Verified Input");
  expect(taintLabel(false, true, "ev-plan-42 #a1b2c3d4")).toBe("参数已核实 · 已锁定 · ev-plan-42 #a1b2c3d4");
  expect(taintLabel(true, false, "")).toBe("Unverified External Input · Locked");
});
