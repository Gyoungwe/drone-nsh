import { describe, expect, open, test } from "nsh/test";
import { classifyMarkdownLinkTarget, dispatchConversationLink } from "../../app/artifact-path-resolver";
import { clearAllSidecarRecords } from "../../app/sidecar-layout";
import { parseSidecarLink } from "../../app/sidecar-link";
import type { PermissionRequest } from "../../client";
import { parseSidecarInboundMessage, validateSidecarXlsxFilename } from "../literature/lazy-webview-html";
import { sanitizePluginError } from "../settings/plugins/plugin-security";
import { resolveAssistantLinkAction } from "./AssistantMarkdown";
import { resolveResourceProposalOptions, validateResourceProposal } from "./resource-proposal-model";

const ADV_HARNESS = "../../../tests/harnesses/screens/i702-w3b-adversarial.harness.tsx";

describe("Item #702 Wave 3B Adversarial Security & Concurrency Regressions", () => {
  test("Area 1: validateResourceProposal & resolveResourceProposalOptions reject malformed context, action spoofing, target bypasses, and privilege escalation", () => {
    const base = (overrides: Partial<PermissionRequest>): PermissionRequest => ({
      requestId: "r-adv",
      sessionId: "s-adv",
      action: "other",
      subject: "resource_proposal",
      risk: "low",
      scenario: "resource_proposal",
      ...overrides,
    });

    // Malformed non-object/array context & non-string fields must fail safe without throwing
    expect(validateResourceProposal(base({ resourceProposalContext: "bad" as never }), true).trusted).toBe(false);
    expect(validateResourceProposal(base({ resourceProposalContext: [] as never }), true).trusted).toBe(false);
    expect(
      validateResourceProposal(
        base({
          resourceProposalContext: {
            proposalType: "install_missing",
            targetId: 12345 as never,
            resourceKind: {} as never,
            securityBadge: [] as never,
            sourceRepo: 999 as never,
          },
        }),
        true,
      ).trusted,
    ).toBe(false);

    // Action spoofing + missing/empty/whitespace/non-string request.action must ALL fail safe
    for (const badAction of [
      "project_trust", "bash", "command", "write", "delete", "ssh",
      "", "   ", undefined, null, 123, {}, [],
    ] as unknown[]) {
      const res = validateResourceProposal(
        base({
          action: badAction as never,
          resourceProposalContext: {
            proposalType: "install_missing",
            targetId: "pack:builtin:literature",
            title: "Lit",
          },
        }),
        true,
      );
      expect(res.trusted).toBe(false);
    }

    // Target allowlist bypass counterexamples (prefix, traversal, dedup:protected, credentials, BiDi, encoded, length)
    const badTargets: Array<readonly ["install_missing" | "enable_existing" | "update_upstream" | "dedup_archive", string]> = [
      ["dedup_archive", "dedup:protected:ppt-master"],
      ["dedup_archive", "dedup:symlink:magpie-skills"],
      ["install_missing", "pack:builtin:.."],
      ["install_missing", "skill:..:foo"],
      ["install_missing", "pack:builtin:literature/%2e%2e/etc"],
      ["install_missing", "ssh://attacker.example/repo"],
      ["install_missing", "ftp://attacker.example/pkg"],
      ["install_missing", "vbscript:msgbox(1)"],
      ["install_missing", "python -c 'import os'"],
      ["install_missing", "arbitrary_prefix:foo"],
      ["install_missing", "skill:k-dense:credentials"],
      ["install_missing", `pack:builtin:${"a".repeat(210)}`],
      ["install_missing", "pack:builtin:lit\u202e"],
      ["install_missing", "pack:builtin:__proto__"],
      // Cross-type mismatches
      ["dedup_archive", "pack:builtin:literature"],
      ["update_upstream", "pack:builtin:literature"],
      ["enable_existing", "dedup:old_skill"],
    ];
    for (const [proposalType, targetId] of badTargets) {
      const res = validateResourceProposal(
        base({ resourceProposalContext: { proposalType, targetId, title: "Adv" } }),
        true,
      );
      expect(res.trusted).toBe(false);
    }

    // Untrusted sourceRepo & securityBadge counterexamples
    for (const badRepo of ["http://evil.example/pkg", "file:///etc/passwd", "../../etc", "/etc/passwd"]) {
      expect(
        validateResourceProposal(
          base({
            resourceProposalContext: {
              proposalType: "install_missing",
              targetId: "pack:builtin:literature",
              sourceRepo: badRepo,
            },
          }),
          true,
        ).trusted,
      ).toBe(false);
    }
    for (const badSec of ["manual-review", "manual_review", "unverified", "需人工复核"]) {
      expect(
        validateResourceProposal(
          base({
            resourceProposalContext: {
              proposalType: "install_missing",
              targetId: "pack:builtin:literature",
              securityBadge: badSec,
            },
          }),
          true,
        ).trusted,
      ).toBe(false);
    }

    // Option privilege escalation / cross-type effect mismatch fails safe AND never fabricates fallback approve options
    for (const badEffect of [
      "allow_project_rule",
      "allow_mcp_tool_always",
      "grant_credential_global",
      "allow_session_exact",
      "allow_once",
      "resource_install_global",
    ] as const) {
      const req = base({
        options: [
          { id: "esc", effect: badEffect, label: "Escalate", tone: "primary" },
          { id: "dismiss", effect: "resource_dismiss_session", label: "Mute", tone: "destructive" },
        ],
        resourceProposalContext: {
          proposalType: "dedup_archive",
          targetId: "dedup:alphagenome_single_variant_analysis",
          title: "Dedup",
        },
      });
      expect(validateResourceProposal(req, true).trusted).toBe(false);
      expect(resolveResourceProposalOptions(req, "dedup_archive", true).approveOptions).toEqual([]);
    }
  });

  test("Area 2: sidecar:// parser & markdown router reject 100% of traversal, encoding, mixed-case, scheme, control, and HTML/JS/CSS injection payloads", () => {
    const maliciousSidecarUrls = [
      "sidecar://../../etc/passwd",
      "sidecar://%2e%2e/%2e%2e/etc/passwd",
      "sidecar://%252e%252e/etc/passwd",
      "sidecar://citations?q=%2e%2e%2fetc%2fpasswd",
      "sidecar://citations?a=%5cetc%5cpasswd",
      "sidecar://citations?a=%00",
      "sidecar://citations?tab=%2e%2e",
      "sidecar://citations?x=<script>alert(1)</script>",
      "sidecar://citations#<img src=x onerror=alert(1)>",
      "sidecar://citations?tab=claims#javascript:alert(1)",
      "sidecar://citations?style=expression(alert(1))",
      "sidecar://citations\\..\\etc\\passwd",
      "sidecar://citations\u0000",
      "sidecar://citations\u202e",
      "sidecar:///citations",
      "sidecar://citations//",
      "sidecar://evil.com/citations/etc/passwd",
      "sidecar://javascript:alert/citations",
      "SIDECAR://citations",
      "SiDeCaR://dataset",
      "sidecar:citations",
      "sidecar:/citations",
      "sidecar://citations?",
      "sidecar://citations?tab=a&tab=b",
      "sidecar://citations?unknown=1",
    ];
    for (const url of maliciousSidecarUrls) {
      expect(parseSidecarLink(url)).toBe(null);
      expect(classifyMarkdownLinkTarget(url).kind).toBe("blocked");
      expect(resolveAssistantLinkAction(url).kind).toBe("blocked");
    }

    const nonSidecarSchemes = [
      "javascript:alert(1)",
      "JavaScript:alert(1)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "https://evil.example/sidecar",
      "http://evil.example/sidecar",
      "/etc/passwd",
      "C:\\Windows\\System32\\cmd.exe",
    ];
    for (const url of nonSidecarSchemes) {
      expect(parseSidecarLink(url)).toBe(null);
      let openedSidecar = false;
      dispatchConversationLink(url, {
        openExternalUrl: () => {},
        openLocalArtifact: () => {},
        openSidecarLink: () => { openedSidecar = true; },
      });
      expect(openedSidecar).toBe(false);
    }

    // Inbound .xlsx message & error path redaction
    expect(validateSidecarXlsxFilename("%2e%2e.xlsx")).toBe(null);
    expect(validateSidecarXlsxFilename("ok\u202e.xlsx")).toBe(null);
    expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:export_xlsx", filename: "/etc/passwd.xlsx" }))).toBe(null);
    const redacted = sanitizePluginError(
      new Error("ENOENT: open '/Users/alice/secret/table.xlsx' and C:\\Users\\alice\\data.xlsx with Bearer sk-1234567890"),
      "fallback",
    );
    expect(redacted).not.toContain("/Users/alice");
    expect(redacted).not.toContain("C:\\Users\\alice");
    expect(redacted).not.toContain("sk-1234567890");
    expect(redacted).toContain("[path]");
  });

  test("Area 1 & 2 & 3 UI regressions: double-click lock, scan failure empty-state guard, partial archive, AG path guard & Sidecar error path redaction", async () => {
    clearAllSidecarRecords();

    // 1. ResourceProposalInlineCard rapid double-click & keyboard Enter lock + recovery
    const appProp = await open(ADV_HARNESS, { width: 900, height: 600, host: { params: { scene: "proposal-race-recover" } } });
    await appProp.waitFor("id:resource-proposal-approve-prop-race");
    await appProp.press("id:resource-proposal-approve-prop-race");
    // While in-flight, second press rejects as disabled AND Enter shortcut is ignored
    let secondPressBlocked = false;
    try {
      await appProp.press("id:resource-proposal-approve-prop-race");
    } catch {
      secondPressBlocked = true;
    }
    expect(secondPressBlocked).toBe(true);
    await appProp.keyboard.press("enter");
    await appProp.waitUntil(() => appProp.texts().join("\n").includes('"kind":"settled"'));
    const propLog = appProp.texts().join("\n");
    expect((propLog.match(/"kind":"decision"/g) ?? []).length).toBe(1);

    // 2. RedundancyAuditDrawer scan failure does NOT show false-positive green empty state & redacts path
    const appFail = await open(ADV_HARNESS, { width: 1000, height: 760, host: { params: { scene: "redundancy-scan-fail" } } });
    await appFail.waitFor("id:redundancy-notice-banner");
    expect(appFail.shows("id:redundancy-empty-state")).toBe(false);
    expect(appFail.texts().join("\n")).not.toContain("/Users/alice");

    // 3. RedundancyAuditDrawer filters smuggled protected item & reports partial archive while locking in-flight double-click
    const appPartial = await open(ADV_HARNESS, { width: 1000, height: 760, host: { params: { scene: "redundancy-partial-archive" } } });
    await appPartial.waitFor("id:redundancy-item-skill:dup-a");
    expect(appPartial.shows("id:redundancy-item-protected:smuggled")).toBe(false);
    await appPartial.press("id:redundancy-item-skill:dup-a");
    await appPartial.press("id:redundancy-item-skill:dup-b");
    await appPartial.press("id:redundancy-archive-submit");
    let archiveDoubleBlocked = false;
    try {
      await appPartial.press("id:redundancy-archive-submit");
    } catch {
      archiveDoubleBlocked = true;
    }
    expect(archiveDoubleBlocked).toBe(true);
    await appPartial.waitFor("id:redundancy-notice-banner");
    const partialText = appPartial.texts().join("\n");
    expect(partialText).toContain("1/2");
    expect((partialText.match(/"kind":"archiveCall"/g) ?? []).length).toBe(1);

    // 3b. Closing and reopening RedundancyAuditDrawer while archive is in-flight must reset busyAction/loading (no permanent lockup)
    const appReopen = await open(ADV_HARNESS, { width: 1000, height: 760, host: { params: { scene: "redundancy-close-reopen-inflight" } } });
    await appReopen.waitFor("id:redundancy-item-skill:dup-reopen");
    await appReopen.press("id:redundancy-item-skill:dup-reopen");
    await appReopen.press("id:redundancy-archive-submit");
    // Close drawer via its real Close button while first archive RPC (350ms) is still in-flight, then reopen
    await appReopen.press("Close");
    await appReopen.waitUntil(() => !appReopen.shows("id:redundancy-audit-drawer"));
    await appReopen.press("id:adv-open-drawer");
    await appReopen.waitFor("id:redundancy-item-skill:dup-reopen");
    // Must NOT be permanently locked: archiving a second time succeeds cleanly
    await appReopen.press("id:redundancy-archive-submit");
    await appReopen.waitFor("id:redundancy-notice-banner");
    const reopenLog = appReopen.texts().join("\n");
    expect((reopenLog.match(/"kind":"reopenArchiveCall"/g) ?? []).length).toBe(2);

    // 4. LocalAntigravitySyncStrip blocks traversal dirPath, locks double-click, and preserves strip on post-sync discover error
    const appAg = await open(ADV_HARNESS, { width: 1000, height: 760, host: { params: { scene: "ag-sync-adversarial" } } });
    await appAg.waitFor("id:local-ag-sync-btn-bad-path-plugin");
    await appAg.press("id:local-ag-sync-btn-bad-path-plugin");
    await appAg.waitFor("id:local-ag-sync-feedback");
    expect(appAg.texts().join("\n")).toContain("路径未通过安全校验");
    expect(appAg.texts().join("\n")).not.toContain('"kind":"preview"');

    await appAg.press("id:local-ag-sync-btn-good-plugin");
    let agDoubleBlocked = false;
    try {
      await appAg.press("id:local-ag-sync-btn-good-plugin");
    } catch {
      agDoubleBlocked = true;
    }
    expect(agDoubleBlocked).toBe(true);
    await appAg.waitUntil(() => appAg.texts().join("\n").includes("已同步本机插件"));
    const agText = appAg.texts().join("\n");
    expect(appAg.shows("id:local-ag-discovery-strip")).toBe(true);
    expect(appAg.shows("id:local-ag-synced-good-plugin")).toBe(true);
    expect((agText.match(/"kind":"preview"/g) ?? []).length).toBe(1);
    expect((agText.match(/"kind":"install"/g) ?? []).length).toBe(1);

    // 5. SidecarDockPanel export_xlsx error redacts absolute local path & secrets
    const appSidecar = await open(ADV_HARNESS, { width: 1000, height: 760, host: { params: { scene: "sidecar-xlsx-error-redact" } } });
    await appSidecar.waitFor("id:sidecar-export-xlsx-btn");
    await appSidecar.press("id:sidecar-export-xlsx-btn");
    await appSidecar.waitFor("id:sidecar-export-notice");
    const scText = appSidecar.texts().join("\n");
    expect(scText).not.toContain("/Users/alice");
    expect(scText).not.toContain("abc999");

    clearAllSidecarRecords();
  });
});
