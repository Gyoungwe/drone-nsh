import { expect, test } from "nsh/test";
import type { DroneClient, PermissionRequest, SessionDetail } from "../../client";
import { setLanguage } from "../../i18n";
import { buildApprovalDisplay, type ApprovalRequestInput } from "./approval-display";
import { createReviews, formatReviewError, isStaleApprovalError } from "./ReviewDialogs";

function makeMcpRequest(id: string, action: string = "command", extra?: Partial<ApprovalRequestInput>): ApprovalRequestInput {
  return {
    requestId: id,
    sessionId: "sess-mcp-01",
    action,
    subject: "mcp__tooluniverse__execute_tool",
    risk: "high",
    notes: "MCP tool mcp__tooluniverse__execute_tool is marked destructive (destructiveHint=true) and requires session-scoped human approval.",
    ...extra,
  };
}

function makeFakeClient(getPending: () => PermissionRequest[]): DroneClient {
  return {
    sessions: {
      async get(sessionId: string): Promise<SessionDetail> {
        return {
          meta: {
            id: sessionId,
            title: "MCP Test",
            cwd: "/tmp",
            botId: "bee",
            running: false,
            updatedAt: Date.now(),
          },
          messages: [],
          context: { usedTokens: 0, maxTokens: 128000, ratio: 0 },
          pendingPermissions: getPending(),
        } as unknown as SessionDetail;
      },
    },
  } as unknown as DroneClient;
}

test("I664: 3 queued MCP approvals close cleanly with zero dead cards when session allow resolves all 3", async () => {
  const reviews = createReviews();
  const r1 = makeMcpRequest("perm-mcp-1");
  const r2 = makeMcpRequest("perm-mcp-2");
  const r3 = makeMcpRequest("perm-mcp-3");
  const client = makeFakeClient(() => []);

  for (const req of [r1, r2, r3]) {
    reviews.receive({ type: "permission_request", request: req }, req.sessionId, client);
  }
  expect(reviews.pending().length).toBe(3);

  await reviews.submit(
    r1,
    async () => {
      reviews.receive({ type: "permission_resolved", requestId: r1.requestId, decision: "session" }, r1.sessionId, client);
      reviews.receive({ type: "permission_resolved", requestId: r2.requestId, decision: "session" }, r2.sessionId, client);
      reviews.receive({ type: "permission_resolved", requestId: r3.requestId, decision: "session" }, r3.sessionId, client);
    },
    { client, reconcileAfter: true },
  );

  expect(reviews.pending().length).toBe(0);
  expect(reviews.processed()).toBe(0);
  expect(reviews.busy()).toBe(false);
  expect(reviews.failed()).toBe(false);
  expect(reviews.errorMessage()).toBeNull();
});

test("I664: session allow reconciles remaining queue from server when sibling permission_resolved events are omitted", async () => {
  const reviews = createReviews();
  const r1 = makeMcpRequest("perm-sync-1");
  const r2 = makeMcpRequest("perm-sync-2");
  const bashReq: PermissionRequest = {
    requestId: "perm-bash-3",
    sessionId: "sess-mcp-01",
    action: "command",
    subject: "bash: ls -la",
    risk: "high",
  };
  let serverPending: PermissionRequest[] = [r1, r2, bashReq];
  const client = makeFakeClient(() => serverPending);

  for (const req of serverPending) {
    reviews.receive({ type: "permission_request", request: req }, req.sessionId, client);
  }
  expect(reviews.pending().length).toBe(3);

  await reviews.submit(
    r1,
    async () => {
      // Backend auto-approved r1 & r2 but did not emit permission_resolved for r2
      serverPending = [bashReq];
    },
    { client, reconcileAfter: true },
  );

  expect(reviews.pending().length).toBe(1);
  expect(reviews.pending()[0]?.requestId).toBe("perm-bash-3");
  expect(reviews.failed()).toBe(false);
  expect(reviews.busy()).toBe(false);
});

