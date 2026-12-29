import { host, mount, signal, Text, View } from "nsh";
import { SidecarDockPanel } from "../../../src/app/SidecarDockPanel";
import { registerSidecarRecord } from "../../../src/app/sidecar-layout";
import type { DroneAppController } from "../../../src/app/use-drone-app";
import type {
  ApproveActionInput,
  DroneClient,
  PermissionRequest,
  RedundancyAuditResult,
} from "../../../src/client";
import type { LocalAgPluginSummaryDto } from "../../../src/client/protocol.generated";
import { setLanguage } from "../../../src/i18n";
import { ResourceProposalInlineCard } from "../../../src/screens/conversation/ResourceProposalInlineCard";
import { RedundancyAuditDrawer } from "../../../src/screens/settings/RedundancyAuditDrawer";
import { LocalAntigravitySyncStrip } from "../../../src/screens/settings/plugins/LocalAntigravitySyncStrip";
import { usePluginHubState } from "../../../src/screens/settings/plugins/use-plugin-hub-state";
import { applyDroneTheme, palette, setDroneThemePreset } from "../../../src/theme";
import { mockHubData } from "../../fixtures/plugins/demo-hub-data";
import { createMockFixtureDriver } from "../../mocks";

type AdvScene =
  | "proposal-race-recover"
  | "redundancy-scan-fail"
  | "redundancy-partial-archive"
  | "redundancy-close-reopen-inflight"
  | "ag-sync-adversarial"
  | "sidecar-xlsx-error-redact";

