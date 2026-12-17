import { createMockFixtureDriver } from "../../mocks";
import { host, mount, signal, View } from "nsh";
import { type BotSquadronMember, type IntegrationToggleEntry, type LiteratureRecord, type ScheduleEntry } from "../../../src/client";
import { INITIAL_BOTS, INITIAL_SCHEDULES } from "../../mocks/mock-fixtures";
import { setLanguage } from "../../../src/i18n";
import { applyDroneTheme, palette } from "../../../src/theme";
import { LiteratureScreen } from "../../../src/screens/literature/LiteratureScreen";
import { SquadronScheduleScreen, type SquadronTabId } from "../../../src/screens/ops/SquadronScheduleScreen";
import { ExtensionsSettingsScreen, type SettingsTabId } from "../../../src/screens/settings/ExtensionsSettingsScreen";
import { ResourceLibraryScreen } from "../../../src/screens/settings/ResourceLibraryScreen";

export default function S335bHarness() {
  applyDroneTheme();
  setLanguage("zh");

  const params = (host.params ?? {}) as {
    mode?: "literature-zero-year" | "squadron-skipped" | "settings-api-key-acp";
    initialTab?: string;
  };

  const client = createMockFixtureDriver({ streamChunkDelayMs: 5 });

  if (params.mode === "literature-zero-year") {
    const records: LiteratureRecord[] = [
      {
        id: "lit-zero-year",
        title: "bilingual-mitochondria-study",
        authors: "",
        journal: "",
        year: 0,
        doi: "",
        verification: "pending",
        abstractEn: "",
        abstractZh: "",
        previewKind: "pdf",
        previewPath: "/tmp/bilingual-mitochondria-study.pdf",
        category: "Mitochondria",
        lastPage: 1,
        pageCount: 3,
      },
      {
        id: "lit-undef-year",
        title: "missing-year-preprint",
        authors: "Chen L, Wang Y",
        journal: "bioRxiv",
        year: undefined as unknown as number,
        doi: "",
        verification: "pending",
        abstractEn: "Preprint without year.",
        abstractZh: "无年份预印本。",
        previewKind: "pdf",
        previewPath: "/tmp/missing-year-preprint.pdf",
        category: "Mitochondria",
      },
      {
        id: "lit-valid-year",
        title: "Valid 2025 Study",
        authors: "Li Y",
        journal: "Nature",
        year: 2025,
        doi: "10.1038/s41586-025-00001-1",
        verification: "verified",
        abstractEn: "Valid study.",
        abstractZh: "有效研究。",
        previewKind: "pdf",
        previewPath: "/tmp/valid-2025-study.pdf",
        category: "Mitochondria",
      },
    ];
    client.literature.list = async () => records;
    client.literature.inspect = async (id: string) =>
      records.find((r) => r.id === id) ?? records[0]!;
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <LiteratureScreen client={client} stageWidth={1280} />
      </View>
    );
  }

  if (params.mode === "squadron-skipped") {
    const bots: BotSquadronMember[] = INITIAL_BOTS.map((bot, idx) =>
      idx === 0
        ? {
            ...bot,
            recentRuns: [
              {
                id: "run-skipped-1",
                title: "每周线粒体文献速递（已更新）",
                status: "skipped",
                startedAt: new Date().toISOString(),
                durationMs: 0,
                summary: "background-off: background jobs are switched off for this workspace",
              },
              {
                id: "run-failed-1",
                title: "真实失败对照任务",
                status: "failed",
                startedAt: new Date().toISOString(),
                durationMs: 1200,
                summary: "Exit code 1",
              },
            ],
          }
        : bot,
    );
    const schedules: ScheduleEntry[] = [
      {
        ...INITIAL_SCHEDULES[0]!,
        id: "sched-skipped-1",
        title: "每周线粒体文献速递",
        lastOutcome: "skipped",
        lastRunAt: new Date().toISOString(),
        recentRuns: [
          {
            id: "srun-skipped-1",
            startedAt: new Date().toISOString(),
            outcome: "skipped",
            summary: "background-off: background jobs are switched off for this workspace",
          },
        ],
      },
    ];
    client.ops.listBots = async () => bots;
    client.ops.listSchedules = async () => schedules;
    const tab = signal<SquadronTabId>(
      params.initialTab === "schedules" ? "schedules" : "bots",
    );
    return (
      <View style={{ flex: 1, backgroundColor: palette().canvas }}>
        <SquadronScheduleScreen
          client={client}
          activeTab={tab()}
          onTabChange={(next) => tab.set(next)}
        />
      </View>
    );
  }

  // Default: settings-api-key-acp
  const integrations: IntegrationToggleEntry[] = [
    {
      id: "acp-claude",
      kind: "acp",
      name: "Claude Code",
      detail: "/opt/homebrew/bin/claude · v2.1.175",
      binaryPath: "/opt/homebrew/bin/claude",
      version: "2.1.175",
      available: true,
      enabled: false,
    },
    {
      id: "acp-codex",
      kind: "acp",
      name: "OpenAI Codex CLI",
      detail: "/opt/homebrew/bin/codex · v0.177.3",
      binaryPath: "/opt/homebrew/bin/codex",
      version: "0.177.3",
      available: true,
      enabled: false,
    },
  ];
  client.settings.listProviders = async () => [
    { provider: "deepseek", label: "DeepSeek", authKind: "api-key", connected: true },
    { provider: "anthropic", label: "Anthropic", authKind: "oauth", connected: false },
  ];
  client.settings.listModels = async () => [
    {
      provider: "deepseek",
      id: "deepseek-flash",
      label: "DeepSeek V4.1 Flash",
      contextWindow: 1_000_000,
      enabled: true,
      supportsVision: true,
    },
  ];
  client.settings.listIntegrations = async () => integrations;
  if (client.statusBar) {
    client.statusBar.quota = async () => {
      throw new Error("Subscription quota unavailable");
    };
  }
  const tab = signal<SettingsTabId>((params.initialTab as SettingsTabId) ?? "models");

  return (
    <View style={{ flex: 1, backgroundColor: palette().canvas }}>
      <ExtensionsSettingsScreen
        client={client}
        connectionState="connected"
        stageWidth={1280}
        activeTab={tab()}
        onTabChange={(next) => tab.set(next)}
      />
      <View style={{ height: 320 }}>
        <ResourceLibraryScreen client={client} connectionState="connected" />
      </View>
    </View>
  );
}

mount(() => <S335bHarness />);
