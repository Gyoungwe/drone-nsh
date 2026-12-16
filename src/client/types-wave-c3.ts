export type PluginBundleMcpExposure = "deferred" | "codemode";

export interface PluginBundleSkillPreview {
  readonly slug: string;
  readonly name: string;
  readonly fileCount: number;
}

export interface PluginBundleMcpPreview {
  readonly name: string;
  readonly transport: "https" | "stdio";
  readonly url?: string;
  readonly command?: string;
  readonly args?: readonly string[];
  readonly exposure: PluginBundleMcpExposure;
  readonly blockedReason?: string;
  readonly installed?: boolean;
}

export interface PluginBundleSummary {
  readonly isCompositePlugin: boolean;
  readonly skills: readonly PluginBundleSkillPreview[];
  readonly mcpServers: readonly PluginBundleMcpPreview[];
  readonly skippedClaudeHooks: readonly string[];
  readonly skippedClaudeCommands: readonly string[];
}

export interface CleanupIdleCapabilityInput {
  readonly kind: "skill" | "mcp";
  readonly id: string;
  readonly action: "disable" | "remove";
}

export type UsageCleanupInput = CleanupIdleCapabilityInput;

export interface UsageCleanupCandidate extends Pick<UsageCleanupInput, "kind" | "id"> {
  readonly name: string;
  readonly source?: string;
  readonly usageCount: number;
  readonly lastUsedAt: string | null;
  readonly idleDays: number | null;
  readonly enabled: boolean;
  readonly removable: boolean;
}

export interface CleanupIdleCapabilityResult {
  readonly ok: boolean;
  readonly kind?: "skill" | "mcp";
  readonly id?: string;
  readonly action?: "disable" | "remove";
  readonly message?: string;
}

declare module "./protocol.generated" {
  interface InstallSkillInput {
    readonly dryRun?: boolean;
    readonly installMcp?: boolean;
    readonly mcpExposure?: PluginBundleMcpExposure;
  }

  interface UsageStatsReport {
    readonly cleanupCandidates?: readonly UsageCleanupCandidate[];
  }
}