export default function I702W3bAdversarialHarness() {
  const params = (host.params ?? {}) as { scene?: AdvScene };
  const scene: AdvScene = params.scene ?? "proposal-race-recover";
  setLanguage("zh");
  setDroneThemePreset("warm-alabaster");
  applyDroneTheme();

  const log = signal<readonly string[]>([]);
  const pushLog = (entry: Record<string, unknown>) =>
    log.update((prev) => [...prev, JSON.stringify(entry)]);
  const baseClient = createMockFixtureDriver();

  if (scene === "proposal-race-recover") {
    let calls = 0;
    const req: PermissionRequest = {
      requestId: "prop-race",
      sessionId: "s-adv",
      action: "other",
      subject: "resource_proposal:pack:builtin:literature",
      risk: "low",
      scenario: "resource_proposal",
      intentSummary: "需要安装文献包",
      options: [
        { id: "install_global", effect: "resource_install_global", label: "全局安装", recommended: true, tone: "primary", shortcut: "1" },
        { id: "dismiss", effect: "resource_dismiss_session", label: "暂不需要", tone: "destructive", shortcut: "Esc" },
      ],
      resourceProposalContext: {
        proposalType: "install_missing",
        resourceKind: "pack",
        targetId: "pack:builtin:literature",
        title: "文献检索包",
        sourceRepo: "google-deepmind/science-skills",
        license: "Apache-2.0",
        securityBadge: "安全通过",
      },
    };
    const onDecision = (requestId: string, decision: ApproveActionInput) => {
      calls += 1;
      const attempt = calls;
      pushLog({ kind: "decision", attempt, requestId, decision });
      return new Promise<void>((resolve) => {
        setTimeout(() => {
          pushLog({ kind: "settled", attempt });
          resolve();
        }, 350);
      });
    };
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
        <ResourceProposalInlineCard request={req} onDecision={onDecision} />
        <Text testID="adv-log">{log().join("\n")}</Text>
      </View>
    );
  }

  if (scene === "redundancy-scan-fail") {
    const client: DroneClient = {
      ...baseClient,
      settings: {
        ...baseClient.settings,
        auditSkillRedundancy: async () => {
          throw new Error("EACCES reading /Users/alice/.pi/agent/skills/secret.json");
        },
      },
    };
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <RedundancyAuditDrawer open={true} client={client} onClose={() => {}} />
      </View>
    );
  }

  if (scene === "redundancy-partial-archive") {
    let archiveCalls = 0;
    const report: RedundancyAuditResult = {
      auditedAt: "2026-12-30T00:00:00.000Z",
      skillsRoot: "~/.pi/agent/skills",
      items: [],
      archivableItems: [
        {
          id: "skill:dup-a",
          name: "dup-a",
          kind: "skill",
          classification: "duplicate_capability",
          archivable: true,
          relativePath: "dup-a",
          sizeBytes: 10_240,
          fileCount: 2,
          reason: { zh: "重复 A", en: "Dup A" },
        },
        {
          id: "skill:dup-b",
          name: "dup-b",
          kind: "skill",
          classification: "duplicate_capability",
          archivable: true,
          relativePath: "dup-b",
          sizeBytes: 20_480,
          fileCount: 3,
          reason: { zh: "重复 B", en: "Dup B" },
        },
        {
          id: "protected:smuggled",
          name: "smuggled-protected",
          kind: "skill",
          classification: "user_authored_protected",
          archivable: true,
          relativePath: "smuggled-protected",
          sizeBytes: 5_000,
          fileCount: 1,
          reason: { zh: "受保护", en: "Protected" },
        },
      ],
      protectedItems: [],
      mcpAdvisories: [],
      summary: {
        totalItems: 3,
        archivableCount: 2,
        protectedCount: 1,
        mcpAdvisoryCount: 0,
        estimatedSavingsBytes: 30_720,
        byClassification: {
          superseded_by_builtin: 0,
          duplicate_capability: 2,
          legacy_pack_bloat: 0,
          redundant_mcp: 0,
          user_authored_protected: 1,
          system_symlink_protected: 0,
        },
      },
      archives: [],
    };
    const client: DroneClient = {
      ...baseClient,
      settings: {
        ...baseClient.settings,
        auditSkillRedundancy: async () => report,
        archiveRedundantSkills: async ({ itemIds }) => {
          archiveCalls += 1;
          pushLog({ kind: "archiveCall", call: archiveCalls, itemIds });
          await new Promise((r) => setTimeout(r, 350));
          // Simulate partial success: only dup-a archived, dup-b skipped
          return {
            archiveId: "dedup-20261230-010000",
            archiveDir: "~/.pi/agent/drone/archive/dedup-20261230-010000",
            manifestPath: "manifest.json",
            archived: [
              {
                id: "skill:dup-a",
                classification: "duplicate_capability",
                originalPath: "~/.pi/agent/skills/dup-a",
                archivedRelativePath: "items/dup-a",
                sha256: "a".repeat(64),
                sizeBytes: 10_240,
                timestamp: "2026-12-30T01:00:00.000Z",
                reason: { zh: "重复 A", en: "Dup A" },
              },
            ],
            totalBytes: 10_240,
          };
        },
      },
    };
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <RedundancyAuditDrawer open={true} client={client} onClose={() => {}} />
        <Text testID="adv-log">{log().join("\n")}</Text>
      </View>
    );
  }

  if (scene === "redundancy-close-reopen-inflight") {
    const drawerOpen = signal(true);
    let archiveCalls = 0;
    const item = {
      id: "skill:dup-reopen",
      name: "dup-reopen",
      kind: "skill" as const,
      classification: "duplicate_capability" as const,
      archivable: true,
      relativePath: "dup-reopen",
      sizeBytes: 12_288,
      fileCount: 2,
      reason: { zh: "重复技能", en: "Duplicate skill" },
    };
    const report: RedundancyAuditResult = {
      auditedAt: "2026-12-30T01:55:00.000Z",
      skillsRoot: "~/.pi/agent/skills",
      items: [item],
      archivableItems: [item],
      protectedItems: [],
      mcpAdvisories: [],
      summary: {
        totalItems: 1,
        archivableCount: 1,
        protectedCount: 0,
        mcpAdvisoryCount: 0,
        estimatedSavingsBytes: 12_288,
        byClassification: {
          superseded_by_builtin: 0,
          duplicate_capability: 1,
          legacy_pack_bloat: 0,
          redundant_mcp: 0,
          user_authored_protected: 0,
          system_symlink_protected: 0,
        },
      },
      archives: [],
    };
    const client: DroneClient = {
      ...baseClient,
      settings: {
        ...baseClient.settings,
        auditSkillRedundancy: async () => report,
        archiveRedundantSkills: async ({ itemIds }) => {
          archiveCalls += 1;
          const callNo = archiveCalls;
          pushLog({ kind: "reopenArchiveCall", call: callNo, itemIds });
          await new Promise((r) => setTimeout(r, callNo === 1 ? 350 : 20));
          return {
            archiveId: `dedup-20261230-01550${callNo}`,
            archiveDir: `~/.pi/agent/drone/archive/dedup-20261230-01550${callNo}`,
            manifestPath: "manifest.json",
            archived: [{
              id: item.id,
              classification: item.classification,
              originalPath: "~/.pi/agent/skills/dup-reopen",
              archivedRelativePath: "items/dup-reopen",
              sha256: "c".repeat(64),
              sizeBytes: item.sizeBytes,
              timestamp: "2026-12-30T01:55:00.000Z",
              reason: item.reason,
            }],
            totalBytes: item.sizeBytes,
          };
        },
      },
    };
    return (
      <View style={{ flex: 1, padding: 16, gap: 12, backgroundColor: palette().canvas }}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Text testID="adv-close-drawer" role="button" onPress={() => drawerOpen.set(false)}>关闭抽屉</Text>
          <Text testID="adv-open-drawer" role="button" onPress={() => drawerOpen.set(true)}>重新打开抽屉</Text>
        </View>
        <RedundancyAuditDrawer open={drawerOpen()} client={client} onClose={() => drawerOpen.set(false)} />
        <Text testID="adv-log">{log().join("\n")}</Text>
      </View>
    );
  }

  if (scene === "ag-sync-adversarial") {
    let discoverCount = 0;
    let previewCalls = 0;
    let installCalls = 0;
    const items: LocalAgPluginSummaryDto[] = [
      {
        pluginId: "bad-path-plugin",
        name: "bad-path-plugin",
        displayName: "Bad Path Plugin",
        description: "Traversal path",
        version: "1.0.0",
        license: "Apache-2.0",
        skillCount: 1,
        mcpCount: 0,
        sidecarCount: 0,
        dirPath: "/Users/alice/../etc/passwd",
        alreadyImported: false,
      },
      {
        pluginId: "good-plugin",
        name: "good-plugin",
        displayName: "Good Plugin",
        description: "Valid plugin",
        version: "1.1.0",
        license: "Apache-2.0",
        skillCount: 5,
        mcpCount: 0,
        sidecarCount: 0,
        dirPath: "/Users/alice/.gemini/config/plugins/good-plugin",
        alreadyImported: false,
      },
    ];
    const client = {
      ...baseClient,
      plugins: {
        discoverLocalAntigravity: async () => {
          discoverCount += 1;
          if (discoverCount > 1) throw new Error("transient discover failure");
          return { pluginsDir: "/Users/alice/.gemini/config/plugins", items };
        },
        preview: async ({ source }: { source: string }) => {
          previewCalls += 1;
          pushLog({ kind: "preview", count: previewCalls, source });
          await new Promise((r) => setTimeout(r, 350));
          return {
            pluginKey: "local:good-plugin",
            sourceKind: "local_dir" as const,
            sourceKey: source,
            name: "Good Plugin",
            version: "1.1.0",
            license: "Apache-2.0",
            skillIds: ["s1"],
            mcpServerIds: [],
            viewIds: [],
            domains: [],
            writePermissions: [],
            executableFiles: [],
            prompts: [],
            commands: [],
            risks: [],
            blocked: false,
            previewDigest: "sha256:good-digest",
          };
        },
        install: async ({ source, previewDigest }: { source: string; previewDigest: string }) => {
          installCalls += 1;
          pushLog({ kind: "install", count: installCalls, source, previewDigest });
          return { installId: "inst-1", pluginKey: "local:good-plugin", status: "installed" };
        },
      },
    } as unknown as DroneClient;
    const hub = usePluginHubState("discover", { ...mockHubData(), client });
    return (
      <View style={{ flex: 1, padding: 16, backgroundColor: palette().canvas }}>
        <LocalAntigravitySyncStrip hub={hub} />
        <Text testID="adv-log">{log().join("\n")}</Text>
      </View>
    );
  }

  // scene === "sidecar-xlsx-error-redact"
  const instanceId = "sc-dataset-adv";
  registerSidecarRecord({
    instanceId,
    panelKey: `sidecar:${instanceId}`,
    pluginKey: "builtin:compute",
    viewId: "dataset",
    cwd: "/research/demo",
    sessionId: "s-adv",
    url: "http://127.0.0.1:41909/ui",
    origin: "http://127.0.0.1:41909",
    bootstrapTicket: "tk-adv",
    csrfToken: "csrf-adv",
    state: "running",
  });
  const client = {
    ...baseClient,
    plugins: {
      sidecarStatus: async () => [],
      stopSidecar: async () => ({ ok: true as const }),
      sidecarAction: async () => ({
        ok: false,
        error: "ENOENT: open '/Users/alice/private-grant/secret.xlsx' failed with token=abc999",
      }),
    },
  } as unknown as DroneClient;
  const fakeApp = {
    client: () => client,
    activeCwd: () => "/research/demo",
    activeSessionId: () => "s-adv",
  } as unknown as DroneAppController;
  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <SidecarDockPanel instanceId={instanceId} app={fakeApp} />
    </View>
  );
}

mount(() => <I702W3bAdversarialHarness />);
