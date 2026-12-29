import { describe, expect, open, test } from "nsh/test";
import { classifyMarkdownLinkTarget, dispatchConversationLink } from "../../app/artifact-path-resolver";
import { clearAllSidecarRecords } from "../../app/sidecar-layout";
import { openSidecarFromLink, parseSidecarLink } from "../../app/sidecar-link";
import type { DroneClient, PermissionRequest, RedundancyAuditItemDto } from "../../client";
import { parseSidecarInboundMessage, validateSidecarXlsxFilename } from "../literature/lazy-webview-html";
import {
  computeSelectedSavingsBytes,
  extractArchiveEntryName,
  formatRedundancyBytes,
  middleTruncateSkillPath,
  normalizeStorageUnitText,
  toggleArchivableSelection,
} from "../settings/redundancy-audit-helpers";
import { createWorkbenchWindowRegistry } from "../shell/workbench-window-registry";
import { resolveAssistantLinkAction } from "./AssistantMarkdown";
import { normalizeRuntimeBadge, sanitizeProposalText, validateResourceProposal } from "./resource-proposal-model";
import { isBlockingReviewRequest, shouldReconcileAfterDecision } from "./ReviewDialogs";

const HARNESS = "../../../tests/harnesses/screens/i702-w3b-qa.harness.tsx";

function findJsonPayload(texts: readonly string[], kind: string): Record<string, unknown> {
  const match = texts.find((t) => t.startsWith("{") && t.includes(`"kind":"${kind}"`));
  expect(match).toBeDefined();
  return JSON.parse(match!) as Record<string, unknown>;
}

