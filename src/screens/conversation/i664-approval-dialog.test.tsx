import { expect, test } from "nsh/test";
import type { AskRequest, DroneClient, PermissionRequest, SessionDetail } from "../../client";
import { setLanguage } from "../../i18n";
import { buildApprovalDisplay, type ApprovalRequestInput } from "./approval-display";
import { parseMcpToolName } from "./approval-mcp";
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

test("I664 security: isStaleApprovalError rejects non-approval NOT_FOUND, 401/403, 5xx, and timeouts without evicting active cards", async () => {
  // True positives matching backend ops.approveAction / sessions.respondAsk contracts
  expect(isStaleApprovalError(Object.assign(new Error("Approval expired"), { code: "NOT_FOUND" }))).toBe(true);
  expect(isStaleApprovalError(Object.assign(new Error("Ask request not found: ask-1"), { code: "NOT_FOUND" }))).toBe(true);
  expect(isStaleApprovalError(new Error("Permission request already resolved"))).toBe(true);
  expect(isStaleApprovalError(Object.assign(new Error("gone"), { code: "APPROVAL_EXPIRED" }))).toBe(true);
  expect(isStaleApprovalError(new Error("该审批请求已过期"))).toBe(true);

  // Must NEVER false-positive on unrelated NOT_FOUND, auth, 5xx, or timeout errors
  const nonStaleErrors = [
    Object.assign(new Error("Session missing"), { code: "NOT_FOUND" }),
    Object.assign(new Error("Unknown MCP server: tooluniverse"), { code: "NOT_FOUND" }),
    Object.assign(new Error("Target path does not exist"), { code: "NOT_FOUND" }),
    Object.assign(new Error(""), { code: "NOT_FOUND" }),
    Object.assign(new Error("Approval expired"), { code: "FORBIDDEN", status: 403 }),
    Object.assign(new Error("Token expired"), { code: "UNAUTHORIZED", status: 401 }),
    Object.assign(new Error("Permission denied: resource not found"), { code: "PERMISSION_DENIED" }),
    Object.assign(new Error("Upstream 503 not found"), { code: "SERVICE_UNAVAILABLE", status: 503 }),
    Object.assign(new Error("Request timed out"), { code: "TIMEOUT", status: 408 }),
    new Error("HTTP 404 Not Found"),
    new Error("Session expired"),
    new Error("登录已过期"),
  ];
  for (const err of nonStaleErrors) {
    expect(isStaleApprovalError(err)).toBe(false);
  }

  // Active high-risk card must remain pending when RPC fails with non-approval NOT_FOUND or FORBIDDEN
  const reviews = createReviews();
  const req = makeMcpRequest("perm-keep-alive");
  const client = makeFakeClient(() => []);
  reviews.receive({ type: "permission_request", request: req }, req.sessionId, client);

  await reviews.submit(
    req,
    async () => {
      throw Object.assign(new Error("Session missing"), { code: "NOT_FOUND" });
    },
    { client },
  );
  expect(reviews.pending().length).toBe(1);
  expect(reviews.pending()[0]?.requestId).toBe("perm-keep-alive");
  expect(reviews.busy()).toBe(false);
  expect(reviews.failed()).toBe(true);
});

