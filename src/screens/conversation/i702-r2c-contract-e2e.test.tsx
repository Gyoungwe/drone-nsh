import { describe, expect, open, test } from "nsh/test";
import { createCatalogUpdatesSettingsRpcApi, type PermissionRequest, type RedundancyAuditItemDto } from "../../client";
import {
  extractArchiveEntryName,
  extractRedundancyReloadError,
  formatPartialRestoreNotice,
  formatRestoreNameConflictNotice,
  isBlockedByProtectedAsset,
  isPartialRestoreError,
  isRestoreConflictError,
  middleTruncateSkillPath,
  sanitizeRedundancyText,
  toggleArchivableSelection,
} from "../settings/redundancy-audit-helpers";
import {
  formatPluginSyncReloadStatus,
  formatProposalApplyReceipt,
  formatResourceSourceOrigin,
  normalizeProposalLicense,
} from "./proposal-reload-status";
import {
  createSessionProposalReceiptTracker,
  isValidProposalReceiptEvent,
  matchesProposalRequest,
  resolveReceiptEventRequestId,
} from "./proposal-receipt-store";
import { resolveResourceProposalOptions, validateResourceProposal } from "./resource-proposal-model";
import { createReviews, formatReviewError, isBlockingReviewRequest } from "./ReviewDialogs";

const HARNESS = "../../../tests/harnesses/screens/i702-w3b-qa.harness.tsx";

/**
 * Exact backend payload mirror of `Drone@4b75658aa2e7` `events-bridge-dispatch.ts:mapPermissionRequest`
 * + `resource-proposal-engine.ts:requestAndApplyProposal` + `resource-proposal-contexts.ts`.
 * Never fabricates low risk independently — follows backend `resolveResourceProposalRisk` rules verbatim.
 */
function buildRealBackendDispatchedProposal(input: {
  readonly requestId: string;
  readonly proposalType: "install_missing" | "enable_existing" | "update_upstream" | "dedup_archive";
  readonly resourceKind: string;
  readonly targetId: string;
  readonly title: string;
  readonly sourceRepo?: string;
  readonly license?: string;
  readonly securityBadge?: string;
  readonly runtimeBadge?: string;
  readonly metadata?: Readonly<Record<string, string>>;
  readonly options?: PermissionRequest["options"];
  readonly risk: "low" | "medium" | "high";
}): PermissionRequest {
  return {
    requestId: input.requestId,
    sessionId: "sess-r2c-e2e",
    action: "other",
    subject: `resource_proposal:${input.targetId}`,
    risk: input.risk,
    sessionOnly: true,
    explicit: true,
    notes: "当前科研任务需要启用受控科研资源。",
    scenario: "resource_proposal",
    allowDenyFeedback: true,
    options: input.options,
    resourceProposalContext: {
      proposalType: input.proposalType,
      resourceKind: input.resourceKind,
      targetId: input.targetId,
      title: input.title,
      ...(input.sourceRepo !== undefined ? { sourceRepo: input.sourceRepo } : {}),
      ...(input.license !== undefined ? { license: input.license } : {}),
      ...(input.securityBadge !== undefined ? { securityBadge: input.securityBadge } : {}),
      ...(input.runtimeBadge !== undefined ? { runtimeBadge: input.runtimeBadge } : {}),
      ...(input.metadata ? { metadata: input.metadata } : {}),
    },
  };
}

