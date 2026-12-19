import { expect, open, test } from "nsh/test";
import {
  normalizeResearchPlanSnapshot,
  parseResearchPlanUpdatedEvent,
} from "../../client";

const HARNESS = "../../../tests/harnesses/screens/research-plan/__swarm_board_members_harness__.tsx";

test("normalizeResearchPlanSnapshot preserves members, boardPosts, redactedBoardPostCount and guards blind member childSessionId", () => {
  const raw = {
    planId: "plan-norm-1",
    title: "Dynamic Swarm Plan",
    status: "active",
    storageBackend: "sqlite",
    rootBudgetUsed: 1000,
    rootBudgetLimit: 50000,
    createdAt: "2026-12-17T07:50:00Z",
    updatedAt: "2026-12-17T07:59:00Z",
    redactedBoardPostCount: 3,
    tickets: [
      {
        id: "T_BLIND",
        title: "Blind Review",
        kind: "blind_review",
        status: "running",
        blindVisibility: "isolated",
        deps: [],
        artifactDigests: [],
        reworkRound: 0,
        maxReworkRounds: 2,
        tainted: false,
        taintSources: [],
        updatedAt: "2026-12-17T07:59:00Z",
      },
    ],
    members: [
      {
        memberId: "hic-scaffold",
        displayName: "Hi-C 挂载",
        roleSummary: "染色体挂载",
        brief: "执行挂载并校验",
        ephemeral: true,
        status: "working",
        capabilities: { exec: true, egress: false },
        currentTicketId: "T_OPEN",
        childSessionId: "child-ok-1",
        spawnedAt: "2026-12-17T07:50:00Z",
        updatedAt: "2026-12-17T07:59:00Z",
      },
      {
        memberId: "blind-verifier",
        displayName: "盲审复核",
        roleSummary: "隔离复核",
        brief: "独立盲审",
        ephemeral: true,
        status: "working",
        capabilities: { exec: false, egress: false },
        currentTicketId: "T_BLIND",
        childSessionId: "secret-child-should-be-stripped",
        spawnedAt: "2026-12-17T07:55:00Z",
        updatedAt: "2026-12-17T07:59:00Z",
      },
    ],
    boardPosts: [
      {
        seq: 7,
        authorId: "hic-scaffold",
        authorName: "Hi-C 挂载",
        targetIds: ["coordinator"],
        kind: "handoff",
        ticketId: "T_OPEN",
        text: "挂载完成",
        artifacts: [{ path: "runs/final.fa", sha256: "abcdef1234567890" }],
        createdAt: "2026-12-17T07:59:00Z",
      },
    ],
  };

  const snap = normalizeResearchPlanSnapshot(raw)!;
  expect(snap.redactedBoardPostCount).toBe(3);
  expect(snap.members?.length).toBe(2);
  expect(snap.members?.[0]?.childSessionId).toBe("child-ok-1");
  // Blind-review isolated ticket member must have childSessionId stripped during normalization
  expect(snap.members?.[1]?.childSessionId).toBeUndefined();
  expect(snap.boardPosts?.length).toBe(1);
  expect(snap.boardPosts?.[0]?.seq).toBe(7);
  expect(snap.boardPosts?.[0]?.targetIds).toEqual(["coordinator"]);

  const parsed = parseResearchPlanUpdatedEvent({
    type: "researchPlan.updated",
    planId: "plan-norm-1",
    plan: raw,
  });
  expect(parsed?.plan.members?.length).toBe(2);
  expect(parsed?.plan.boardPosts?.length).toBe(1);
  expect(parsed?.plan.redactedBoardPostCount).toBe(3);
});

