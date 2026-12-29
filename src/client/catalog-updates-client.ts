import type {
  BioContextBrowseParams,
  BioContextBrowseResult,
  BioContextServerToolsParams,
  BioContextServerToolsResult,
  McpReloadReceipt,
  SkillsCheckUpdatesInput,
  SkillsCheckUpdatesResult,
  SkillsUpdateInput,
  SkillsUpdateResult,
} from "./protocol.generated";
import type { RpcInvokeFn } from "./rust-pipe-comments";

export type RedundancyClassification =
  | "superseded_by_builtin"
  | "duplicate_capability"
  | "legacy_pack_bloat"
  | "redundant_mcp"
  | "user_authored_protected"
  | "system_symlink_protected";

export interface RedundancyLocalizedReason {
  readonly zh: string;
  readonly en: string;
}

export interface RedundancyAuditItemDto {
  readonly id: string;
  readonly name: string;
  readonly kind: "skill" | "pack" | "mcp";
  readonly classification: RedundancyClassification;
  readonly archivable: boolean;
  readonly relativePath?: string;
  readonly authoritativeReplacement?: string;
  readonly sizeBytes: number;
  readonly fileCount: number;
  readonly skillCount?: number;
  readonly diskSizeWarning?: boolean;
  readonly reason: RedundancyLocalizedReason;
}

export interface RedundancyArchiveEntryDto {
  readonly id: string;
  readonly classification: RedundancyClassification;
  readonly originalPath: string;
  readonly archivedRelativePath: string;
  readonly sha256: string;
  readonly sizeBytes: number;
  readonly timestamp: string;
  readonly reason: RedundancyLocalizedReason;
  readonly restoredAt?: string;
}

export interface RedundancyArchiveManifestDto {
  readonly schemaVersion: 1;
  readonly archiveId: string;
  readonly createdAt: string;
  readonly entries: readonly RedundancyArchiveEntryDto[];
  readonly entryCount: number;
  readonly remainingCount: number;
  readonly totalBytes: number;
}

export interface RedundancyAuditSummaryDto {
  readonly totalItems: number;
  readonly archivableCount: number;
  readonly protectedCount: number;
  readonly mcpAdvisoryCount: number;
  readonly estimatedSavingsBytes: number;
  readonly byClassification: Readonly<Record<RedundancyClassification, number>>;
}

export interface RedundancyAuditResult {
  readonly auditedAt: string;
  readonly skillsRoot: string;
  readonly items: readonly RedundancyAuditItemDto[];
  readonly archivableItems: readonly RedundancyAuditItemDto[];
  readonly protectedItems: readonly RedundancyAuditItemDto[];
  readonly mcpAdvisories: readonly RedundancyAuditItemDto[];
  readonly summary: RedundancyAuditSummaryDto;
  readonly archives: readonly RedundancyArchiveManifestDto[];
}

export interface RedundancyArchiveResult {
  readonly archiveId: string;
  readonly archiveDir: string;
  readonly manifestPath: string;
  readonly archived: readonly RedundancyArchiveEntryDto[];
  readonly totalBytes: number;
  readonly reloadReceipt?: McpReloadReceipt;
  readonly reloadError?: string;
}

export interface RedundancyRestoreResult {
  readonly archiveId: string;
  readonly restored: readonly RedundancyArchiveEntryDto[];
  readonly remainingCount: number;
  readonly code?: string;
  readonly partialRestore?: boolean;
  readonly reloadReceipt?: McpReloadReceipt;
  readonly reloadError?: string;
}

export interface DroneCatalogUpdatesSettingsApi {
  browseBioContextCatalog(params?: BioContextBrowseParams): Promise<BioContextBrowseResult>;
  getBioContextServerTools(params: BioContextServerToolsParams | string): Promise<BioContextServerToolsResult>;
  checkSkillUpdates(input?: SkillsCheckUpdatesInput): Promise<SkillsCheckUpdatesResult>;
  updateSkills(input?: SkillsUpdateInput): Promise<SkillsUpdateResult>;
  auditSkillRedundancy?(): Promise<RedundancyAuditResult>;
  archiveRedundantSkills?(input: { readonly itemIds: readonly string[] }): Promise<RedundancyArchiveResult>;
  restoreRedundancyArchive?(input: {
    readonly archiveId: string;
    readonly itemIds?: readonly string[];
  }): Promise<RedundancyRestoreResult>;
}

export function createCatalogUpdatesSettingsRpcApi(
  invoke: RpcInvokeFn,
): DroneCatalogUpdatesSettingsApi {
  return {
    browseBioContextCatalog: (params) =>
      invoke("settings.browseBioContextCatalog", params !== undefined ? [params] : []),
    getBioContextServerTools: (params) =>
      invoke("settings.getBioContextServerTools", [params]),
    checkSkillUpdates: (input) =>
      invoke("skills.checkUpdates", input !== undefined ? [input] : []),
    updateSkills: (input) =>
      invoke("skills.update", input !== undefined ? [input] : []),
    auditSkillRedundancy: () => invoke("skills.auditRedundancy", []),
    archiveRedundantSkills: (input) => invoke("skills.archiveRedundant", [input]),
    restoreRedundancyArchive: (input) => invoke("skills.restoreArchive", [input]),
  };
}
