import { host, mount, signal, Text, View } from "nsh";
import type {
  CleanupIdleCapabilityInput,
  InstallSkillInput,
  IntegrationToggleEntry,
  PluginBundleSummary,
  UsageCleanupCandidate,
} from "../../../../src/client";
import { setLanguage, type Language } from "../../../../src/i18n";
import { applyDroneTheme, palette } from "../../../../src/theme";
import { McpServerCard } from "../../../../src/screens/settings/McpServerCard";
import { SkillCatalogModal } from "../../../../src/screens/settings/SkillCatalogModal";
import { UsageStatsSection } from "../../../../src/screens/settings/UsageStatsSection";
import { createMockFixtureDriver } from "../../../mocks";

export default function WaveC3Harness() {
  applyDroneTheme();

  const params = (host.params ?? {}) as {
    mode?: "plugin-bundle" | "plugin-bundle-skip-mcp" | "idle-cleanup" | "idle-cleanup-empty" | "mcp-card";
    language?: Language;
    failOnce?: boolean;
    defaultCodemode?: boolean;
  };
  setLanguage(params.language ?? "zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (params.mode === "plugin-bundle" || params.mode === "plugin-bundle-skip-mcp") {
    const lastPayload = signal<string>("");
    const modalOpen = signal(true);
    let failedOnce = false;

    client.settings.installSkill = async (input: InstallSkillInput) => {
      if (!input.previewOnly) {
        if (params.failOnce && !failedOnce) {
          failedOnce = true;
          throw new Error("模拟网络超时，请重试");
        }
        lastPayload.set(JSON.stringify(input));
      }
      const isWrite = !input.previewOnly && !input.dryRun;
      const effectiveExposure = input.mcpExposure ?? (params.defaultCodemode ? "codemode" : "deferred");
      const bundle: PluginBundleSummary = {
        isCompositePlugin: true,
        skills: [
          { slug: "single-cell-qc", name: "Single-Cell QC", fileCount: 4 },
          { slug: "pathway-enrich", name: "Pathway Enrichment", fileCount: 3 },
        ],
        mcpServers: [
          {
            name: "pubmed-readonly",
            transport: "https",
            url: "https://mcp.pubmed.example/v1",
            exposure: effectiveExposure,
            ...(isWrite ? { installed: input.installMcp !== false } : {}),
          },
          {
            name: "unsafe-shell",
            transport: "stdio",
            command: "bash",
            args: ["-c", "evil"],
            exposure: "deferred",
            blockedReason: "未签名本地命令被零信任闸门拦截",
            ...(isWrite ? { installed: false } : {}),
          },
        ],
        skippedClaudeHooks: ["PreToolUse", "PostToolUse"],
        skippedClaudeCommands: ["/deploy-lab"],
      };
      return {
        ok: true,
        previewOnly: Boolean(input.previewOnly),
        blocked: false,
        scope: input.scope ?? "global",
        slug: input.slug ?? "life-sci-suite",
        name: "Life Sciences Composite Suite",
        description: "Composite plugin containing skills and read-only MCP connectors.",
        license: "Apache-2.0",
        sourceRepo: "anthropics/life-sciences",
        commitSha: "a1b2c3d4e5f6",
        targetPath: "/Users/scientist/.drone/skills/life-sci-suite",
        fileCount: 7,
        totalBytes: 14_336,
        hasScripts: false,
        requiresScriptApproval: true,
        scriptsReview: [],
        securityFindings: [],
        skippedUnsupported: [],
        pluginBundle: bundle,
      };
    };

    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 16 }}>
        <Text testID="wave-c3-last-install-payload">{lastPayload()}</Text>
        <SkillCatalogModal
          open={modalOpen()}
          client={client}
          initialPreviewSpec={{ source: "anthropics/life-sciences@life-sci-suite", slug: "life-sci-suite" }}
          onClose={() => modalOpen.set(false)}
          onInstalled={() => {}}
        />
      </View>
    );
  }

  if (params.mode === "idle-cleanup" || params.mode === "idle-cleanup-empty") {
    const cleanupCalls = signal<string>("");
    let failNext = Boolean(params.failOnce);
    let candidates: UsageCleanupCandidate[] =
      params.mode === "idle-cleanup-empty"
        ? []
        : [
            {
              kind: "mcp",
              id: "legacy-pubmed",
              name: "Legacy PubMed MCP",
              source: "mcp.json",
              usageCount: 2,
              lastUsedAt: "2026-11-01T00:00:00.000Z",
              idleDays: 45,
              enabled: true,
              removable: true,
            },
            {
              kind: "skill",
              id: "stale-skill",
              name: "Stale Analysis Skill",
              source: "global",
              usageCount: 0,
              lastUsedAt: null,
              idleDays: 60,
              enabled: true,
              removable: true,
            },
            {
              kind: "skill",
              id: "protected-skill",
              name: "Protected Builtin Skill",
              source: "project",
              usageCount: 0,
              lastUsedAt: null,
              idleDays: null,
              enabled: true,
              removable: false,
            },
          ];

    const origGetUsageStats = client.settings.getUsageStats!.bind(client.settings);
    client.settings.getUsageStats = async (query) => {
      const base = await origGetUsageStats(query);
      return { ...base, cleanupCandidates: [...candidates] };
    };

    client.settings.cleanupIdleCapability = async (input: CleanupIdleCapabilityInput) => {
      const prev = cleanupCalls() ? JSON.parse(cleanupCalls()) : [];
      prev.push(input);
      cleanupCalls.set(JSON.stringify(prev));
      if (failNext) {
        failNext = false;
        throw new Error("模拟清理写入失败");
      }
      if (input.action === "disable") {
        candidates = candidates.map((c) =>
          c.kind === input.kind && c.id === input.id ? { ...c, enabled: false } : c,
        );
      } else {
        candidates = candidates.filter((c) => !(c.kind === input.kind && c.id === input.id));
      }
      return { ok: true, kind: input.kind, id: input.id, action: input.action };
    };

    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 16 }}>
        <Text testID="wave-c3-cleanup-calls">{cleanupCalls()}</Text>
        <UsageStatsSection client={client} contentWidth={920} />
      </View>
    );
  }

  // mode === "mcp-card"
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString();
  const activeServer: IntegrationToggleEntry = {
    id: "biomcp",
    name: "BioMCP",
    kind: "mcp",
    detail: "https://mcp.biomcp.org · codemode",
    enabled: true,
    transport: "https",
    url: "https://mcp.biomcp.org",
    exposure: "codemode",
    usageCount: 12,
    lastUsedAt: twoDaysAgo,
  };
  const idleServer: IntegrationToggleEntry = {
    id: "idle-srv",
    name: "Idle Archive MCP",
    kind: "mcp",
    detail: "stdio · deferred",
    enabled: true,
    transport: "stdio",
    command: "npx archive-mcp",
    exposure: "deferred",
    usageCount: 0,
    lastUsedAt: null,
  };
  const invalidUsageServer: IntegrationToggleEntry = {
    id: "invalid-usage-srv",
    name: "Invalid Usage MCP",
    kind: "mcp",
    detail: "https://mcp.invalid.example",
    enabled: true,
    transport: "https",
    url: "https://mcp.invalid.example",
    exposure: "deferred",
    usageCount: Number.NaN,
    lastUsedAt: "not-a-date",
  };

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas, padding: 16, gap: 12 }}>
      <McpServerCard
        server={activeServer}
        index={0}
        expanded={false}
        loadingTools={false}
        refreshing={false}
        refreshResult={null}
        canRefresh={false}
        canUpdateExposure={false}
        onRefresh={() => {}}
        onToggleTools={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
        onToggleEnabled={() => {}}
        onChangeExposure={() => {}}
      />
      <McpServerCard
        server={idleServer}
        index={1}
        expanded={false}
        loadingTools={false}
        refreshing={false}
        refreshResult={null}
        canRefresh={false}
        canUpdateExposure={false}
        onRefresh={() => {}}
        onToggleTools={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
        onToggleEnabled={() => {}}
        onChangeExposure={() => {}}
      />
      <McpServerCard
        server={invalidUsageServer}
        index={2}
        expanded={false}
        loadingTools={false}
        refreshing={false}
        refreshResult={null}
        canRefresh={false}
        canUpdateExposure={false}
        onRefresh={() => {}}
        onToggleTools={() => {}}
        onEdit={() => {}}
        onRemove={() => {}}
        onToggleEnabled={() => {}}
        onChangeExposure={() => {}}
      />
    </View>
  );
}

mount(WaveC3Harness);