describe("Item #702 Wave 3B: ResourceProposalInlineCard, RedundancyAuditDrawer, Local AG Sync & Offline Sidecar", () => {
  test("ResourceProposalInlineCard: validates 4 proposal types, sanitizes secrets/jargon, and enforces fail-safe boundaries", () => {
    expect(sanitizeProposalText("使用 stdio 和 nsh RPC 传输 Bearer sk-1234567890abcdef", true)).not.toContain("stdio");
    expect(sanitizeProposalText("使用 stdio 和 nsh RPC 传输 Bearer sk-1234567890abcdef", true)).not.toContain("sk-1234567890abcdef");
    expect(sanitizeProposalText("使用 stdio 和 nsh RPC 传输", true)).not.toMatch(/\brpc\b/i);
    expect(normalizeRuntimeBadge("stdio 隔离 · 本地运行已就绪", true)).toBe("本地隔离运行 · 已就绪");
    expect(normalizeRuntimeBadge("本地运行（已就绪）", true)).toBe("本地运行 · 已就绪");

    const makeReq = (overrides: Partial<PermissionRequest>): PermissionRequest => ({
      requestId: "r-1",
      sessionId: "s-1",
      action: "other",
      subject: "resource_proposal",
      risk: "low",
      scenario: "resource_proposal",
      ...overrides,
    });

    // Missing context fails safe
    expect(validateResourceProposal(makeReq({}), true).trusted).toBe(false);
    // High risk fails safe AND routes to blocking in ReviewDialogs
    const highReq = makeReq({
      risk: "high",
      resourceProposalContext: { proposalType: "install_missing", targetId: "pack:builtin:literature", title: "Lit" },
    });
    expect(validateResourceProposal(highReq, true).trusted).toBe(false);
    expect(isBlockingReviewRequest(highReq)).toBe(true);
    // Unsafe targetId (URL / traversal / protected / Augmented-Nature) fails safe
    for (const badId of [
      "https://evil.example/pkg",
      "../escape",
      "protected:ppt-master",
      "symlink:magpie-skills",
      "skill:augmented-nature:foo",
    ]) {
      const res = validateResourceProposal(
        makeReq({ resourceProposalContext: { proposalType: "install_missing", targetId: badId, title: "Bad" } }),
        true,
      );
      expect(res.trusted).toBe(false);
    }
    // Missing securityBadge fails closed
    expect(
      validateResourceProposal(
        makeReq({
          resourceProposalContext: {
            proposalType: "install_missing",
            targetId: "pack:builtin:literature",
            title: "Lit",
          },
        }),
        true,
      ).trusted,
    ).toBe(false);
    // Failed security badge fails safe
    expect(
      validateResourceProposal(
        makeReq({
          resourceProposalContext: {
            proposalType: "install_missing",
            targetId: "pack:builtin:literature",
            title: "Lit",
            securityBadge: "blocked",
          },
        }),
        true,
      ).trusted,
    ).toBe(false);

    // 4 valid proposal types + local AG sync eyebrow mapping
    const packModel = validateResourceProposal(
      makeReq({
        resourceProposalContext: {
          proposalType: "install_missing",
          targetId: "pack:builtin:literature",
          title: "Lit",
          securityBadge: "内置科研包 · 安全校验通过",
        },
      }),
      true,
    );
    expect(packModel.trusted).toBe(true);
    expect(packModel.eyebrowKind).toBe("install_pack");
    expect(packModel.license).toBe("待核验");

    const agModel = validateResourceProposal(
      makeReq({
        resourceProposalContext: {
          proposalType: "install_missing",
          resourceKind: "local_antigravity",
          targetId: "local_ag:scientific-literature",
          title: "Scientific Literature",
          securityBadge: "本机 Antigravity · 安全快照同步",
        },
      }),
      true,
    );
    expect(agModel.trusted).toBe(true);
    expect(agModel.eyebrowKind).toBe("sync_local_ag");

    const packEnable = validateResourceProposal(
      makeReq({
        resourceProposalContext: {
          proposalType: "enable_existing",
          resourceKind: "pack",
          targetId: "pack:builtin:genomics",
          title: "基因组学与变异注释",
          securityBadge: "内置科研包 · 安全校验通过",
        },
      }),
      true,
    );
    expect(packEnable.trusted).toBe(true);
    expect(packEnable.eyebrowKind).toBe("enable_existing");

    expect(
      validateResourceProposal(
        makeReq({
          resourceProposalContext: {
            proposalType: "update_upstream",
            targetId: "update:builtin-genomics",
            title: "Genomics",
            securityBadge: "上游缓存已校验",
          },
        }),
        true,
      ).eyebrowKind,
    ).toBe("update_upstream");
    expect(
      validateResourceProposal(
        makeReq({
          resourceProposalContext: {
            proposalType: "dedup_archive",
            targetId: "dedup:old_ag",
            title: "Archive",
            securityBadge: "已确认非用户自建技能",
          },
        }),
        true,
      ).eyebrowKind,
    ).toBe("dedup_archive");

    // Reconcile policy: dismiss_session does NOT force reconcile, approve effects DO
    expect(shouldReconcileAfterDecision(makeReq({}), { optionId: "dismiss" })).toBe(false);
    expect(shouldReconcileAfterDecision(makeReq({}), { optionId: "install_global" })).toBe(true);
  });

  test("ResourceProposalInlineCard UI: renders inline above composer for pack install & local AG sync, supports scope switch, approve, decline & mute", async () => {
    const app = await open(HARNESS, { width: 1200, height: 820, host: { params: { scene: "proposal-pack" } } });
    await app.waitFor("id:resource-proposal-card-prop-pack");
    expect(app.shows("id:review-backdrop")).toBe(false);
    expect(app.shows("id:conversation-input")).toBe(true);
    const txt = app.texts().join("\n");
    expect(txt).toContain("安装科研包");
    expect(txt).toContain("文献检索与引文核验");
    expect(txt).toContain("Apache-2.0");

    // Select option 2 (project-scoped) via keyboard and press Enter to approve
    await app.keyboard.press("2");
    await app.keyboard.press("enter");
    await app.waitFor("id:w3b-qa-last-event");
    expect(findJsonPayload(app.texts(), "approveAction")).toEqual({
      kind: "approveAction",
      requestId: "prop-pack",
      decision: { optionId: "install_project" },
    });

    // Local Antigravity sync proposal: decline once sends "deny"
    const appAg = await open(HARNESS, { width: 1200, height: 820, host: { params: { scene: "proposal-ag" } } });
    await appAg.waitFor("id:resource-proposal-card-prop-ag");
    const agTxt = appAg.texts().join("\n");
    expect(agTxt).toContain("同步本机 Antigravity");
    expect(agTxt).not.toMatch(/\bstdio\b/i);
    await appAg.press("id:resource-proposal-deny-prop-ag");
    await appAg.waitFor("id:w3b-qa-last-event");
    expect(findJsonPayload(appAg.texts(), "approveAction")).toEqual({
      kind: "approveAction",
      requestId: "prop-ag",
      decision: "deny",
    });

    // Enable existing proposal: mute for session sends { optionId: "dismiss" }
    const appEnable = await open(HARNESS, { width: 1200, height: 820, host: { params: { scene: "proposal-enable" } } });
    await appEnable.waitFor("id:resource-proposal-card-prop-enable");
    expect(appEnable.texts().join("\n")).toContain("启用已装能力");
    await appEnable.press("id:resource-proposal-mute-prop-enable");
    await appEnable.waitFor("id:w3b-qa-last-event");
    expect(findJsonPayload(appEnable.texts(), "approveAction")).toEqual({
      kind: "approveAction",
      requestId: "prop-enable",
      decision: { optionId: "dismiss" },
    });

    // Update & Dedup proposals show expandable impact details
    const appDedup = await open(HARNESS, { width: 1200, height: 820, host: { params: { scene: "proposal-dedup" } } });
    await appDedup.waitFor("id:resource-proposal-card-prop-dedup");
    await appDedup.press("id:resource-proposal-details-toggle-prop-dedup");
    await appDedup.waitFor("id:resource-proposal-details-body");
    expect(appDedup.texts().join("\n")).toContain("alphagenome_single_variant_analysis");

    // Fail-safe boundary: untrusted proposal hides approve CTA and ignores Enter
    const appFail = await open(HARNESS, { width: 1200, height: 820, host: { params: { scene: "proposal-failsafe" } } });
    await appFail.waitFor("id:resource-proposal-failsafe-banner");
    expect(appFail.shows("id:resource-proposal-approve-prop-failsafe")).toBe(false);
    expect(appFail.texts().join("\n")).not.toContain("sk-secret-12345");
    await appFail.keyboard.press("enter");
    expect(appFail.shows("id:w3b-qa-last-event")).toBe(false);
  });

  test("DiscoveryGrid + RedundancyAuditDrawer: local AG sync probe, empty hide, redundancy archive & one-click in-place restore", async () => {
    // Pure overlap prevention helper
    const packItem: RedundancyAuditItemDto = {
      id: "pack:research-packs/bioskills",
      name: "bioskills",
      kind: "pack",
      classification: "legacy_pack_bloat",
      archivable: true,
      relativePath: "research-packs/bioskills",
      sizeBytes: 2_000_000,
      fileCount: 77,
      reason: { zh: "历史包", en: "Legacy" },
    };
    const childItem: RedundancyAuditItemDto = {
      id: "skill:research-packs/bioskills/clinvar-lookup",
      name: "clinvar-lookup",
      kind: "skill",
      classification: "duplicate_capability",
      archivable: true,
      relativePath: "research-packs/bioskills/clinvar-lookup",
      sizeBytes: 100_000,
      fileCount: 4,
      reason: { zh: "重复", en: "Dup" },
    };
    let sel = toggleArchivableSelection(new Set(), childItem, [packItem, childItem]);
    expect([...sel]).toEqual([childItem.id]);
    sel = toggleArchivableSelection(sel, packItem, [packItem, childItem]);
    expect([...sel]).toEqual([packItem.id]);
    expect(computeSelectedSavingsBytes(sel, [packItem, childItem])).toBe(2_000_000);
    expect(formatRedundancyBytes(1_751_040)).toBe("1.7 MB");
    expect(normalizeStorageUnitText("用户自建技能「ppt-master」（>50 MiB）")).toBe("用户自建技能「ppt-master」（>50 MB）");
    expect(
      extractArchiveEntryName({
        id: "skill:research-packs/scientific/skills/alphagenome",
        classification: "superseded_by_builtin",
        originalPath: "~/.pi/agent/skills/research-packs/scientific/skills/alphagenome",
        archivedRelativePath: "items/research-packs/scientific/skills/alphagenome",
        sha256: "a".repeat(64),
        sizeBytes: 420_000,
        timestamp: "2026-12-29T18:05:00.000Z",
        reason: { zh: "旧快照", en: "Old" },
      }),
    ).toBe("alphagenome");
    expect(middleTruncateSkillPath("~/.pi/agent/skills/research-packs/scientific/skills/alphagenome", 36)).toBe(
      "…/scientific/skills/alphagenome",
    );

    // Empty local AG probe stays silently hidden
    const appEmpty = await open(HARNESS, { width: 1280, height: 860, host: { params: { scene: "discovery-ag-empty" } } });
    await appEmpty.waitFor("id:discovery-redundancy-audit-btn");
    expect(appEmpty.shows("id:local-ag-discovery-strip")).toBe(false);

    // Populated local AG probe displays strip + sync button & opens RedundancyAuditDrawer
    const appDisc = await open(HARNESS, { width: 1280, height: 860, host: { params: { scene: "discovery-ag" } } });
    await appDisc.waitFor("id:local-ag-discovery-strip");
    expect(appDisc.texts().join("\n")).toContain("发现本机 Antigravity 科研插件");
    expect(appDisc.texts().join("\n")).toContain("Scientific Literature");

    // One-click sync invokes preview -> install with digest
    await appDisc.press("id:local-ag-sync-btn-scientific-literature");
    await appDisc.waitFor("id:local-ag-sync-feedback");
    expect(findJsonPayload(appDisc.texts(), "installLocalAg")).toMatchObject({
      kind: "installLocalAg",
      previewDigest: "sha256:ag-sync-digest-001",
    });

    // Open RedundancyAuditDrawer -> archive selected -> switch to Restore tab -> restore in place
    await appDisc.press("id:discovery-redundancy-audit-btn");
    await appDisc.waitFor("id:redundancy-audit-drawer");
    await appDisc.waitFor("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    expect(appDisc.texts().join("\n")).toContain("保留主版本：alphagenome_model");
    expect(appDisc.texts().join("\n")).toContain("ppt-master");

    await appDisc.press("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    await appDisc.press("id:redundancy-archive-submit");
    await appDisc.waitFor("id:redundancy-notice-banner");
    expect(findJsonPayload(appDisc.texts(), "archiveRedundant")).toMatchObject({
      kind: "archiveRedundant",
      itemIds: ["skill:alphagenome_single_variant_analysis"],
    });

    // Switch to Restore tab and restore in place
    await appDisc.press("归档还原 (2)");
    await appDisc.waitFor("id:redundancy-restore-dedup-20261230-004500");
    await appDisc.press("id:redundancy-restore-dedup-20261230-004500");
    await appDisc.waitUntil(() => appDisc.texts().join("\n").includes("已原位还原"));
    expect(findJsonPayload(appDisc.texts(), "restoreArchive")).toMatchObject({
      kind: "restoreArchive",
      archiveId: "dedup-20261230-004500",
    });
  });

  test("SidecarDockPanel & sidecar:// routing: parses offline viewer links, blocks unsafe URLs, and handles offline .xlsx export", async () => {
    clearAllSidecarRecords();

    // Valid sidecar:// URLs (canonical & Antigravity skill formats)
    expect(parseSidecarLink("sidecar://scientific-literature/citations_viewer/ui.html")).toMatchObject({
      pluginKey: "builtin:literature",
      viewId: "citations",
    });
    expect(parseSidecarLink("sidecar://scientific-literature/curated_dataset_viewer/ui.html?tab=table&rowId=r4")).toMatchObject({
      pluginKey: "builtin:compute",
      viewId: "dataset",
      tab: "table",
      itemId: "r4",
    });
    expect(parseSidecarLink("sidecar://citations")).toMatchObject({ viewId: "citations" });
    expect(parseSidecarLink("sidecar://dataset")).toMatchObject({ viewId: "dataset" });

    // Invalid / malicious sidecar:// links blocked
    for (const bad of [
      "sidecar://../escape",
      "sidecar://unknown_viewer/ui.html",
      "sidecar://citations\nfoo",
      "javascript:alert(1)",
    ]) {
      expect(parseSidecarLink(bad)).toBe(null);
      expect(classifyMarkdownLinkTarget(bad).kind).toBe("blocked");
    }

    // Markdown & dispatchConversationLink routing
    expect(resolveAssistantLinkAction("sidecar://scientific-literature/citations_viewer/ui.html")).toEqual({
      kind: "sidecar",
      url: "sidecar://scientific-literature/citations_viewer/ui.html",
    });
    const openedSidecars: string[] = [];
    expect(
      dispatchConversationLink("sidecar://scientific-literature/curated_dataset_viewer/ui.html", {
        openExternalUrl: () => {},
        openLocalArtifact: () => {},
        openSidecarLink: (u) => openedSidecars.push(u),
      }),
    ).toBe("sidecar");
    expect(openedSidecars).toEqual(["sidecar://scientific-literature/curated_dataset_viewer/ui.html"]);

    // openSidecarFromLink wires cleanly to openSidecarInDock
    const openedCalls: Array<{ pluginKey: string; viewId: string }> = [];
    const registry = createWorkbenchWindowRegistry();
    const fakeClient = {
      plugins: {
        openSidecar: async (input: { pluginKey: string; viewId: "citations" | "dataset" }) => {
          openedCalls.push({ pluginKey: input.pluginKey, viewId: input.viewId });
          return {
            instanceId: `sc-${input.viewId}`,
            panelKey: `sidecar:sc-${input.viewId}`,
            pluginKey: input.pluginKey,
            viewId: input.viewId,
            state: "running" as const,
            url: "http://127.0.0.1:41905/ui",
            bootstrapTicket: "tk-1",
            csrfToken: "csrf-1",
          };
        },
        stopSidecar: async () => ({ ok: true as const }),
      },
    } as unknown as DroneClient;
    const rec = await openSidecarFromLink({
      registry,
      client: fakeClient,
      url: "sidecar://scientific-literature/citations_viewer/ui.html",
      cwd: "/research/demo",
      sessionId: "s1",
    });
    expect(rec?.viewId).toBe("citations");
    expect(openedCalls).toEqual([{ pluginKey: "builtin:literature", viewId: "citations" }]);

    // Inbound .xlsx message validation
    expect(validateSidecarXlsxFilename("curated-table.xlsx")).toBe("curated-table.xlsx");
    expect(validateSidecarXlsxFilename("../evil.xlsx")).toBe(null);
    expect(validateSidecarXlsxFilename("macro.xlsm")).toBe(null);
    expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:export_xlsx", filename: "data.xlsx" }))).toEqual({
      type: "sidecar:export_xlsx",
      filename: "data.xlsx",
    });
    expect(parseSidecarInboundMessage(JSON.stringify({ type: "sidecar:export_xlsx", filename: "../bad.xlsx" }))).toBe(null);

    // SidecarDockPanel Dataset UI: offline badge, .xlsx hint, and clicking Export .xlsx triggers plugins.exportSidecarDataset
    const appSidecar = await open(HARNESS, { width: 1080, height: 760, host: { params: { scene: "sidecar-dataset" } } });
    await appSidecar.waitFor("id:sidecar-export-xlsx-btn");
    expect(appSidecar.shows("id:sidecar-offline-badge")).toBe(true);
    expect(appSidecar.shows("id:sidecar-dataset-offline-hint")).toBe(true);
    await appSidecar.press("id:sidecar-export-xlsx-btn");
    await appSidecar.waitFor("id:sidecar-export-notice");
    const exportText = appSidecar.texts().join("\n");
    expect(exportText).toContain("14.5 KB");
    expect(exportText).toContain("exports/curated-dataset-run1.xlsx");
    expect(findJsonPayload(appSidecar.texts(), "exportSidecarDataset")).toMatchObject({
      kind: "exportSidecarDataset",
      format: "xlsx",
    });

    clearAllSidecarRecords();
  });
});