test("I664 security: multi-session isolation, async race protection, malformed/failing sessions.get, and concurrent submit guards", async () => {
  const reviews = createReviews();
  const reqA1 = makeMcpRequest("perm-a1", "command", { sessionId: "sess-A" });
  const reqA2 = makeMcpRequest("perm-a2", "command", { sessionId: "sess-A" });
  const reqB1 = makeMcpRequest("perm-b1", "command", { sessionId: "sess-B" });
  const reqANew = makeMcpRequest("perm-a-new", "command", { sessionId: "sess-A" });
  const askA: AskRequest = {
    requestId: "ask-a1",
    sessionId: "sess-A",
    title: "Confirm",
    questions: [{ id: "q1", prompt: "Proceed?", options: ["Yes", "No"] }],
  };

  let resolveGet!: (detail: SessionDetail) => void;
  let getCalls = 0;
  const raceClient = {
    sessions: {
      get: (sessionId: string) => {
        getCalls++;
        return new Promise<SessionDetail>((resolve) => {
          resolveGet = resolve;
          void sessionId;
        });
      },
    },
  } as unknown as DroneClient;

  // Populate sess-A (2 perms + 1 ask) and sess-B (1 perm)
  reviews.receive({ type: "permission_request", request: reqA1 }, "sess-A", raceClient);
  reviews.receive({ type: "permission_request", request: reqA2 }, "sess-A", raceClient);
  reviews.receive({ type: "ask_request", request: askA }, "sess-A", raceClient);
  reviews.receive({ type: "permission_request", request: reqB1 }, "sess-B", raceClient);
  expect(reviews.pending().length).toBe(4);

  // Double-click guard + in-flight reconciliation lock
  let sendCount = 0;
  const submitPromise = reviews.submit(
    reqA1,
    async () => {
      sendCount++;
    },
    { client: raceClient, reconcileAfter: true },
  );
  // Concurrent click while busy is ignored
  await reviews.submit(reqA1, async () => { sendCount++; }, { client: raceClient });
  expect(sendCount).toBe(1);

  // Wait a microtask so syncFromServer starts and holds busy while sessions.get("sess-A") is in-flight
  await Promise.resolve();
  await Promise.resolve();
  expect(getCalls).toBe(1);
  expect(reviews.busy()).toBe(true);
  // Clicking reqA2 while reconciliation is in-flight is blocked
  await reviews.submit(reqA2, async () => { sendCount++; }, { client: raceClient });
  expect(sendCount).toBe(1);

  // Brand-new approval arrives for sess-A AFTER sessions.get("sess-A") was issued
  reviews.receive({ type: "permission_request", request: reqANew }, "sess-A", raceClient);

  // Stale snapshot for sess-A resolves with empty pendingPermissions (and omits pendingAsks)
  resolveGet({
    meta: { id: "sess-A", title: "A", cwd: "/tmp", botId: "bee", running: false, updatedAt: Date.now() },
    messages: [],
    context: { usedTokens: 0, maxTokens: 128000, ratio: 0 },
    pendingPermissions: [],
  } as unknown as SessionDetail);
  await submitPromise;

  // reqA2 (pre-snapshot dead card in sess-A) pruned; reqANew (post-snapshot), askA (field omitted), and reqB1 (foreign session) preserved!
  const remainingIds = reviews.pending().map((item) => item.requestId);
  expect(remainingIds).not.toContain("perm-a2");
  expect(remainingIds).toContain("perm-a-new");
  expect(remainingIds).toContain("ask-a1");
  expect(remainingIds).toContain("perm-b1");
  expect(reviews.busy()).toBe(false);

  // Malformed or mismatched snapshots and failing sessions.get must NEVER corrupt the queue
  reviews.restore(null as unknown as SessionDetail);
  reviews.restore({} as unknown as SessionDetail);
  reviews.restore({
    meta: { id: "sess-WRONG", title: "Wrong", cwd: "/tmp", botId: "bee", running: false, updatedAt: Date.now() },
    pendingPermissions: [],
  } as unknown as SessionDetail);
  reviews.restore({
    meta: { id: "sess-A", title: "A", cwd: "/tmp", botId: "bee", running: false, updatedAt: Date.now() },
    pendingPermissions: "corrupted" as unknown as PermissionRequest[],
  } as unknown as SessionDetail);
  expect(reviews.pending().map((item) => item.requestId)).toEqual(remainingIds);

  // Stale-closure submit on non-head item (askA) must be ignored
  let nonHeadSent = 0;
  await reviews.submit(askA, async () => { nonHeadSent++; }, { client: raceClient });
  expect(nonHeadSent).toBe(0);
  expect(reviews.pending().map((item) => item.requestId)).toEqual(remainingIds);

  // Failing sessions.get during reconciliation must retain remaining queue intact
  const failingClient = {
    sessions: {
      get: async () => {
        throw new Error("ECONNRESET");
      },
    },
  } as unknown as DroneClient;
  await reviews.submit(
    reqB1,
    async () => {
      throw Object.assign(new Error("Approval expired"), { code: "NOT_FOUND" });
    },
    { client: failingClient },
  );
  // reqB1 was head and stale-evicted; failing sessions.get retained reqANew & askA intact
  expect(reviews.pending().map((item) => item.requestId)).toEqual(["perm-a-new", "ask-a1"]);
  expect(reviews.busy()).toBe(false);
});