test("normalizeResearchPlanSnapshot fail-closes board posts tied to unrevealed blind-review tickets", () => {
  const ticket = (id: string, status: string, blindVisibility: string) => ({
    id, title: id, kind: "task", status, blindVisibility, deps: [], artifactDigests: [],
    reworkRound: 0, maxReworkRounds: 2, tainted: false, taintSources: [], updatedAt: "2026-12-17T07:59:00Z",
  });
  const post = (seq: number, extra: Record<string, unknown>) => ({
    seq, authorId: "verifier", targetIds: [], kind: "review", text: `draft-${seq}`, createdAt: "2026-12-17T07:59:00Z", ...extra,
  });
  const snap = normalizeResearchPlanSnapshot({
    planId: "plan-blind-posts",
    title: "Blind posts",
    status: "active",
    rootBudgetUsed: 0,
    rootBudgetLimit: 0,
    redactedBoardPostCount: 1,
    tickets: [ticket("T_BLIND", "running", "isolated"), ticket("T_DONE", "done", "isolated"), ticket("T_OPEN", "running", "revealed")],
    boardPosts: [
      post(1, { ticketId: "T_BLIND" }),
      post(2, { ticketId: "T_OPEN", isolated: true }),
      post(3, { isolated: true }),
      post(4, { ticketId: "T_DONE", isolated: true }),
      post(5, { ticketId: "T_OPEN" }),
    ],
  })!;
  expect(snap.boardPosts?.map((p) => p.seq)).toEqual([4, 5]);
  expect(snap.boardPosts?.some((p) => p.text.includes("draft-1"))).toBe(false);
  // Host count (1) plus the 3 posts the client guard withheld.
  expect(snap.redactedBoardPostCount).toBe(4);
});

test("open member sub-session closes when a live push moves the member onto an unrevealed blind-review ticket", async () => {
  const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
  await app.waitFor("id:sbm-harness");
  await app.press("id:mode-panel");
  await app.waitFor("id:research-plan-summary");
  await app.press("id:rp-tab-members");
  await app.waitFor("id:swarm-member-inspect-hic-scaffold");
  await app.press("id:swarm-member-inspect-hic-scaffold");
  await app.waitFor("id:research-plan-child-view");

  await app.press("id:emit-blind-reassign");
  await app.waitUntil(() => !app.shows("id:research-plan-child-view"));
  await app.waitFor("id:swarm-members-view");
  expect(app.shows("id:swarm-member-inspect-hic-scaffold")).toBe(false);
  expect(app.shows("id:swarm-member-blind-badge-hic-scaffold")).toBe(true);
});