test("I664: NOT_FOUND / Approval expired dead card auto-evicts and reconciles without showing generic retry error", async () => {
  const reviews = createReviews();
  const dead1 = makeMcpRequest("perm-dead-1");
  const dead2 = makeMcpRequest("perm-dead-2");
  const alive: PermissionRequest = {
    requestId: "perm-alive-3",
    sessionId: "sess-mcp-01",
    action: "command",
    subject: "ls -la",
    risk: "high",
  };
  const client = makeFakeClient(() => [alive]);

  for (const req of [dead1, dead2, alive]) {
    reviews.receive({ type: "permission_request", request: req }, req.sessionId, client);
  }
  expect(reviews.pending().length).toBe(3);

  await reviews.submit(
    dead1,
    async () => {
      throw Object.assign(new Error("Approval expired"), { code: "NOT_FOUND" });
    },
    { client },
  );

  expect(reviews.pending().length).toBe(1);
  expect(reviews.pending()[0]?.requestId).toBe("perm-alive-3");
  expect(reviews.failed()).toBe(false);
  expect(reviews.errorMessage()).toBeNull();
  expect(reviews.busy()).toBe(false);
});

test("I664: real backend error surfaces readable reason instead of swallowing it and keeps retry enabled", async () => {
  setLanguage("zh");
  const reviews = createReviews();
  const req = makeMcpRequest("perm-err-1");
  const client = makeFakeClient(() => [req]);
  reviews.receive({ type: "permission_request", request: req }, req.sessionId, client);

  await reviews.submit(
    req,
    async () => {
      throw new Error("Policy service unavailable");
    },
    { client },
  );

  expect(reviews.pending().length).toBe(1);
  expect(reviews.busy()).toBe(false);
  expect(reviews.failed()).toBe(true);
  expect(reviews.errorMessage()).toContain("Policy service unavailable");
  expect(isStaleApprovalError(new Error("Approval expired"))).toBe(true);
  expect(formatReviewError(Object.assign(new Error("timeout"), { code: "TIMEOUT" }), true)).toContain("等待时间过长");
});

test("I664: mcp__tooluniverse__execute_tool renders as MCP tool call across command/other/tool actions while real bash stays local terminal command", () => {
  for (const action of ["command", "other", "tool"] as const) {
    const model = buildApprovalDisplay(makeMcpRequest(`perm-${action}`, action), true);
    expect(model.kind).toBe("mcp");
    expect(model.actionLabel).toBe("MCP 工具调用");
    expect(model.title).toBe("调用 MCP 工具 tooluniverse / execute_tool");
    expect(model.title).not.toContain("执行本地终端命令");
    expect(model.command).toBe("mcp__tooluniverse__execute_tool");
    expect(model.commandLabel).toBe("工具名称 · 1 行");
    expect(model.commandLabel).not.toContain("终端命令");
    expect(model.meta.find((m) => m.key === "tool")?.value).toBe("mcp__tooluniverse__execute_tool");
  }

  // With nested tool_name in args JSON
  const withArgs = buildApprovalDisplay(
    makeMcpRequest("perm-args", "command", {
      args: { tool_name: "openalex_search_works", arguments: { query: "spatial transcriptomics" } },
    }),
    true,
  );
  expect(withArgs.kind).toBe("mcp");
  expect(withArgs.title).toBe("调用 MCP 工具 tooluniverse / openalex_search_works");
  expect(withArgs.commandLabel).toContain("调用参数");
  expect(withArgs.commandLabel).not.toContain("终端命令");
  expect(withArgs.command).toContain("openalex_search_works");
  expect(withArgs.secondaryCommand).toBeUndefined();

  // English labels
  const enModel = buildApprovalDisplay(makeMcpRequest("perm-en", "command"), false);
  expect(enModel.actionLabel).toBe("MCP tool call");
  expect(enModel.title).toBe("Call MCP tool tooluniverse / execute_tool");
  expect(enModel.commandLabel).toBe("Tool name · 1 line");

  // Real bash command still renders as local terminal command
  const bashModel = buildApprovalDisplay({
    requestId: "perm-bash",
    sessionId: "sess-mcp-01",
    action: "command",
    subject: "bash: rm -rf ./tmp-cache",
    risk: "high",
  }, true);
  expect(bashModel.kind).toBe("command");
  expect(bashModel.actionLabel).toBe("执行命令");
  expect(bashModel.title).toBe("执行本地终端命令");
  expect(bashModel.commandLabel).toBe("终端命令 · 1 行");
});
