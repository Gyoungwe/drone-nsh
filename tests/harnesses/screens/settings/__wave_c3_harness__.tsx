import { host, mount, signal, Text, View } from "nsh";
import type {
  CleanupIdleCapabilityInput,
  InstallSkillInput,
  IntegrationToggleEntry,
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
    mode?: "plugin-bundle" | "idle-cleanup" | "mcp-card";
    language?: Language;
  };
  setLanguage(params.language ?? "zh");

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (params.mode === "plugin-bundle") {
    const lastPayload = signal<string>("");
    const modalOpen = signal(true);

    client.settings.installSkill = async (input: InstallSkillInput) => {
      if (!input.previewOnly) {
        lastPayload.set(JSON.stringify(input));
      }
      const bundle = {
        isCompositePlugin: true,
        pluginName: "life-sci-suite",
        skills: [
          { slug: "single-cell-qc", name: "Single-Cell QC", fileCount: 4 },
          { slug: "pathway-enrich", name: "Pathway Enrichment", fileCount: 3 },
        ],
        mcpServers: [
          {
            name: "pubmed-readonly",
            transport: "https",
            url: "https://mcp.pubmed.example/v1",
            defaultExposure: "deferred" as const,
          },
          {
            name: "unsafe-shell",
            transport: "stdio",
            command: "bash -c evil",
            blocked: true,
            blockedReason: "未签名本地命令被零信任闸门拦截",
          },
        ],
        skippedClaudeHooks: ["PreToolUse", "PostToolUse"],
        skippedClaudeCommands: ["/deploy-lab"],
        installedSkillCount: input.previewOnly ? undefined : 2,
        installedMcpCount: input.previewOnly ? undefined : input.installMcp ? 1 : 0,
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

  if (params.mode === "idle-cleanup") {
    const cleanupCalls = signal<string>("");
    let candidates: UsageCleanupCandidate[] = [
      {
        kind: "mcp",
        id: "legacy-pubmed",
        name: "Legacy PubMed MCP",
        usageCount: 2,
        idleDays: 45,
        enabled: true,
        reason: "idle_30d",
      },
      {
        kind: "skill",
        id: "stale-skill",
        name: "Stale Analysis Skill",
        usageCount: 0,
        idleDays: 60,
        reason: "never_used",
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
    </View>
  );
}

mount(WaveC3Harness);