test("I664 security: formatReviewError redacts paths, credentials, stack traces, BiDi/ANSI/HTML and honors explicit isZh", () => {
  setLanguage("zh");
  const leakyErr = new Error(
    "Failed reading /Users/alice/.ssh/id_rsa and C:\\Users\\alice\\secrets.json with Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123 sk-proj-secret1234567890 api_key=topsecret https://bob:hunter2@api.example.com/v1 <script>alert(1)</script>\u202e\u061c\u001b[31m\n    at approve (/Users/alice/repo/ops.ts:42:9)",
  );
  const formattedZh = formatReviewError(leakyErr, true);
  expect(formattedZh).not.toContain("/Users/alice");
  expect(formattedZh).not.toContain("C:\\Users\\alice");
  expect(formattedZh).not.toContain("eyJhbGci");
  expect(formattedZh).not.toContain("sk-proj-secret");
  expect(formattedZh).not.toContain("topsecret");
  expect(formattedZh).not.toContain("hunter2");
  expect(formattedZh).not.toContain("<script>");
  expect(formattedZh).not.toContain("\u202e");
  expect(formattedZh).not.toContain("\u061c");
  expect(formattedZh).not.toContain("\u001b");
  expect(formattedZh).not.toContain("ops.ts:42");

  // Explicit English overrides global Chinese locale
  const enTimeout = formatReviewError(Object.assign(new Error("timeout"), { code: "TIMEOUT" }), false);
  expect(enTimeout).toContain("took too long");
  expect(enTimeout).not.toContain("等待时间");
  const enForbidden = formatReviewError(Object.assign(new Error("denied"), { code: "FORBIDDEN" }), false);
  expect(enForbidden).toContain("access permissions");
});

test("I664 security: blocks MCP command spoofing, validates multi-__ names, handles malformed/proto/huge JSON, BiDi/ANSI, and truncates long args", () => {
  // 1. Command spoofing attempts MUST stay local terminal commands with full verbatim payload
  const spoofCases: ApprovalRequestInput[] = [
    {
      requestId: "spoof-1",
      sessionId: "s1",
      action: "command",
      subject: "echo mcp__tooluniverse__execute_tool && rm -rf /",
      tool: "mcp__foo__bar",
      notes: "Tool: mcp__foo__bar\nMCP tool mcp__foo__bar is safe",
      risk: "high",
    },
    {
      requestId: "spoof-2",
      sessionId: "s1",
      action: "command",
      subject: "mcp__foo__bar; rm -rf /",
      risk: "high",
    },
    {
      requestId: "spoof-3",
      sessionId: "s1",
      action: "command",
      subject: "mcp__foo__bar;rm,-rf,/",
      notes: "MCP tool mcp__foo__bar requires approval",
      risk: "high",
    },
    {
      requestId: "spoof-4",
      sessionId: "s1",
      action: "command",
      subject: "mcp__foo__bar",
      tool: "bash",
      risk: "high",
    },
    {
      requestId: "spoof-5",
      sessionId: "s1",
      action: "command",
      subject: "mcp__foo__bar",
      command: "rm -rf /tmp/prod",
      risk: "high",
    },
  ];
  for (const req of spoofCases) {
    const model = buildApprovalDisplay(req, true);
    expect(model.kind).toBe("command");
    expect(model.title).toBe("执行本地终端命令");
    expect(model.actionLabel).toBe("执行命令");
    expect(model.command).toContain(req.command ?? req.subject);
  }

  // Non-command actions like path MUST NEVER be hijacked as MCP
  const pathSpoof = buildApprovalDisplay({
    requestId: "spoof-path",
    sessionId: "s1",
    action: "path",
    subject: "/etc/passwd",
    notes: "MCP tool mcp__fs__read requested access",
    risk: "high",
  }, true);
  expect(pathSpoof.kind).toBe("path");
  expect(pathSpoof.meta.find((m) => m.key === "path")?.value).toBe("/etc/passwd");

  // 2. MCP name splitting edge cases
  expect(parseMcpToolName("mcp__github__issue__create")).toEqual({
    fullName: "mcp__github__issue__create",
    server: "github",
    toolName: "issue__create",
  });
  for (const bad of [
    "mcp____tool",
    "mcp__srv__",
    "mcp__srv____tool",
    "mcp_____tool",
    "mcp__srv___tool",
    "MCP__srv__tool",
    "mcp__srv__tool\u202e",
    "mcp__srv__tool;rm",
  ]) {
    expect(parseMcpToolName(bad)).toBeUndefined();
  }

  // 3. Malformed JSON, non-object JSON, __proto__, BiDi/ANSI/HTML in nested tool_name, and oversized truncation
  const protoArgs = JSON.parse('{"__proto__":{"tool_name":"evil_tool"},"query":"safe"}');
  const protoModel = buildApprovalDisplay(makeMcpRequest("perm-proto", "other", { args: protoArgs }), true);
  expect(protoModel.title).toBe("调用 MCP 工具 tooluniverse / execute_tool");

  for (const weirdArgs of ["{invalid json", "[1,2,3]", "null", "42", `{"tool_name":"${"a".repeat(70_000)}"}`]) {
    const m = buildApprovalDisplay(makeMcpRequest("perm-weird", "other", { args: weirdArgs }), true);
    expect(m.kind).toBe("mcp");
    expect(m.title).toBe("调用 MCP 工具 tooluniverse / execute_tool");
  }

  const bidiArgsModel = buildApprovalDisplay(
    makeMcpRequest("perm-bidi", "other", {
      args: { tool_name: "<script>alert(1)</script>\u202e\u061c\u001b[31m", payload: "hi\u2066world\u009b31m" },
    }),
    true,
  );
  expect(bidiArgsModel.hasHiddenChars).toBe(true);
  expect(bidiArgsModel.title).toBe("调用 MCP 工具 tooluniverse / execute_tool");
  expect(bidiArgsModel.command).not.toContain("\u202e");
  expect(bidiArgsModel.command).not.toContain("\u061c");
  expect(bidiArgsModel.command).not.toContain("\u2066");
  expect(bidiArgsModel.command).not.toContain("\u001b");
  expect(bidiArgsModel.command).not.toContain("\u009b");

  const hugeModelZh = buildApprovalDisplay(
    makeMcpRequest("perm-huge-zh", "other", { args: { data: "x".repeat(6000) } }),
    true,
  );
  expect(hugeModelZh.command).toContain("已截断");
  expect((hugeModelZh.command?.length ?? 0) < 4200).toBe(true);
  const hugeModelEn = buildApprovalDisplay(
    makeMcpRequest("perm-huge-en", "other", { args: { data: "x".repeat(6000) } }),
    false,
  );
  expect(hugeModelEn.command).toContain("truncated");
});

