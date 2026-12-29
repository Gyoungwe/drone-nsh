import { describe, expect, open, test } from "nsh/test";
import type { AskRequest, PermissionCredentialContext, PermissionRequest } from "../../client";
import {
  collectAllowedMcpConsumers,
  filterAllowedExtraConsumerIds,
  redactCredentialError,
} from "./approval-option-list";
import { resolveDefaultContextualOptionId, sanitizeContextualOptions } from "./ContextualApprovalCard";
import { normalizeAskOption, normalizedOptionsFor } from "./InlineAskCard";
import { isBlockingReviewRequest, shouldReconcileAfterDecision } from "./ReviewDialogs";

const HARNESS = "../../../tests/harnesses/screens/conversation/__i700_w3b_decision_cards_harness__.tsx";

function findJsonPayload(texts: readonly string[], kind: string): Record<string, unknown> {
  const match = texts.find((t) => t.startsWith("{") && t.includes(`"kind":"${kind}"`));
  expect(match).toBeDefined();
  return JSON.parse(match!) as Record<string, unknown>;
}

describe("Item #700 Wave 3B: Contextual Approval, Zero-Secret Credential Grant & Rich InlineAskCard", () => {
  test("routing policy: low/medium approvals, credential grants & asks stay inline; only bash_irreversible/protected_write/project_trust block", () => {
    const basePerm = (scenario: PermissionRequest["scenario"], action = "command"): PermissionRequest => ({
      requestId: `p-${scenario ?? action}`,
      sessionId: "s1",
      action,
      subject: "test",
      risk: "medium",
      scenario,
    });

    for (const inlineScenario of [
      "credential_grant",
      "mcp_read",
      "mcp_write",
      "bash_read",
      "bash_exec",
      "ssh_command",
      "path_outside",
      "bot_definition",
      "resource_proposal",
      "other",
    ] as const) {
      expect(isBlockingReviewRequest(basePerm(inlineScenario))).toBe(false);
    }

    for (const blockingScenario of ["bash_irreversible", "protected_write", "project_trust"] as const) {
      expect(isBlockingReviewRequest(basePerm(blockingScenario))).toBe(true);
    }
    expect(isBlockingReviewRequest({ requestId: "p-trust", sessionId: "s1", action: "project_trust", subject: "/proj", risk: "high" })).toBe(true);

    const ask: AskRequest = {
      requestId: "a1",
      sessionId: "s1",
      title: "Choose DB",
      kind: "clarification",
      questions: [{ id: "q1", prompt: "Which?", options: ["OpenAlex"] }],
    };
    expect(isBlockingReviewRequest(ask)).toBe(false);

    // Reconciliation policy preserves Item #664 anti-dead-card behavior for contextual multi-scope effects
    const mcpReq: PermissionRequest = {
      ...basePerm("mcp_read", "tool"),
      options: [
        { id: "allow_once", effect: "allow_once", label: "Once" },
        { id: "allow_ro", effect: "allow_mcp_server_readonly", label: "Always RO" },
        { id: "deny", effect: "deny", label: "Deny" },
      ],
    };
    expect(shouldReconcileAfterDecision(mcpReq, { optionId: "allow_once" })).toBe(false);
    expect(shouldReconcileAfterDecision(mcpReq, { optionId: "deny" })).toBe(false);
    expect(shouldReconcileAfterDecision(mcpReq, { optionId: "allow_ro" })).toBe(true);
  });

  test("ContextualApprovalCard: mcp_read renders inline above composer, supports 1-4/Enter shortcuts, and never blocks with modal backdrop", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "mcp-read" } } });
    await app.waitFor("id:conversation-inline-decision-dock");
    expect(app.shows("id:review-backdrop")).toBe(false);
    expect(app.shows("id:conversation-input")).toBe(true);
    expect(app.shows("id:contextual-approval-card-perm-mcp-read")).toBe(true);

    const text = app.texts().join("\n");
    expect(text).toContain("始终允许 ToolUniverse 的只读查询");
    expect(text).toContain("推荐");
    expect(text).toContain("[1]");
    expect(text).toContain("[2]");
    expect(text).toContain("[Esc]");

    // Press shortcut '1' to switch selection to allow_once, then Enter to confirm
    await app.keyboard.press("1");
    await app.keyboard.press("enter");
    await app.waitFor("id:w3b-last-event");

    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.requestId).toBe("perm-mcp-read");
    expect(payload.decision).toEqual({ optionId: "allow_once" });
  });

  test("ContextualApprovalCard: bash_exec deny-with-feedback guards shortcuts while typing and sends { optionId, feedback }", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "bash-exec" } } });
    await app.waitFor("id:contextual-approval-card-perm-bash-exec");
    expect(app.shows("id:review-backdrop")).toBe(false);

    // Collapsible command preview expands cleanly
    await app.press("id:contextual-preview-toggle-perm-bash-exec");
    await app.waitFor("id:approval-code-card");
    expect(app.texts().join("\n")).toContain("check_openalex_rate.py");

    // Typing digits ('1', '2') inside feedback input must NOT trigger 1-4 shortcuts; auto-selects deny
    await app.type("id:contextual-deny-feedback-perm-bash-exec", "改用 PubMed 检索 123 篇");
    await app.press("id:contextual-confirm-perm-bash-exec");
    await app.waitFor("id:w3b-last-event");

    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.decision).toEqual({
      optionId: "deny",
      feedback: "改用 PubMed 检索 123 篇",
    });
  });

  test("ContextualApprovalCard: bash_irreversible uses blocking modal, strips any remember option, and supports Esc deny", async () => {
    // Pure defensive filter strips non-allow_once/non-deny options
    const filtered = sanitizeContextualOptions({
      requestId: "p-irrev",
      sessionId: "s1",
      action: "command",
      subject: "rm -rf /tmp/x",
      risk: "high",
      scenario: "bash_irreversible",
      options: [
        { id: "allow_once", effect: "allow_once", label: "Once" },
        { id: "bad_remember", effect: "allow_project_rule", label: "Always" },
        { id: "deny", effect: "deny", label: "Deny" },
      ],
    });
    expect(filtered.map((o) => o.id)).toEqual(["allow_once", "deny"]);

    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "bash-irreversible" } } });
    await app.waitFor("id:review-backdrop");
    expect(app.shows("id:conversation-inline-decision-dock")).toBe(false);
    expect(app.shows("id:review-position")).toBe(false);
    expect(app.shows("id:contextual-option-injected_remember")).toBe(false);
    expect(app.shows("id:approval-code-card")).toBe(true);
    // Safe default (deny) shows calm primary confirm; switching to allow_once flips to explicit dangerous action CTA
    expect(app.texts().join("\n")).toContain("确认拒绝");
    await app.keyboard.press("1");
    expect(app.texts().join("\n")).toContain("确认执行高危操作");

    // Esc submits deny cleanly
    await app.keyboard.press("escape");
    await app.waitFor("id:w3b-last-event");
    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.decision).toEqual({ optionId: "deny" });
  });

  test("CredentialGrantInlineCard (Case A: stored account): shows metadata & scope hint, avoids duplicate MCP checkbox, and sends extraConsumerIds on grant_with_mcp", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-stored" } } });
    await app.waitFor("id:conversation-inline-decision-dock");
    expect(app.shows("id:review-backdrop")).toBe(false);
    expect(app.shows("id:review-position")).toBe(false);
    expect(app.shows("id:credential-grant-card-perm-cred-stored")).toBe(true);
    // Stored options already include grant_credential_with_mcp -> hide redundant bottom MCP checkbox
    expect(app.shows("id:cred-extra-mcp-toggle-perm-cred-stored")).toBe(false);

    const text = app.texts().join("\n");
    expect(text).toContain("OpenAlex API");
    expect(text).toContain("api.openalex.org");
    expect(text).toContain("OPENALEX_API_KEY");
    expect(text).toContain("已配置，目前仅授权给其他项目");
    expect(text).toContain("不暴露密文 · 仅域名白名单");

    // Selecting option 3 (grant_with_mcp) passes validated extraConsumerIds cleanly
    await app.press("id:cred-option-grant_with_mcp");
    await app.press("id:cred-confirm-perm-cred-stored");
    await app.waitFor("id:w3b-last-event");

    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.decision).toEqual({
      optionId: "grant_with_mcp",
      extraConsumerIds: ["tooluniverse"],
    });
  });

  test("CredentialGrantInlineCard (Case B: missing account): direct accounts.connect zero-chat-leak + redacts secret on error", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-missing" } } });
    await app.waitFor("id:cred-setup-form-perm-cred-missing");
    expect(app.shows("id:review-backdrop")).toBe(false);

    const secret = "oa_super_secret_token_98765";
    await app.type("id:cred-secret-input-perm-cred-missing", secret);
    await app.press("id:cred-save-grant-perm-cred-missing");
    await app.waitFor("id:w3b-last-event");

    // Direct accounts.connect received secret securely (never chat!)
    const allTexts = app.texts();
    const connectPayload = findJsonPayload(allTexts, "accounts.connect");
    expect(connectPayload.provider).toBe("openalex");
    expect(connectPayload.scope).toBe("global");
    expect(connectPayload.hasSecret).toBe(true);
    expect(connectPayload.secretLen).toBe(secret.length);
    expect(connectPayload.domains).toEqual(["api.openalex.org"]);

    // approveAction resolves right after accounts.connect; secret NEVER enters chat messages or approval payload
    expect(allTexts.join("\n")).not.toContain(secret);
    const payload = findJsonPayload(allTexts, "approveAction");
    expect(payload.decision).toEqual({ optionId: "grant_global" });
    expect(payload.sentMessages).toEqual([]);

    // Stay anonymous path clears draft and sends { optionId: "deny" } without calling accounts.connect
    const anonApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-missing" } } });
    await anonApp.waitFor("id:cred-stay-anon-perm-cred-missing");
    await anonApp.press("id:cred-stay-anon-perm-cred-missing");
    await anonApp.waitFor("id:w3b-last-event");
    expect(anonApp.shows("id:w3b-last-connect")).toBe(false);
    expect(findJsonPayload(anonApp.texts(), "approveAction").decision).toEqual({ optionId: "deny" });

    // Error redaction check: if accounts.connect fails and echoes secret, UI redacts it
    const errApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-error" } } });
    await errApp.waitFor("id:cred-setup-form-perm-cred-missing");
    await errApp.type("id:cred-secret-input-perm-cred-missing", secret);
    await errApp.press("id:cred-save-grant-perm-cred-missing");
    await errApp.waitFor("id:cred-connect-error");
    const errText = errApp.texts().join("\n");
    expect(errText).not.toContain(secret);
    expect(errText).toContain("[redacted]");
  });

  test("InlineAskCard: renders kind/source eyebrow, descriptions, recommended badge, respects allowCustomText, and preserves legacy string[]", async () => {
    // Pure normalizer checks
    expect(normalizeAskOption("Legacy")).toEqual({ label: "Legacy", recommended: false });
    expect(normalizeAskOption({ label: "OpenAlex", description: "Wide", recommended: true })).toEqual({
      label: "OpenAlex",
      description: "Wide",
      recommended: true,
    });

    // Rich structured ask card renders inline above composer with eyebrow, description, recommended badge, and hidden custom input
    const richApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "ask-rich" } } });
    await richApp.waitFor("id:conversation-inline-decision-dock");
    expect(richApp.shows("id:review-backdrop")).toBe(false);
    expect(richApp.shows("id:ask-card-eyebrow")).toBe(true);
    expect(richApp.shows("id:ask-opt-rec-q-db")).toBe(true);
    expect(richApp.shows("id:ask-note-q-db")).toBe(false);

    const richText = richApp.texts().join("\n");
    expect(richText).toContain("方向确认");
    expect(richText).toContain("文献助手 · 核验 20 篇高被引论文");
    expect(richText).toContain("覆盖面广、支持引用网络与开放获取全文链接");
    expect(richText).toContain("推荐");

    await richApp.press("OpenAlex");
    await richApp.press("id:ask-submit-ask-rich-01");
    await richApp.waitFor("id:w3b-last-event");
    const richPayload = findJsonPayload(richApp.texts(), "respondAsk");
    expect(richPayload).toEqual({
      kind: "respondAsk",
      requestId: "ask-rich-01",
      answers: { "q-db": "OpenAlex" },
    });

    // Legacy string[] ask card still shows custom note input and submits cleanly
    const legacyApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "ask-legacy" } } });
    await legacyApp.waitFor("id:ask-card-ask-legacy-01");
    expect(legacyApp.shows("id:ask-note-q-fmt")).toBe(true);
    await legacyApp.press("TSV 制表符分隔");
    await legacyApp.press("id:ask-submit-ask-legacy-01");
    await legacyApp.waitFor("id:w3b-last-event");
    const legacyPayload = findJsonPayload(legacyApp.texts(), "respondAsk");
    expect(legacyPayload).toEqual({
      kind: "respondAsk",
      requestId: "ask-legacy-01",
      answers: { "q-fmt": "TSV 制表符分隔" },
    });
  });

  test("security: redactCredentialError scrubs raw, URL-encoded, Bearer/KV tokens, stack traces & paths; extraConsumerIds whitelist enforces targetConsumers", () => {
    const secret = "oa_key/with+special=chars&secret99";
    const encoded = encodeURIComponent(secret);
    const err = new Error(
      `HTTP 401 for https://alice:pw@api.openalex.org?key=${encoded} Bearer sk-proj_1234567890abcdef secret=${secret}\n  at connect (/Users/alice/app/auth.ts:42:9)`,
    );
    const out = redactCredentialError(err, secret, true, `  ${secret}  `);
    expect(out).not.toContain(secret);
    expect(out).not.toContain(encoded);
    expect(out).not.toContain("alice:pw");
    expect(out).not.toContain("sk-proj_1234567890abcdef");
    expect(out).not.toContain("/Users/alice");
    expect(out).not.toContain("at connect");

    // Error echoing ONLY the secret collapses to safe generic message
    const secretOnly = redactCredentialError(new Error(secret), secret, true);
    expect(secretOnly).toBe("凭据保存失败，请检查密钥后重试。");
    expect(secretOnly).not.toContain(secret);

    // Plain JSON-RPC error object is also redacted
    const rpcErr = redactCredentialError({ message: `Rejected token ${secret}` }, secret, false);
    expect(rpcErr).not.toContain(secret);
    expect(rpcErr).toContain("[redacted]");

    // extraConsumerIds whitelist rejects arbitrary/duplicate/non-MCP consumer IDs
    const ctx: PermissionCredentialContext = {
      provider: "openalex",
      providerDisplayName: "OpenAlex",
      hasStoredAccount: true,
      targetConsumers: [
        { kind: "plugin", id: "builtin:literature", label: "Lit" },
        { kind: "mcp_server", id: "tooluniverse", label: "ToolUniverse" },
        { kind: "mcp_server", id: "tooluniverse", label: "Duplicate" },
        { kind: "mcp_server", id: "  ", label: "Blank" },
      ],
      allowedDomains: ["api.openalex.org"],
      envKeys: ["OPENALEX_API_KEY"],
    };
    expect(collectAllowedMcpConsumers(ctx).map((c) => c.id)).toEqual(["tooluniverse"]);
    expect(
      filterAllowedExtraConsumerIds(ctx, ["tooluniverse", "injected_evil_mcp", "builtin:literature", "tooluniverse", ""]),
    ).toEqual(["tooluniverse"]);
  });

  test("security: isBlockingReviewRequest fail-safes on unknown scenario, missing/unknown risk, and legacy explicit; high-risk default always prefers deny", () => {
    // Unknown future scenario -> fail-safe blocking
    expect(
      isBlockingReviewRequest({
        requestId: "p-unknown-scen",
        sessionId: "s1",
        action: "command",
        subject: "x",
        risk: "medium",
        scenario: "future_destructive_op" as unknown as PermissionRequest["scenario"],
      }),
    ).toBe(true);

    // Missing or unknown risk -> fail-safe blocking
    expect(
      isBlockingReviewRequest({
        requestId: "p-no-risk",
        sessionId: "s1",
        action: "command",
        subject: "x",
        risk: undefined as unknown as PermissionRequest["risk"],
        scenario: "bash_exec",
      }),
    ).toBe(true);

    // Legacy backend (no scenario) with explicit: true -> fail-safe blocking
    expect(
      isBlockingReviewRequest({
        requestId: "p-legacy-exp",
        sessionId: "s1",
        action: "command",
        subject: "rm -rf /tmp/x",
        risk: "high",
        explicit: true,
      }),
    ).toBe(true);

    // Unclassified high-risk explicit -> fail-safe blocking
    expect(
      isBlockingReviewRequest({
        requestId: "p-other-high",
        sessionId: "s1",
        action: "command",
        subject: "x",
        risk: "high",
        explicit: true,
        scenario: "other",
      }),
    ).toBe(true);

    // High-risk default option always selects deny even if allow_once is first and marked recommended
    const highRiskOpts = [
      { id: "allow_once", effect: "allow_once" as const, label: "Allow", recommended: true },
      { id: "deny", effect: "deny" as const, label: "Deny" },
    ];
    expect(resolveDefaultContextualOptionId(highRiskOpts, true)).toBe("deny");
    expect(resolveDefaultContextualOptionId(highRiskOpts, false)).toBe("allow_once");

    // Malformed & duplicate options are stripped
    const deduped = sanitizeContextualOptions({
      requestId: "p-dup",
      sessionId: "s1",
      action: "command",
      subject: "x",
      risk: "high",
      scenario: "protected_write",
      options: [
        { id: "", effect: "allow_once", label: "Empty" },
        { id: "allow_once", effect: "allow_once", label: "Once" },
        { id: "allow_once", effect: "allow_once", label: "Once Dup" },
        { id: "allow_project_rule", effect: "allow_project_rule", label: "Bad" },
        { id: "deny", effect: "deny", label: "Deny" },
      ],
    });
    expect(deduped.map((o) => o.id)).toEqual(["allow_once", "deny"]);
  });

  test("security: inactive/unfocused pane and deferred high-risk modal must NOT fire approval shortcuts", async () => {
    // 1. Inactive ConversationScreen (KeepAliveSlot hidden) must ignore 1 / Enter
    const inactiveApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "mcp-read-inactive" } } });
    await inactiveApp.waitFor("id:contextual-approval-card-perm-mcp-read");
    await inactiveApp.keyboard.press("1");
    await inactiveApp.keyboard.press("enter");
    await new Promise((r) => setTimeout(r, 30));
    expect(inactiveApp.shows("id:w3b-last-event")).toBe(false);

    // 2. Deferred blocking modal (after clicking Later) must ignore 1 / Enter / Esc
    const deferredApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "bash-irreversible" } } });
    await deferredApp.waitFor("id:review-backdrop");
    await deferredApp.press("id:review-later");
    await deferredApp.waitFor("id:review-resume");
    await deferredApp.keyboard.press("1");
    await deferredApp.keyboard.press("enter");
    await deferredApp.keyboard.press("escape");
    await new Promise((r) => setTimeout(r, 30));
    expect(deferredApp.shows("id:w3b-last-event")).toBe(false);
  });

  test("security: CredentialGrantInlineCard clears secret on unmount (Later), guards double-submit, and retries approveAction without re-calling accounts.connect", async () => {
    const secret = "oa_ephemeral_secret_4242";

    // 1. Unmount via Later clears secret so resuming starts clean
    const unmountApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-missing" } } });
    await unmountApp.waitFor("id:cred-secret-input-perm-cred-missing");
    await unmountApp.type("id:cred-secret-input-perm-cred-missing", secret);
    await unmountApp.press("id:review-later");
    await unmountApp.waitFor("id:review-resume");
    await unmountApp.press("id:review-resume");
    await unmountApp.waitFor("id:cred-secret-input-perm-cred-missing");
    expect(unmountApp.texts().join("\n")).not.toContain(secret);

    // 2. Double-submit in-flight guard: pressing Save + immediate Enter while connect is pending calls accounts.connect strictly once
    const dblApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-double-submit" } } });
    await dblApp.waitFor("id:cred-secret-input-perm-cred-missing");
    await dblApp.type("id:cred-secret-input-perm-cred-missing", secret);
    await dblApp.press("id:cred-save-grant-perm-cred-missing");
    await dblApp.keyboard.press("enter");
    await dblApp.waitFor("id:w3b-last-event");
    const dblPayload = findJsonPayload(dblApp.texts(), "approveAction");
    expect(dblPayload.connectCount).toBe(1);
    expect(dblPayload.approveCount).toBe(1);

    // 3. Transient approveAction failure after accounts.connect succeeds allows retry without re-calling accounts.connect
    const retryApp = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-approve-retry" } } });
    await retryApp.waitFor("id:cred-secret-input-perm-cred-missing");
    await retryApp.type("id:cred-secret-input-perm-cred-missing", secret);
    await retryApp.press("id:cred-save-grant-perm-cred-missing");
    await retryApp.waitFor("id:review-error");
    // Secret was already cleared, button switches to retry authorize
    expect(retryApp.texts().join("\n")).toContain("重试授权");
    await retryApp.press("id:cred-save-grant-perm-cred-missing");
    await retryApp.waitFor("id:w3b-last-event");
    const retryPayload = findJsonPayload(retryApp.texts(), "approveAction");
    expect(retryPayload.connectCount).toBe(1);
    expect(retryPayload.approveCount).toBe(2);
    expect(retryPayload.decision).toEqual({ optionId: "grant_global" });
  });

  test("MobileChatView: routes bash_irreversible to blocking modal while keeping mcp_read inline with zero double-render", async () => {
    const app = await open(HARNESS, { width: 393, height: 852, host: { params: { mode: "mobile-mixed" } } });
    await app.waitFor("id:mobile-review-backdrop");
    expect(app.shows("id:mobile-review-dialog")).toBe(true);
    // bash_irreversible MUST NOT double-render inline
    expect(app.shows("id:mobile-perm-card-perm-bash-irrev")).toBe(false);
    // low-risk mcp_read stays in inline stream
    expect(app.shows("id:mobile-perm-card-perm-mcp-read")).toBe(true);

    // Esc denies the blocking modal and reveals inline stream unobstructed
    await app.keyboard.press("escape");
    await app.waitFor("id:w3b-last-event");
    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.requestId).toBe("perm-bash-irrev");
    expect(payload.decision).toEqual({ optionId: "deny" });
    await app.waitUntil(() => !app.shows("id:mobile-review-backdrop"));
  });

  test("InlineAskCard: zero-crash on null/{}/blank/duplicate mixed options and submits clean trimmed label", async () => {
    expect(normalizeAskOption(null)).toEqual({ label: "", recommended: false });
    expect(normalizeAskOption({} as unknown as string)).toEqual({ label: "", recommended: false });
    expect(normalizeAskOption({ label: "  OpenAlex  ", description: "  Wide  " }, "openalex", false)).toEqual({
      label: "OpenAlex",
      description: "Wide",
      recommended: true,
    });
    const dedup = normalizedOptionsFor({
      id: "q1",
      prompt: "Pick",
      recommendation: { value: "OpenAlex", reason: "Best" },
      options: [
        null as unknown as string,
        {} as unknown as string,
        "  ",
        " OpenAlex ",
        { label: "OpenAlex", description: "Merged desc" },
        { label: "PubMed" },
      ],
    });
    expect(dedup).toEqual([
      { label: "OpenAlex", description: "Merged desc", recommended: true },
      { label: "PubMed", recommended: false },
    ]);

    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "ask-malformed" } } });
    await app.waitFor("id:ask-card-ask-malformed-01");
    expect(app.texts().join("\n")).toContain("覆盖开放全文与引用图谱");
    await app.press("OpenAlex");
    await app.press("id:ask-submit-ask-malformed-01");
    await app.waitFor("id:w3b-last-event");
    expect(findJsonPayload(app.texts(), "respondAsk")).toEqual({
      kind: "respondAsk",
      requestId: "ask-malformed-01",
      answers: { "q-mix": "OpenAlex" },
    });
  });

  test("security (Surface 3): fail-safe high-risk/blocking contextual request defaults to deny, expands preview, and styles allow_once as dangerous CTA", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "contextual-failsafe-high" } } });
    await app.waitFor("id:review-backdrop");
    expect(app.shows("id:conversation-inline-decision-dock")).toBe(false);
    // High-risk command preview auto-expands and badge reflects high-risk explicit confirmation
    expect(app.shows("id:approval-code-card")).toBe(true);
    const initialTexts = app.texts().join("\n");
    expect(initialTexts).toContain("高风险 · 需显式确认");
    expect(initialTexts).toContain("确认拒绝");

    // Switching to allow_once flips CTA to explicit dangerous confirmation
    await app.keyboard.press("1");
    expect(app.texts().join("\n")).toContain("确认执行高危操作");

    // Confirming default deny path via Esc submits deny cleanly
    await app.keyboard.press("escape");
    await app.waitFor("id:w3b-last-event");
    expect(findJsonPayload(app.texts(), "approveAction").decision).toEqual({ optionId: "deny" });
  });

  test("security (Surface 3): legacy PermissionApprovalCard hides session button for fail-safe blocking requests (unknown scenario / invalid risk)", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "legacy-failsafe-blocking" } } });
    await app.waitFor("id:review-backdrop");
    expect(app.shows("id:perm-card-perm-legacy-failsafe")).toBe(true);
    expect(app.shows("id:perm-deny-perm-legacy-failsafe")).toBe(true);
    expect(app.shows("id:perm-once-perm-legacy-failsafe")).toBe(true);
    // Fail-safe blocking legacy request MUST NOT render a session-scope grant button
    expect(app.shows("id:perm-session-perm-legacy-failsafe")).toBe(false);
  });
});