describe("Item #702 R2-C: Real events-bridge-dispatch P0-1 contract & P1-1 honest reload/redundancy", () => {
  test("P0-1: real Drone@4b75658aa2e7 dispatched payloads pass all 4 proposal kinds + local_ag with sessionOnly/explicit", () => {
    const packInstall = buildRealBackendDispatchedProposal({
      requestId: "r-install-pack",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "文献检索与引文核验",
      sourceRepo: "google-deepmind/science-skills",
      license: "Apache-2.0",
      securityBadge: "内置科研包 · 安全校验通过",
      runtimeBadge: "uv（已就绪）",
      metadata: {
        sourceOrigin: "drone_bundled",
        scope: "global",
        bundleSha256: "4b75658aa2e74995920adb275ba7077de9adf161",
      },
      options: [
        { id: "install_global", effect: "resource_install_global", label: "全局安装", recommended: true, tone: "primary" },
        { id: "install_project", effect: "resource_install_project", label: "当前项目安装", tone: "default" },
        { id: "dismiss", effect: "resource_dismiss_session", label: "本会话不再提醒", tone: "destructive" },
      ],
      risk: "low",
    });
    expect(isBlockingReviewRequest(packInstall)).toBe(false);
    const vPack = validateResourceProposal(packInstall, true);
    expect(vPack.trusted).toBe(true);
    expect(vPack.license).toBe("Apache-2.0");
    expect(vPack.licenseUnverified).toBe(false);
    expect(vPack.metadataSummary).toContain("内置离线科研包");
    expect(vPack.metadataSummary).not.toContain("4b75658a");
    expect(vPack.metadataSummary).toContain("作用域：全部项目");
    expect(vPack.digestSummary).toContain("4b75658a");
    expect(vPack.runtimeLabel).toBe("本地运行 · 已就绪");

    // R2-P0-D: All 4 canonical ResourceSourceOrigin values map accurately; retired legacy values do not match
    expect(formatResourceSourceOrigin("drone_bundled", true)).toBe("内置离线科研包");
    expect(formatResourceSourceOrigin("local_ag", true)).toBe("本机 Antigravity");
    expect(formatResourceSourceOrigin("cached_upstream", true)).toBe("本地缓存源");
    expect(formatResourceSourceOrigin("mixed", true)).toBe("混合来源");
    expect(formatResourceSourceOrigin("bundled", true)).toBeUndefined();
    expect(formatResourceSourceOrigin("local_and_bundled", true)).toBeUndefined();

    const localAg = buildRealBackendDispatchedProposal({
      requestId: "r-local-ag",
      proposalType: "install_missing",
      resourceKind: "local_antigravity",
      targetId: "local_ag:scientific-literature",
      title: "Scientific Literature",
      sourceRepo: ".gemini/config/plugins/scientific-literature",
      license: "Apache-2.0",
      securityBadge: "本机 Antigravity · 安全快照同步",
      metadata: {
        sourceOrigin: "local_ag",
        effectiveConfigDigest: "sha256:1a2b3c4d5e6f7890",
      },
      risk: "low",
    });
    expect(isBlockingReviewRequest(localAg)).toBe(false);
    const vAg = validateResourceProposal(localAg, true);
    expect(vAg.trusted).toBe(true);
    expect(vAg.eyebrowKind).toBe("sync_local_ag");
    expect(vAg.metadataSummary).toContain("本机 Antigravity");
    expect(vAg.metadataSummary).not.toContain("1a2b3c4d");
    expect(vAg.digestSummary).toContain("1a2b3c4d");

    const skillInstallUnknownLicense = buildRealBackendDispatchedProposal({
      requestId: "r-skill-unknown-lic",
      proposalType: "install_missing",
      resourceKind: "skill",
      targetId: "skill:k-dense:pubmed_database",
      title: "PubMed Database",
      sourceRepo: "google-deepmind/science-skills",
      license: "UNSPECIFIED",
      securityBadge: "冠军源白名单 · 安全通过",
      risk: "medium",
    });
    expect(isBlockingReviewRequest(skillInstallUnknownLicense)).toBe(false);
    const vSkill = validateResourceProposal(skillInstallUnknownLicense, true);
    expect(vSkill.trusted).toBe(true);
    expect(vSkill.license).toBe("待核验");
    expect(vSkill.licenseUnverified).toBe(true);
    expect(vSkill.license).not.toBe("MIT");

    const enablePack = buildRealBackendDispatchedProposal({
      requestId: "r-enable-pack",
      proposalType: "enable_existing",
      resourceKind: "pack",
      targetId: "pack:builtin:genomics",
      title: "基因组学与变异注释",
      securityBadge: "内置科研包 · 安全校验通过",
      risk: "low",
    });
    expect(isBlockingReviewRequest(enablePack)).toBe(false);
    expect(validateResourceProposal(enablePack, true).trusted).toBe(true);

    const updateUpstream = buildRealBackendDispatchedProposal({
      requestId: "r-update",
      proposalType: "update_upstream",
      resourceKind: "plugin",
      targetId: "update:inst-lit-001",
      title: "文献检索与引文核验",
      securityBadge: "上游缓存已校验",
      risk: "medium",
    });
    expect(isBlockingReviewRequest(updateUpstream)).toBe(false);
    expect(validateResourceProposal(updateUpstream, true).trusted).toBe(true);

    const dedupArchive = buildRealBackendDispatchedProposal({
      requestId: "r-dedup",
      proposalType: "dedup_archive",
      resourceKind: "skill",
      targetId: "dedup:skill:alphagenome_single_variant_analysis",
      title: "alphagenome_single_variant_analysis",
      license: "本地可撤销归档",
      securityBadge: "已确认非用户自建技能",
      risk: "low",
    });
    expect(isBlockingReviewRequest(dedupArchive)).toBe(false);
    expect(validateResourceProposal(dedupArchive, true).trusted).toBe(true);
  });

  test("P0-1 fail-closed: rejects high risk, missing/unsafe securityBadge, unbacked prefix, escalated option IDs & malformed payloads", () => {
    const highRisk = buildRealBackendDispatchedProposal({
      requestId: "r-high",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "High risk",
      securityBadge: "内置科研包 · 安全校验通过",
      risk: "high",
    });
    expect(isBlockingReviewRequest(highRisk)).toBe(true);
    expect(validateResourceProposal(highRisk, true).trusted).toBe(false);

    // Missing or empty securityBadge
    for (const badge of [undefined, "", "   ", "unverified", "未通过", "high-risk"]) {
      const req = buildRealBackendDispatchedProposal({
        requestId: "r-bad-badge",
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: "Bad badge",
        securityBadge: badge,
        risk: "low",
      });
      expect(validateResourceProposal(req, true).trusted).toBe(false);
    }

    // Non-whitelisted prefix (e.g. skill: on enable_existing or antigravity: on install_missing)
    const badEnablePrefix = buildRealBackendDispatchedProposal({
      requestId: "r-bad-enable",
      proposalType: "enable_existing",
      resourceKind: "skill",
      targetId: "skill:alphagenome_model",
      title: "Unbacked enable prefix",
      securityBadge: "安全通过",
      risk: "low",
    });
    expect(validateResourceProposal(badEnablePrefix, true).trusted).toBe(false);

    const badInstallPrefix = buildRealBackendDispatchedProposal({
      requestId: "r-bad-ag-prefix",
      proposalType: "install_missing",
      resourceKind: "local_antigravity",
      targetId: "antigravity:scientific-literature",
      title: "Old prefix",
      securityBadge: "安全通过",
      risk: "low",
    });
    expect(validateResourceProposal(badInstallPrefix, true).trusted).toBe(false);

    // Escalated option ID even if effect looks valid
    const escalatedOptId = buildRealBackendDispatchedProposal({
      requestId: "r-esc-id",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "Escalated id",
      securityBadge: "安全通过",
      options: [{ id: "allow_always", effect: "resource_install_global", label: "Always", tone: "primary" }],
      risk: "low",
    });
    expect(validateResourceProposal(escalatedOptId, true).trusted).toBe(false);

    // Honest license helper never defaults to MIT
    for (const raw of [undefined, "", "unknown", "UNSPECIFIED", "unverified", "none", "null", "N/A", "TBD", "未知", "—"]) {
      const lic = normalizeProposalLicense(raw, true);
      expect(lic.label).toBe("待核验");
      expect(lic.unverified).toBe(true);
    }

    // Zero-width / control-char & underscore word-boundary securityBadge bypasses must fail closed
    for (const bypassBadge of [
      "bl\u200bocked",
      "un\u200btrusted",
      "未\u200b通过",
      "failed\u0000",
      "high_risk",
      "security_blocked",
      "untrusted_repo",
      "check_failed",
      "status:unverified_pack",
      "待 核验",
    ]) {
      const req = buildRealBackendDispatchedProposal({
        requestId: "r-badge-bypass",
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: "Badge bypass",
        securityBadge: bypassBadge,
        risk: "low",
      });
      expect(validateResourceProposal(req, true).trusted).toBe(false);
    }

    // Case / whitespace bypasses on action and targetId must fail closed
    for (const badAction of ["OTHER", "Other", " other ", "other\n"]) {
      const req = {
        ...buildRealBackendDispatchedProposal({
          requestId: "r-act-bypass",
          proposalType: "install_missing",
          resourceKind: "pack",
          targetId: "pack:builtin:literature",
          title: "Action bypass",
          securityBadge: "内置科研包 · 安全校验通过",
          risk: "low",
        }),
        action: badAction,
      };
      expect(validateResourceProposal(req, true).trusted).toBe(false);
    }
    for (const [pType, badTarget] of [
      ["install_missing", "  pack:builtin:literature  "],
      ["install_missing", "\npack:builtin:literature"],
      ["install_missing", "PACK:BUILTIN:literature"],
      ["install_missing", "skill:a:b:credentials"],
      ["install_missing", "skill:k-dense/credentials"],
      ["dedup_archive", "DEDUP:old_skill"],
      ["dedup_archive", "dedup:protected/ppt-master"],
      ["dedup_archive", "dedup:a/symlink/b"],
    ] as const) {
      const req = buildRealBackendDispatchedProposal({
        requestId: "r-target-bypass",
        proposalType: pType,
        resourceKind: "pack",
        targetId: badTarget,
        title: "Target bypass",
        securityBadge: "内置科研包 · 安全校验通过",
        risk: "low",
      });
      expect(validateResourceProposal(req, true).trusted).toBe(false);
    }

    // Prototype pollution & malformed nested metadata/archiveTargets/options must fail closed
    const pollutedCtx = JSON.parse(
      '{"__proto__":{"polluted":true},"proposalType":"install_missing","targetId":"pack:builtin:literature","title":"Polluted","securityBadge":"安全通过"}',
    );
    expect(
      validateResourceProposal(
        {
          requestId: "r-proto",
          sessionId: "s-proto",
          action: "other",
          subject: "resource_proposal",
          risk: "low",
          scenario: "resource_proposal",
          resourceProposalContext: pollutedCtx,
        },
        true,
      ).trusted,
    ).toBe(false);

    const inheritedCtx = Object.create({
      proposalType: "install_missing",
      targetId: "pack:builtin:literature",
      securityBadge: "安全通过",
    });
    expect(
      validateResourceProposal(
        {
          requestId: "r-inherit",
          sessionId: "s-inherit",
          action: "other",
          subject: "resource_proposal",
          risk: "low",
          scenario: "resource_proposal",
          resourceProposalContext: inheritedCtx,
        },
        true,
      ).trusted,
    ).toBe(false);

    const nestedMetaReq = buildRealBackendDispatchedProposal({
      requestId: "r-nested-meta",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "Nested meta",
      securityBadge: "安全通过",
      metadata: { sourceOrigin: { nested: "bad" } as never },
      risk: "low",
    });
    expect(validateResourceProposal(nestedMetaReq, true).trusted).toBe(false);

    for (const badOptId of ["allow-always", "always", "session", "once", "allow_once", "__proto__", " install_global "]) {
      const req = buildRealBackendDispatchedProposal({
        requestId: "r-bad-opt",
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: "Bad opt id",
        securityBadge: "安全通过",
        options: [{ id: badOptId, effect: "resource_install_global", label: "Approve", tone: "primary" }],
        risk: "low",
      });
      expect(validateResourceProposal(req, true).trusted).toBe(false);
    }

    // Prototype key passed as proposalType to resolveResourceProposalOptions must not throw
    expect(
      resolveResourceProposalOptions(highRisk, "constructor" as never, true).approveOptions,
    ).toEqual([]);
  });

  test("P1-1: honest reload status receipts, binding drift, failed items & protected mixed-pack guard", () => {
    const pending = formatProposalApplyReceipt({ applied: true, reloaded: false, pendingReload: true }, true);
    expect(pending?.title).toBe("配置已保存，当前任务结束后自动重载生效");
    expect(pending?.title).not.toContain("已热重载生效");

    const hot = formatProposalApplyReceipt({ applied: true, reloaded: true, pendingReload: false }, true);
    expect(hot).toMatchObject({ tone: "ok", title: "已热重载生效" });

    const nextSession = formatProposalApplyReceipt(
      { applied: true, reloaded: false, pendingReload: false, matchedSessions: 0 },
      true,
    );
    expect(nextSession?.title).toBe("配置已保存，下次启动会话生效");

    const upToDate = formatProposalApplyReceipt({ applied: false, errorCode: "ALREADY_UP_TO_DATE" }, true);
    expect(upToDate?.title).toBe("当前已是最新版本，无需变更");

    const cancelled = formatProposalApplyReceipt({ applied: false, errorCode: "CANCELLED", cancelled: true }, true);
    expect(cancelled?.title).toBe("已取消，未做任何改动");

    const drift = formatProposalApplyReceipt({ applied: false, errorCode: "APPROVAL_BINDING_DRIFT", requiresRePreview: true }, true);
    expect(drift?.tone).toBe("warn");
    expect(drift?.title).toBe("目标配置已变化，请重新预览后再确认");

    const failed = formatProposalApplyReceipt(
      {
        applied: false,
        error: "APPLY_FAILED",
        failedItems: [{ name: "pubmed-mcp", error: "connection refused" }],
      },
      true,
    );
    expect(failed?.tone).toBe("err");
    expect(failed?.detail).toContain("pubmed-mcp");
    expect(failed?.title).not.toContain("已热重载");

    const syncDeferred = formatPluginSyncReloadStatus(
      { reloadReceipt: { reloaded: 0, deferred: 1, failed: [] } },
      true,
    );
    expect(syncDeferred.title).toBe("配置已保存，当前任务结束后自动重载生效");

    // Non-deferred reloadError & generic error codes must surface as errors (never swallowed)
    const reloadErrReceipt = formatProposalApplyReceipt(
      { applied: true, reloaded: false, reloadError: "MCP server restart timed out" },
      true,
    );
    expect(reloadErrReceipt?.tone).toBe("err");
    expect(reloadErrReceipt?.detail).toContain("timed out");
    const genericErrReceipt = formatProposalApplyReceipt(
      { error: "IO_ERROR", message: "disk full" },
      true,
    );
    expect(genericErrReceipt?.tone).toBe("err");
    expect(genericErrReceipt?.detail).toContain("disk full");

    expect(formatReviewError({ code: "APPROVAL_BINDING_DRIFT" }, true)).toContain("目标配置已变化，请重新预览后再确认");
    expect(formatReviewError({ code: "APPLY_FAILED" }, true)).toContain("未能生效");

    // Protected mixed directory blocks whole-pack archival while allowing verified leaf item
    const protectedMixed: RedundancyAuditItemDto = {
      id: "protected:research-packs/bioskills",
      name: "bioskills",
      kind: "pack",
      classification: "user_authored_protected",
      archivable: false,
      relativePath: "research-packs/bioskills",
      sizeBytes: 5_000_000,
      fileCount: 90,
      reason: { zh: "含自建子项", en: "Mixed" },
    };
    const wholePack: RedundancyAuditItemDto = {
      id: "pack:research-packs/bioskills",
      name: "bioskills",
      kind: "pack",
      classification: "legacy_pack_bloat",
      archivable: true,
      relativePath: "research-packs/bioskills",
      sizeBytes: 5_000_000,
      fileCount: 90,
      reason: { zh: "整包", en: "Pack" },
    };
    const verifiedLeaf: RedundancyAuditItemDto = {
      id: "skill:research-packs/bioskills/clinvar-lookup",
      name: "clinvar-lookup",
      kind: "skill",
      classification: "duplicate_capability",
      archivable: true,
      relativePath: "research-packs/bioskills/clinvar-lookup",
      sizeBytes: 90_000,
      fileCount: 4,
      reason: { zh: "重复叶条目", en: "Leaf" },
    };
    expect(isBlockedByProtectedAsset(wholePack, [protectedMixed])).toBe(true);
    expect(isBlockedByProtectedAsset(verifiedLeaf, [protectedMixed])).toBe(false);
    // Normalization & traversal bypasses against protected assets must stay blocked
    expect(isBlockedByProtectedAsset({ ...wholePack, relativePath: "./research-packs/bioskills" }, [protectedMixed])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...wholePack, relativePath: "research-packs//bioskills" }, [protectedMixed])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...wholePack, relativePath: "research-packs/BioSkills" }, [protectedMixed])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...wholePack, relativePath: "research-packs/foo/../bioskills" }, [protectedMixed])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...wholePack, id: "protected:bioskills", relativePath: undefined }, [protectedMixed])).toBe(true);
    const protectedSkill: RedundancyAuditItemDto = {
      id: "protected:ppt-master",
      name: "ppt-master",
      kind: "skill",
      classification: "user_authored_protected",
      archivable: false,
      relativePath: "ppt-master",
      sizeBytes: 5_000_000,
      fileCount: 100,
      reason: { zh: "用户自建技能", en: "User skill" },
    };
    expect(
      isBlockedByProtectedAsset(
        { ...verifiedLeaf, id: "skill:ppt-master/sub", name: "sub", relativePath: "ppt-master/sub" },
        [protectedSkill],
      ),
    ).toBe(true);
    // toggleArchivableSelection refuses protected/blocked items even if archivable: true is smuggled
    expect(
      toggleArchivableSelection(new Set(), { ...protectedMixed, archivable: true }, [wholePack, verifiedLeaf], [protectedMixed]).size,
    ).toBe(0);
    expect(
      toggleArchivableSelection(new Set(), wholePack, [wholePack, verifiedLeaf], [protectedMixed]).size,
    ).toBe(0);

    // Windows path + empty originalPath resilience
    expect(middleTruncateSkillPath("C:\\Users\\alice\\.pi\\agent\\skills\\research-packs\\scientific\\alphagenome", 36)).toContain("scientific\\alphagenome");
    expect(middleTruncateSkillPath(undefined)).toBe("—");
    expect(
      extractArchiveEntryName({
        id: "skill:foo",
        classification: "duplicate_capability",
        originalPath: "C:\\Users\\alice\\.pi\\skills\\foo",
        archivedRelativePath: "items/foo",
        sha256: "a".repeat(64),
        sizeBytes: 100,
        timestamp: "2026-12-30T00:00:00Z",
        reason: { zh: "重复", en: "Dup" },
      }),
    ).toBe("foo");
  });

  test("UI: RedundancyAuditDrawer cwd passthrough, RESTORE_NAME_CONFLICT vs PARTIAL_RESTORE, reloadSkippedByCancel & APPROVAL_ERROR", async () => {
    // R3-C1: RPC client forwards optional cwd to skills.auditRedundancy and skills.archiveRedundant
    const rpcCalls: Array<{ method: string; args: unknown[] }> = [];
    const rpcApi = createCatalogUpdatesSettingsRpcApi(async (method, args) => {
      rpcCalls.push({ method, args: [...args] });
      return {} as never;
    });
    await rpcApi.auditSkillRedundancy?.({ cwd: "/research/proj-a" });
    await rpcApi.auditSkillRedundancy?.();
    await rpcApi.archiveRedundantSkills?.({ itemIds: ["skill:old"], cwd: "/research/proj-a" });
    expect(rpcCalls).toEqual([
      { method: "skills.auditRedundancy", args: [{ cwd: "/research/proj-a" }] },
      { method: "skills.auditRedundancy", args: [] },
      { method: "skills.archiveRedundant", args: [{ itemIds: ["skill:old"], cwd: "/research/proj-a" }] },
    ]);

    // R3-C1: RedundancyAuditDrawer passes projectCwd to both auditSkillRedundancy and archiveRedundantSkills
    const appDrawer = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "redundancy-drawer", projectCwd: "/research/proj-alpha" } },
    });
    await appDrawer.waitFor("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    expect(appDrawer.texts().join("\n")).toContain('"kind":"auditRedundancy","cwd":"/research/proj-alpha"');
    await appDrawer.press("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    const drawerText = appDrawer.texts().join("\n");
    expect(drawerText).toContain("移出活动目录");
    expect(drawerText).toContain("若目标位置存在同名冲突将中止并保留归档");
    expect(drawerText).not.toContain("预计释放");
    expect(drawerText).not.toContain("释放 1.");
    expect(drawerText).not.toContain("软链");
    expect(drawerText).not.toContain("远程 MCP");
    expect((drawerText.match(/alphagenome_single_variant_analysis/g) ?? []).length).toBe(1);
    expect(appDrawer.shows("id:redundancy-protected-hint-bioskills")).toBe(true);
    expect(drawerText).toContain("含自建内容，整包受保护");
    await appDrawer.press("id:redundancy-archive-submit");
    await appDrawer.waitFor("id:redundancy-notice-banner");
    expect(appDrawer.texts().join("\n")).toContain('"cwd":"/research/proj-alpha"');

    // R3-C2: PARTIAL_RESTORE (status: "partial_restore") refreshes list, shows cleanupError & reloadError, NEVER says 同名冲突
    const appPartial = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "redundancy-drawer", partialRestore: true, reloadError: "session reload exploded" } },
    });
    await appPartial.waitFor("id:redundancy-tab-bar");
    await appPartial.press("归档还原 (1)");
    await appPartial.waitFor("id:redundancy-restore-dedup-20261229-180500");
    await appPartial.press("id:redundancy-restore-dedup-20261229-180500");
    await appPartial.waitFor("id:redundancy-notice-banner");
    const partialText = appPartial.texts().join("\n");
    expect(partialText).toContain("已还原 1 项并尝试重载，但原归档目录清理未完成（已保留记录，可稍后清理");
    expect(partialText).toContain("EBUSY");
    expect(partialText).toContain("session reload exploded");
    expect(partialText).not.toContain("同名文件冲突");
    expect(partialText).not.toContain("同名技能冲突");

    // R3-C2: RESTORE_NAME_CONFLICT reports whole-batch abort with zero files modified
    const appConflict = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "redundancy-drawer", restoreConflict: true } },
    });
    await appConflict.waitFor("id:redundancy-tab-bar");
    await appConflict.press("归档还原 (1)");
    await appConflict.waitFor("id:redundancy-restore-dedup-20261229-180500");
    await appConflict.press("id:redundancy-restore-dedup-20261229-180500");
    await appConflict.waitFor("id:redundancy-notice-banner");
    const conflictText = appConflict.texts().join("\n");
    expect(conflictText).toContain("目标位置存在同名技能冲突，本次还原已中止且未改动任何文件");
    expect(conflictText).toContain("alphagenome_model");
    expect(conflictText).not.toContain("已还原");
    expect(isRestoreConflictError({ code: "RESTORE_NAME_CONFLICT" })).toBe(true);
    expect(formatRestoreNameConflictNotice({ code: "RESTORE_NAME_CONFLICT", conflictPaths: ["/Users/alice/.pi/skills/my_skill"] }, true)).not.toContain("/Users/alice");

    // R2-P0-C P1: archiveRedundant reloadError is surfaced honestly instead of silently ignored
    const appReloadErr = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "redundancy-drawer", reloadError: "session reload exploded" } },
    });
    await appReloadErr.waitFor("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    await appReloadErr.press("id:redundancy-item-skill:alphagenome_single_variant_analysis");
    await appReloadErr.press("id:redundancy-archive-submit");
    await appReloadErr.waitFor("id:redundancy-notice-banner");
    expect(appReloadErr.texts().join("\n")).toContain("session reload exploded");

    // R3-B1: reloadSkippedByCancel: true honestly shows reload cancelled (NEVER "当前任务结束后自动重载生效")
    const skippedFmt = formatProposalApplyReceipt(
      { applied: true, reloaded: false, pendingReload: false, reloadSkippedByCancel: true },
      true,
    );
    expect(skippedFmt?.tone).toBe("warn");
    expect(skippedFmt?.title).toBe("变更已保存，重载已取消（请手动刷新或下一回合生效）");
    expect(skippedFmt?.title).not.toContain("当前任务结束后自动重载生效");

    const appReloadSkipped = await open(HARNESS, {
      width: 1080,
      height: 760,
      host: { params: { scene: "proposal-pack", reloadSkippedByCancel: true } },
    });
    await appReloadSkipped.waitFor("id:resource-proposal-receipt-banner");
    const skippedText = appReloadSkipped.texts().join("\n");
    expect(skippedText).toContain("变更已保存，重载已取消（请手动刷新或下一回合生效）");
    expect(skippedText).not.toContain("当前任务结束后自动重载生效");
    expect(appReloadSkipped.shows("id:resource-proposal-approve-prop-pack")).toBe(false);

    // R3-B1: APPROVAL_ERROR renders dedicated error notice (never mislabeled as "已取消")
    const approvalErrFmt = formatProposalApplyReceipt(
      { applied: false, errorCode: "APPROVAL_ERROR", cancelled: true },
      true,
    );
    expect(approvalErrFmt).toMatchObject({
      tone: "err",
      eyebrow: "审批异常",
      title: "审批确认过程异常，未做任何改动",
    });
    const appApprovalErr = await open(HARNESS, {
      width: 1080,
      height: 760,
      host: { params: { scene: "proposal-pack", approvalError: true } },
    });
    await appApprovalErr.waitFor("id:resource-proposal-receipt-banner");
    const approvalErrText = appApprovalErr.texts().join("\n");
    expect(approvalErrText).toContain("审批确认过程异常，未做任何改动");
    expect(approvalErrText).not.toContain("已取消，未做任何改动");

    // R2-P0-B: Production PermissionApprovalCard subscribes to real resource_proposal_receipt and switches to read-only result card
    const appLiveReceipt = await open(HARNESS, { width: 1080, height: 760, host: { params: { scene: "proposal-pack", pendingReload: true } } });
    await appLiveReceipt.waitFor("id:resource-proposal-receipt-banner");
    const receiptText = appLiveReceipt.texts().join("\n");
    expect(receiptText).toContain("配置已保存，当前任务结束后自动重载生效");
    expect(receiptText).toContain("内置离线科研包");
    // Must NEVER show contradictory pending copy or approval buttons on a read-only receipt card
    expect(receiptText).not.toContain("尚未安装");
    expect(receiptText).not.toContain("仅本次明确确认");
    expect(receiptText).not.toContain("立即生效");
    expect(receiptText).not.toContain("确认并任务后生效");
    expect(receiptText).not.toContain("本次拒绝");
    expect(receiptText).not.toContain("本会话不再提醒");
    expect(appLiveReceipt.shows("id:resource-proposal-approve-prop-pack")).toBe(false);
    expect(appLiveReceipt.shows("id:resource-proposal-deny-prop-pack")).toBe(false);
    expect(appLiveReceipt.shows("id:resource-proposal-mute-prop-pack")).toBe(false);
    expect(receiptText).not.toContain("4b75658a");
    await appLiveReceipt.press("id:resource-proposal-details-toggle-prop-pack");
    await appLiveReceipt.waitFor("id:resource-proposal-digest");
    expect(appLiveReceipt.texts().join("\n")).toContain("4b75658a");

    // R2-P0-B: Full ConversationScreen -> ConversationInlineDecisionDock -> PermissionApprovalCard live receipt flow + dismiss
    const appConv = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "proposal-pack", emitReceiptOnApprove: true } },
    });
    await appConv.waitFor("id:resource-proposal-approve-prop-pack");
    expect(appConv.texts().join("\n")).toContain("混合来源");
    await appConv.press("id:resource-proposal-approve-prop-pack");
    await appConv.waitFor("id:review-receipt-dialog");
    const convReceiptText = appConv.texts().join("\n");
    expect(convReceiptText).toContain("配置已保存，当前任务结束后自动重载生效");
    expect(convReceiptText).not.toContain("尚未安装");
    expect(appConv.shows("id:resource-proposal-approve-prop-pack")).toBe(false);
    await appConv.press("id:resource-proposal-receipt-dismiss-prop-pack");
    expect(appConv.shows("id:review-receipt-dialog")).toBe(false);

    // R2-P0-B: currentlyDisabledGlobally shows gentle notice on enable_existing card
    const appDisabledGlobally = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: { params: { scene: "proposal-enable" } },
    });
    await appDisabledGlobally.waitFor("id:resource-proposal-globally-disabled");
    expect(appDisabledGlobally.texts().join("\n")).toContain("该扩展当前处于全局停用状态");

    // Session & request binding prevents cross-session receipt bleed
    const req = buildRealBackendDispatchedProposal({
      requestId: "req-bound-1",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "Lit",
      securityBadge: "内置科研包 · 安全校验通过",
      risk: "low",
    });
    const tracker = createSessionProposalReceiptTracker();
    tracker.recordRequest(req);
    const wrongSessionEv = {
      type: "resource_proposal_receipt" as const,
      sessionId: "other-session",
      requestId: "req-bound-1",
      receipt: {
        requestId: "req-bound-1",
        sessionId: "other-session",
        targetId: "pack:builtin:literature",
        proposalType: "install_missing" as const,
        applied: true,
        reloaded: true,
        pendingReload: false,
      },
      at: Date.now(),
    };
    expect(matchesProposalRequest(wrongSessionEv, req)).toBe(false);
    expect(tracker.ingestEvent(wrongSessionEv, "sess-r2c-e2e")).toBe(false);
    expect(tracker.latestReceipt()).toBeNull();
    const rightEv = {
      ...wrongSessionEv,
      sessionId: "sess-r2c-e2e",
      receipt: { ...wrongSessionEv.receipt, sessionId: "sess-r2c-e2e", sourceOrigin: "cached_upstream" as const },
    };
    expect(tracker.ingestEvent(rightEv, "sess-r2c-e2e")).toBe(true);
    expect(tracker.getReceipt("req-bound-1")?.sourceOrigin).toBe("cached_upstream");
    tracker.clear();
    expect(tracker.latestReceipt()).toBeNull();
    expect(tracker.getReceipt("req-bound-1")).toBeNull();
  });

  test("Adversarial R3 closure: receipt injection fail-closed, bounded eviction, malformed IDs & PARTIAL_RESTORE edge cases", async () => {
    // 1. High-risk / unknown-risk / untrusted / missing-context proposals NEVER match or store receipts
    const highRiskReq = buildRealBackendDispatchedProposal({
      requestId: "req-high-1",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "High Risk",
      securityBadge: "内置科研包 · 安全校验通过",
      risk: "high",
    });
    const blockedReq = buildRealBackendDispatchedProposal({
      requestId: "req-blocked-1",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "Blocked",
      securityBadge: "blocked",
      risk: "medium",
    });
    const missingCtxReq: PermissionRequest = {
      requestId: "req-noctx-1",
      sessionId: "sess-r2c-e2e",
      action: "other",
      subject: "resource_proposal",
      risk: "low",
      scenario: "resource_proposal",
    };
    const forgedHighEv = {
      type: "resource_proposal_receipt" as const,
      sessionId: "sess-r2c-e2e",
      requestId: "req-high-1",
      receipt: {
        requestId: "req-high-1",
        sessionId: "sess-r2c-e2e",
        targetId: "pack:builtin:literature",
        proposalType: "install_missing" as const,
        applied: true,
        reloaded: true,
        pendingReload: false,
      },
      at: Date.now(),
    };
    expect(matchesProposalRequest(forgedHighEv, highRiskReq)).toBe(false);
    expect(matchesProposalRequest({ ...forgedHighEv, requestId: "req-blocked-1", receipt: { ...forgedHighEv.receipt, requestId: "req-blocked-1" } }, blockedReq)).toBe(false);
    expect(matchesProposalRequest({ ...forgedHighEv, requestId: "req-noctx-1", receipt: { ...forgedHighEv.receipt, requestId: "req-noctx-1" } }, missingCtxReq)).toBe(false);

    const tracker = createSessionProposalReceiptTracker();
    tracker.recordRequest(highRiskReq);
    tracker.recordRequest(blockedReq);
    tracker.recordRequest(missingCtxReq);
    expect(tracker.ingestEvent(forgedHighEv, "sess-r2c-e2e")).toBe(false);
    expect(tracker.latestReceipt()).toBeNull();

    // 2. Malformed event / prototype keys / mismatched or untrimmed IDs are rejected
    expect(isValidProposalReceiptEvent({ ...forgedHighEv, requestId: "" })).toBe(false);
    expect(isValidProposalReceiptEvent({ ...forgedHighEv, requestId: " req-high-1 " })).toBe(false);
    expect(isValidProposalReceiptEvent({ ...forgedHighEv, requestId: "__proto__" })).toBe(false);
    expect(isValidProposalReceiptEvent({ ...forgedHighEv, receipt: { ...forgedHighEv.receipt, sessionId: "" } })).toBe(false);
    expect(isValidProposalReceiptEvent({ ...forgedHighEv, receipt: { ...forgedHighEv.receipt, targetId: "pack:builtin:lit\u202e" } })).toBe(false);
    expect(
      resolveReceiptEventRequestId({
        ...forgedHighEv,
        requestId: "req-a",
        receipt: { ...forgedHighEv.receipt, requestId: "req-b" },
      }),
    ).toBeNull();

    // 3. Capacity cap evicts BOTH knownRequests and receiptsByRequestId (no unbounded growth beyond 32)
    for (let i = 1; i <= 40; i++) {
      const id = `req-cap-${i}`;
      const r = buildRealBackendDispatchedProposal({
        requestId: id,
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: `Pack ${i}`,
        securityBadge: "内置科研包 · 安全校验通过",
        risk: "low",
      });
      tracker.recordRequest(r);
      const ok = tracker.ingestEvent(
        {
          type: "resource_proposal_receipt",
          sessionId: "sess-r2c-e2e",
          requestId: id,
          receipt: {
            requestId: id,
            sessionId: "sess-r2c-e2e",
            targetId: "pack:builtin:literature",
            proposalType: "install_missing",
            applied: true,
            reloaded: true,
            pendingReload: false,
          },
          at: Date.now(),
        },
        "sess-r2c-e2e",
      );
      expect(ok).toBe(true);
    }
    for (let i = 1; i <= 8; i++) {
      expect(tracker.getReceipt(`req-cap-${i}`)).toBeNull();
    }
    for (let i = 9; i <= 40; i++) {
      expect(tracker.getReceipt(`req-cap-${i}`)?.applied).toBe(true);
    }

    // 4. Offline createReviews refuses to record or ingest receipts
    const reviews = createReviews();
    const validReq = buildRealBackendDispatchedProposal({
      requestId: "req-offline-1",
      proposalType: "install_missing",
      resourceKind: "pack",
      targetId: "pack:builtin:literature",
      title: "Offline test",
      securityBadge: "内置科研包 · 安全校验通过",
      risk: "low",
    });
    reviews.reset(true);
    reviews.receive({ type: "permission_request", request: validReq }, "sess-r2c-e2e", {} as never);
    reviews.receive(
      {
        type: "resource_proposal_receipt",
        sessionId: "sess-r2c-e2e",
        requestId: "req-offline-1",
        receipt: {
          requestId: "req-offline-1",
          sessionId: "sess-r2c-e2e",
          targetId: "pack:builtin:literature",
          proposalType: "install_missing",
          applied: true,
          reloaded: true,
          pendingReload: false,
        },
        at: Date.now(),
      },
      "sess-r2c-e2e",
      {} as never,
    );
    expect(reviews.latestProposalReceipt()).toBeNull();
    expect(reviews.getProposalReceipt("req-offline-1")).toBeNull();

    // 5. UI fail-closed under forged receipt injection on untrusted/failsafe proposal
    const appInjected = await open(HARNESS, {
      width: 1080,
      height: 760,
      host: { params: { scene: "proposal-failsafe", pendingReload: true } },
    });
    await appInjected.waitFor("id:resource-proposal-failsafe-banner");
    expect(appInjected.shows("id:resource-proposal-receipt-banner")).toBe(false);
    expect(appInjected.shows("id:resource-proposal-deny-prop-failsafe")).toBe(true);
    expect(appInjected.shows("id:resource-proposal-approve-prop-failsafe")).toBe(false);

    // 6. Redundancy PARTIAL_RESTORE cleanup-incomplete, malformed reloadReceipt & protected path smuggling
    expect(formatPartialRestoreNotice(1, 0, undefined, true)).toContain("原归档目录清理未完成");
    expect(formatPartialRestoreNotice(1, 0, undefined, true)).not.toContain("未能还原 0 项");
    expect(formatPartialRestoreNotice(0, 0, "reload err", true)).toContain("reload err");
    expect(
      extractRedundancyReloadError({
        reloadReceipt: {
          reloaded: 0,
          deferred: 0,
          failed: [null as never, { sessionId: "s1", error: "reload boom" }],
        },
      }),
    ).toBe("s1: reload boom");
    const protNoPath: RedundancyAuditItemDto = {
      id: "protected:custom-skill",
      name: "custom-skill",
      kind: "skill",
      classification: "user_authored_protected",
      archivable: false,
      sizeBytes: 100,
      fileCount: 1,
      reason: { zh: "受保护", en: "Protected" },
    };
    const smuggled: RedundancyAuditItemDto = {
      id: " protected:ppt-master",
      name: "custom-skill",
      kind: "skill",
      classification: "duplicate_capability",
      archivable: true,
      relativePath: "custom-skill",
      sizeBytes: 100,
      fileCount: 1,
      reason: { zh: "重复", en: "Dup" },
    };
    expect(isBlockedByProtectedAsset(smuggled, [protNoPath])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...smuggled, id: "skill:custom-skill" }, [protNoPath])).toBe(true);
    expect(isBlockedByProtectedAsset({ ...smuggled, id: "skill:abs", name: "abs", relativePath: "/etc/passwd" }, [])).toBe(true);

    // 7. R4 adversarial closure: unsanitized reloadError fallback, extended path/BiDi redaction, RPC envelopes & R3-B1 edge combinations
    const stackReloadErr = extractRedundancyReloadError({
      reloadError: "at reloadMcp (/Users/alice/secret.ts:10:2) Bearer sk-1234567890",
    });
    expect(stackReloadErr).toBe("reload failed");
    expect(stackReloadErr).not.toContain("/Users/alice");
    expect(stackReloadErr).not.toContain("sk-1234567890");
    expect(extractRedundancyReloadError({ reloadError: "\x1b[31m\x00\x07" })).toBe("reload failed");
    expect(
      extractRedundancyReloadError({
        reloadReceipt: { reloaded: 0, deferred: 0, failed: [{ sessionId: "", error: "at boom (/Users/alice/app.ts:1:1)" }] },
      }),
    ).toBe("reload failed");

    // RESTORE_NAME_CONFLICT vs PARTIAL_RESTORE strict separation + path/BiDi/envelope redaction
    expect(isPartialRestoreError({ code: "RESTORE_NAME_CONFLICT" })).toBe(false);
    expect(isRestoreConflictError({ code: "PARTIAL_RESTORE" })).toBe(false);
    const winConflict = formatRestoreNameConflictNotice(
      { code: "RESTORE_NAME_CONFLICT", conflictPaths: ["C:/Users/alice/.pi/skills/my_skill", "/Users/Jane Doe/.pi/skills/space_skill", "/Volumes/LabSecret/alice/vol_skill"] },
      true,
    );
    expect(winConflict).toContain("my_skill");
    expect(winConflict).toContain("space_skill");
    expect(winConflict).toContain("vol_skill");
    expect(winConflict).not.toContain("C:/Users");
    expect(winConflict).not.toContain("Jane");
    expect(winConflict).not.toContain("Volumes");
    expect(winConflict).not.toContain("已还原");
    const bidiConflict = formatRestoreNameConflictNotice(
      { code: "RESTORE_NAME_CONFLICT", conflictPaths: ["bad\u202e\u009b31mskill"] },
      true,
    );
    expect(bidiConflict).not.toContain("\u202e");
    expect(bidiConflict).not.toContain("\u009b");
    const httpEnvelopeConflict = {
      ok: false,
      code: "RESTORE_NAME_CONFLICT",
      error: "Restore aborted: target already exists: env_skill\nstack line",
    };
    expect(isRestoreConflictError(httpEnvelopeConflict)).toBe(true);
    expect(isPartialRestoreError(httpEnvelopeConflict)).toBe(false);
    expect(formatRestoreNameConflictNotice(httpEnvelopeConflict, true)).toContain("env_skill");
    const nestedConflict = { error: { errorCode: "RESTORE_NAME_CONFLICT", message: "target already exists: nested_skill" } };
    expect(isRestoreConflictError(nestedConflict)).toBe(true);
    expect(formatRestoreNameConflictNotice(nestedConflict, true)).toContain("nested_skill");

    const partialRedacted = formatPartialRestoreNotice(
      1,
      Number.NaN,
      "EBUSY C:/Users/alice/reload",
      true,
      "EBUSY: rmdir C:/Users/alice/archive /Volumes/LabSecret/a \u202e\u009b31m",
    );
    expect(partialRedacted).toContain("EBUSY");
    expect(partialRedacted).not.toContain("C:/Users/alice");
    expect(partialRedacted).not.toContain("Volumes/LabSecret");
    expect(partialRedacted).not.toContain("\u202e");
    expect(partialRedacted).not.toContain("\u009b");
    expect(partialRedacted).not.toContain("同名");

    // R3-B1 combinations: reloadSkippedByCancel + failedItems, pendingReload/reloaded precedence, whitespace errorCode & non-string message
    const skippedWithFailed = formatProposalApplyReceipt(
      {
        applied: true,
        reloaded: false,
        pendingReload: false,
        reloadSkippedByCancel: true,
        reloadError: "Cancelled before hot reload completed",
        failedItems: [{ name: "skill-x", error: "checksum failed" }],
      },
      true,
    );
    expect(skippedWithFailed?.tone).toBe("warn");
    expect(skippedWithFailed?.title).not.toContain("当前任务结束后自动重载生效");
    expect(skippedWithFailed?.detail).toContain("skill-x");
    expect(skippedWithFailed?.detail).toContain("Cancelled");
    expect(
      formatProposalApplyReceipt({ applied: true, reloaded: false, pendingReload: true, reloadSkippedByCancel: true }, true)?.title,
    ).toBe("配置已保存，当前任务结束后自动重载生效");
    expect(
      formatProposalApplyReceipt({ applied: true, reloaded: true, pendingReload: false, reloadSkippedByCancel: true }, true)?.title,
    ).toBe("已热重载生效");
    const wsErrorCodeApproval = formatProposalApplyReceipt(
      { applied: false, errorCode: "  ", error: "APPROVAL_ERROR", cancelled: true, message: 500 as unknown as string },
      true,
    );
    expect(wsErrorCodeApproval).toMatchObject({ tone: "err", eyebrow: "审批异常", title: "审批确认过程异常，未做任何改动" });
    expect(() =>
      formatProposalApplyReceipt(
        { applied: true, reloaded: false, pendingReload: false, reloadSkippedByCancel: true, reloadError: { bad: 1 } as unknown as string },
        true,
      ),
    ).not.toThrow();

    // R3-C1 UI E2E: active project switch triggers re-audit with new cwd & drops stale delayed response from old project
    const appSwitch = await open(HARNESS, {
      width: 1200,
      height: 820,
      host: {
        params: {
          scene: "redundancy-drawer",
          projectCwd: "/research/proj-alpha",
          switchToProjectCwd: "/research/proj-beta",
          staleRace: true,
        },
      },
    });
    await appSwitch.waitFor("id:redundancy-item-skill:fresh_proj_beta_only");
    // Wait past the 140ms delayed proj-alpha audit response to prove epoch drops stale overwrite
    await new Promise((r) => setTimeout(r, 240));
    expect(appSwitch.shows("id:redundancy-item-skill:fresh_proj_beta_only")).toBe(true);
    expect(appSwitch.shows("id:redundancy-item-skill:stale_proj_alpha_only")).toBe(false);
    await appSwitch.press("id:redundancy-item-skill:fresh_proj_beta_only");
    await appSwitch.press("id:redundancy-archive-submit");
    await appSwitch.waitFor("id:redundancy-notice-banner");
    expect(appSwitch.texts().join("\n")).toContain('"cwd":"/research/proj-beta"');

    // Security micro-fixes: spaced-username/dir extended path redaction before sanitizePluginError, leaf-only conflict extraction & non-string code safety
    for (const [sample, forbidden] of [
      ["EBUSY: rmdir /Users/Jane Doe/.pi/archive failed", ["Jane", "Doe", ".pi", "archive"]],
      ["EPERM: unlink '/Users/Jane Doe/My Archive'", ["Jane", "Doe", "My Archive"]],
      ["Access denied at C:/Users/alice/.pi/archive: EACCES", ["C:/", "alice", ".pi", "archive"]],
      ["Failed removing /Library/Application Support/Drone/skills", ["Application Support", "Drone", "skills"]],
      ["Cross-device cleanup failed in /Volumes/My Lab Drive/archive", ["My Lab Drive", "archive"]],
      ["Cannot move ~\\Users\\alice\\skills", ["alice", "skills"]],
    ] as const) {
      const sanitized = sanitizeRedundancyText(sample);
      expect(sanitized).toContain("[path]");
      for (const leak of forbidden) {
        expect(sanitized).not.toContain(leak);
      }
    }
    const leafOnlyConflict = formatRestoreNameConflictNotice(
      {
        code: "RESTORE_NAME_CONFLICT",
        conflictPaths: [
          "'/Users/Jane Doe/.pi/skills/my_skill'",
          "research-packs/bioskills/clinvar-lookup",
          "\"C:\\Users\\alice\\skills\\nested_leaf\"",
        ],
      },
      true,
    );
    expect(leafOnlyConflict).toContain("my_skill");
    expect(leafOnlyConflict).toContain("clinvar-lookup");
    expect(leafOnlyConflict).toContain("nested_leaf");
    expect(leafOnlyConflict).not.toContain("Jane");
    expect(leafOnlyConflict).not.toContain("research-packs");
    expect(leafOnlyConflict).not.toContain("bioskills");
    expect(leafOnlyConflict).not.toContain("alice");
    expect(leafOnlyConflict).not.toContain("'");
    expect(leafOnlyConflict).not.toContain('"');
    expect(() => isPartialRestoreError({ code: 500, status: "restored" })).not.toThrow();
    expect(isPartialRestoreError({ code: 500, status: "restored" })).toBe(false);
  });
});