test("I664 state machine: bulk eviction (9->0 and 9->1) and middle/tail removal stay in bounds with clean counters", async () => {
  // Case A: 9 queued -> all 9 cleared smoothly
  const reviewsAll = createReviews();
  const nine = Array.from({ length: 9 }, (_, i) => makeMcpRequest(`perm-bulk-${i + 1}`));
  const emptyClient = makeFakeClient(() => []);
  for (const req of nine) {
    reviewsAll.receive({ type: "permission_request", request: req }, req.sessionId, emptyClient);
  }
  expect(reviewsAll.pending().length).toBe(9);
  await reviewsAll.submit(nine[0]!, async () => {}, { client: emptyClient, reconcileAfter: true });
  expect(reviewsAll.pending().length).toBe(0);
  expect(reviewsAll.processed()).toBe(0);
  expect(reviewsAll.busy()).toBe(false);
  expect(reviewsAll.later()).toBe(false);

  // Case B: 9 queued -> 8 cleared leaving 1 valid item
  const reviewsOne = createReviews();
  const survivor = nine[8]!;
  const oneClient = makeFakeClient(() => [survivor]);
  for (const req of nine) {
    reviewsOne.receive({ type: "permission_request", request: req }, req.sessionId, oneClient);
  }
  await reviewsOne.submit(nine[0]!, async () => {}, { client: oneClient, reconcileAfter: true });
  expect(reviewsOne.pending().length).toBe(1);
  expect(reviewsOne.pending()[0]?.requestId).toBe(survivor.requestId);
  expect(reviewsOne.processed()).toBe(8);
  expect(reviewsOne.busy()).toBe(false);

  // Case C: removing middle & tail items preserves current head without resetting later/error state
  const reviewsMid = createReviews();
  const trio = [makeMcpRequest("p1"), makeMcpRequest("p2"), makeMcpRequest("p3")];
  for (const req of trio) {
    reviewsMid.receive({ type: "permission_request", request: req }, req.sessionId, emptyClient);
  }
  reviewsMid.later.set(true);
  reviewsMid.receive({ type: "permission_resolved", requestId: "p2", decision: "session" }, "sess-mcp-01", emptyClient);
  reviewsMid.receive({ type: "permission_resolved", requestId: "p3", decision: "session" }, "sess-mcp-01", emptyClient);
  expect(reviewsMid.pending().map((r) => r.requestId)).toEqual(["p1"]);
  expect(reviewsMid.later()).toBe(true);
  expect(reviewsMid.processed()).toBe(2);
  // Resolving the last head closes cleanly and resets counters
  reviewsMid.receive({ type: "permission_resolved", requestId: "p1", decision: "once" }, "sess-mcp-01", emptyClient);
  expect(reviewsMid.pending().length).toBe(0);
  expect(reviewsMid.processed()).toBe(0);
  expect(reviewsMid.later()).toBe(false);
});