test("SwarmBoardFeed, SwarmMembersView, 4-page ResearchPlanPanel & SwarmSideDockPane full interactive flows", async () => {
  const app = await open(HARNESS, { width: 1200, height: 820, platform: "macos" });
  await app.waitFor("id:sbm-harness");

  // 1. Board: newest receipt first, member capsules, step titles instead of ids, redaction notice.
  await app.waitFor("id:swarm-board-feed");
  const boardText = app.texts().join("\n");
  expect(boardText).toContain("coordinator");
  expect(boardText).toContain("→ hic-scaffold, busco-qc");
  expect(boardText).toContain("#1 · ");
  expect(boardText).toContain("#3 · ");
  expect(boardText).toContain("进展回执");
  expect(boardText).toContain("已交付可接手");
  expect(boardText).toContain("busco_summary.json · 12345678");
  expect(boardText).toContain("Hi-C 染色体挂载");
  expect(boardText.indexOf("#3 · ")).toBeLessThan(boardText.indexOf("#1 · "));
  expect(app.shows("id:swarm-board-redaction-banner")).toBe(true);
  expect(boardText).toContain("另有 2 份独立核验中间底稿暂不公开");

  // 2. Members: latest receipt per member, no id/name duplication, blind isolation & inspect callback.
  await app.press("id:mode-members");
  await app.waitFor("id:swarm-members-view");
  const membersText = app.texts().join("\n");
  expect(membersText).toContain("Hi-C 挂载工程师");
  expect(membersText).toContain("已完成 12 条染色体锚定，正在生成接触矩阵热图。");
  expect(membersText).toContain("BUSCO 完整性达到 98.4%，报告已归档，可继续挂载。");
  expect(membersText).not.toContain("SECRET");
  expect(app.shows("id:swarm-member-inspect-blind-verifier")).toBe(false);
  expect(app.shows("id:swarm-member-blind-badge-blind-verifier")).toBe(true);
  expect(membersText).toContain("独立核验进行中，完成后公开详情");
  await app.press("id:swarm-member-inspect-hic-scaffold");
  expect(app.texts()).toContain("inspected:hic-scaffold");

  // 3. Panel: overview first, running step subtitle follows the newest receipt of that step.
  await app.press("id:mode-panel");
  await app.waitFor("id:research-plan-summary");
  expect(app.shows("id:research-plan-live-badge")).toBe(true);
  await app.waitFor("id:swarm-overview-banner");
  expect(app.texts().join("\n")).toContain("请并行完成 Hi-C 挂载与 BUSCO 完整性基线评估。");
  expect(app.shows("id:research-ticket-row-T2")).toBe(true);
  expect(app.shows("id:research-ticket-row-T1")).toBe(false);
  expect(app.shows("id:ticket-blind-banner-T3")).toBe(true);
  expect(app.texts().join("\n")).toContain("已完成 12 条染色体锚定，正在生成接触矩阵热图。");

  await app.press("id:emit-live-post");
  await app.waitUntil(() => app.texts().join("\n").includes("挂载锚定率 99.1% 达标"));
  expect(app.texts().join("\n")).not.toContain("已完成 12 条染色体锚定，正在生成接触矩阵热图。");

  // Completed steps stay folded until asked for.
  await app.press("id:research-plan-completed-toggle");
  await app.waitFor("id:research-plan-completed-list");
  expect(app.shows("id:research-ticket-row-T1")).toBe(true);

  await app.press("id:rp-tab-board");
  await app.waitFor("id:swarm-board-feed");
  expect(app.shows("id:swarm-board-post-4")).toBe(true);
  await app.press("id:rp-tab-members");
  await app.waitFor("id:swarm-members-view");
  await app.press("id:rp-tab-graph");
  await app.waitFor("id:research-dependency-graph");
  await app.press("id:dag-node-T2");
  expect(app.texts().join("\n")).toContain("挂载锚定率 99.1% 达标");
  expect(app.texts().join("\n")).not.toContain("流水线");
  await app.press("id:dag-node-T3");
  expect(app.shows("id:dag-open-session-T3")).toBe(false);
  await app.press("id:rp-tab-overview");
  await app.waitFor("id:swarm-overview-banner");

  // 4. ActiveSwarmPill + side dock (opens on the overview) beside a live conversation.
  await app.press("id:mode-dock");
  await app.waitFor("id:active-swarm-pill");
  expect(app.texts().join("\n")).toContain("3 临时蜂 · 4 条动态");
  expect(app.shows("id:swarm-side-dock-pane")).toBe(false);
  expect(app.shows("id:dock-conversation-alive")).toBe(true);

  await app.press("id:active-swarm-pill");
  await app.waitFor("id:swarm-side-dock-pane");
  await app.waitFor("id:swarm-overview-banner");
  expect(app.texts().join("\n")).toContain("任务协作面板");
  expect(app.texts()).toContain("sync:2:1");
  expect(app.shows("id:dock-conversation-alive")).toBe(true);
  expect(app.shows("id:swarm-dock-live-badge")).toBe(true);

  await app.press("id:swarm-dock-expand");
  expect(app.texts()).toContain("expand:1");

  await app.press("id:swarm-dock-close");
  await app.waitUntil(() => !app.shows("id:swarm-side-dock-pane"));
  expect(app.shows("id:dock-conversation-alive")).toBe(true);

  // No framework jargon on any page.
  for (const word of ["Swarm 实时看板", "流水线", "运行时", "管道", "stdio", "JSONL", "SQLite"]) {
    expect(app.texts().join("\n")).not.toContain(word);
  }
});
