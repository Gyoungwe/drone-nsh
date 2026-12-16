export type PluginBundleMcpExposure = "deferred" | "codemode";

export interface PluginBundleSkillPreview {
  readonly slug: string;
  readonly name: string;
  readonly fileCount: number;
}

export interface PluginBundleMcpPreview {
  readonly name: string;
  readonly transport: "https" | "stdio" | (string & {});
  readonly url?: string;
  readonly command?: string;
  readonly defaultExposure?: PluginBundleMcpExposure;
  readonly blocked?: boolean;
  readonly blockedReason?: string | null;
}

export interface PluginBundleSummary {
  readonly isCompositePlugin: boolean;
  readonly pluginName?: string;
  readonly skills: readonly PluginBundleSkillPreview[];
  readonly mcpServers: readonly PluginBundleMcpPreview[];
  readonly skippedClaudeHooks: readonly string[];
  readonly skippedClaudeCommands: readonly string[];
  readonly installedSkillCount?: number;
  readonly installedMcpCount?: number;
}

export interface UsageCleanupCandidate {
  readonly kind: "skill" | "mcp";
  readonly id: string;
  readonly name: string;
  readonly usageCount: number;
  readonly lastUsedAt?: string | null;
  readonly idleDays?: number | null;
  readonly enabled?: boolean;
  readonly reason?: "never_used" | "idle_30d" | (string & {});
}

export interface CleanupIdleCapabilityInput {
  readonly kind: "skill" | "mcp";
  readonly id: string;
  readonly action: "disable" | "remove";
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
    readonly installMcp?: boolean;
    readonly mcpExposure?: PluginBundleMcpExposure;
  }

  interface UsageStatsReport {
    readonly cleanupCandidates?: readonly UsageCleanupCandidate[];
  }
}
