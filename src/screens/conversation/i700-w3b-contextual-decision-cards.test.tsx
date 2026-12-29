import { describe, expect, open, test } from "nsh/test";
import type { AskRequest, PermissionRequest } from "../../client";
import { sanitizeContextualOptions } from "./ContextualApprovalCard";
import { normalizeAskOption } from "./InlineAskCard";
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
    expect(app.shows("id:contextual-option-injected_remember")).toBe(false);
    expect(app.shows("id:approval-code-card")).toBe(true);

    // Esc submits deny cleanly
    await app.keyboard.press("escape");
    await app.waitFor("id:w3b-last-event");
    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.decision).toEqual({ optionId: "deny" });
  });

  test("CredentialGrantInlineCard (Case A: stored account): shows metadata & scope hint, supports extraConsumerIds MCP toggle", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { mode: "cred-stored" } } });
    await app.waitFor("id:conversation-inline-decision-dock");
    expect(app.shows("id:review-backdrop")).toBe(false);
    expect(app.shows("id:credential-grant-card-perm-cred-stored")).toBe(true);

    const text = app.texts().join("\n");
    expect(text).toContain("OpenAlex API");
    expect(text).toContain("api.openalex.org");
    expect(text).toContain("OPENALEX_API_KEY");
    expect(text).toContain("已配置，目前仅授权给其他项目");
    expect(text).toContain("不暴露密文 · 仅域名白名单");

    // Toggle extra MCP consumer grant while grant_global (recommended) is selected
    await app.press("id:cred-extra-mcp-toggle-perm-cred-stored");
    await app.press("id:cred-confirm-perm-cred-stored");
    await app.waitFor("id:w3b-last-event");

    const payload = findJsonPayload(app.texts(), "approveAction");
    expect(payload.decision).toEqual({
      optionId: "grant_global",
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
});
