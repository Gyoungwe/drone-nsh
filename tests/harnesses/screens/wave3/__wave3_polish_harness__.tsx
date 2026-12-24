import { host, mount, signal, View } from "nsh";
import type {
  BotSquadronMember,
  ChatMessage,
  DroneClient,
  KnowledgeNode,
  LiteratureRecord,
  SkillCatalogEntry,
  UsageDailyPoint,
  UsageStatsReport,
} from "../../../../src/client";
import { setLanguage } from "../../../../src/i18n";
import { palette } from "../../../../src/theme";
import { applyHarnessTheme } from "../../shared/dark-palette";
import { MessageRow } from "../../../../src/screens/conversation/MessageRow";
import { computeTurnDeliverablesByMessageId } from "../../../../src/screens/conversation/turn-deliverables";
import { KnowledgeEditor } from "../../../../src/screens/knowledge/KnowledgeEditor";
import { KnowledgeTree } from "../../../../src/screens/knowledge/KnowledgeTree";
import { LiteratureBookshelf } from "../../../../src/screens/literature/LiteratureBookshelf";
import { LiteratureHeaderBar } from "../../../../src/screens/literature/LiteratureHeaderBar";
import { BotSquadronTab } from "../../../../src/screens/ops/BotSquadronTab";
import { LocalLayaUpdateCard } from "../../../../src/screens/settings/LocalLayaUpdateCard";
import { ResourceSkillInspector } from "../../../../src/screens/settings/ResourceSkillInspector";
import type { SkillShelfActions } from "../../../../src/screens/settings/skill-shelf-actions";
import { UsageBentoRow1 } from "../../../../src/screens/settings/UsageBentoRow1";
import { InspectorTaskCard } from "../../../../src/screens/shell/InspectorTaskAndContext";

type SceneId = "gallery" | "usage" | "literature" | "knowledge" | "dedupe";

const SAMPLE_PNG_DATA_URL =
  "data:image/svg+xml," +
  encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' width='320' height='220' viewBox='0 0 320 220'>" +
      "<rect width='320' height='220' rx='8' fill='#F3EFE7'/>" +
      "<circle cx='92' cy='110' r='44' fill='#5A7C6A' opacity='0.72'/>" +
      "<circle cx='168' cy='96' r='36' fill='#C67B5C' opacity='0.78'/>" +
      "<circle cx='226' cy='128' r='28' fill='#6A7F9B' opacity='0.72'/>" +
      "<line x1='32' y1='178' x2='288' y2='178' stroke='#8C857B' stroke-width='1.5'/>" +
      "</svg>",
  );

const FAKE_CLIENT = {
  workspace: {
    readImageThumbnail: async () => ({ dataUrl: SAMPLE_PNG_DATA_URL }),
  },
  settings: {
    checkLocalLayaUpdate: async () => ({ updateAvailable: false }),
  },
} as unknown as DroneClient;

function makeHeatmapPoints(days = 84): UsageDailyPoint[] {
  const out: UsageDailyPoint[] = [];
  const start = new Date("2026-10-03T00:00:00Z").getTime();
  for (let i = 0; i < days; i++) {
    const d = new Date(start + i * 86_400_000);
    const iso = d.toISOString().slice(0, 10);
    const intensity = (i * 7 + (i % 5) * 13) % 10;
    out.push({
      date: iso,
      total: intensity * 6,
      tokens: intensity * 12_500,
      requests: intensity * 2,
      costUsd: intensity * 0.14,
      sessions: intensity > 0 ? 1 + (intensity % 3) : 0,
      toolCalls: intensity * 3,
      tools: intensity * 3,
      skills: 0,
      mcp: 0,
      connectors: 0,
      plugins: 0,
      ui: 0,
    });
  }
  return out;
}

const USAGE_REPORT: UsageStatsReport = {
  range: "30d",
  totals: { all: 482, tools: 214, skills: 38, mcp: 12, connectors: 8, plugins: 6, ui: 204 },
  tokenTotals: {
    totalTokens: 1_842_000,
    inputTokens: 1_410_000,
    outputTokens: 432_000,
    cacheReadTokens: 1_120_000,
    requests: 196,
    costUsd: 14.28,
  },
  sessions: { total: 42, archived: 9, turns: 168, pricedSessions: 38 },
  toolsSummary: { calls: 214, errors: 0, execDurationMs: 142_000 },
  timing: { granular: false, activeDurationMs: 5_420_000, modelRequests: 196, modelTotalMs: 3_100_000, toolExecMs: 142_000, otherMs: 2_178_000, avgOutputTokPerSec: 48 },
  heatmap: makeHeatmapPoints(84),
  topItems: [],
  byProject: [],
  byModel: [],
} as unknown as UsageStatsReport;

const GALLERY_MESSAGE: ChatMessage = {
  id: "msg-w3-gallery",
  role: "assistant",
  createdAt: 1_766_600_000_000,
  content: "已完成差异表达分析并生成 4 张主图与统计汇总表：",
  images: [
    { path: "/research/proj/figures/fig1_volcano.png", relativePath: "figures/fig1_volcano.png", title: "Volcano Plot", source: "show_image", exists: true },
    { path: "/research/proj/figures/fig2_heatmap.png", relativePath: "figures/fig2_heatmap.png", title: "DE Heatmap", source: "show_image", exists: true },
    { path: "/research/proj/figures/fig3_go.png", relativePath: "figures/fig3_go.png", title: "GO Enrichment", source: "show_image", exists: true },
    { path: "/research/proj/figures/fig4_umap.png", relativePath: "figures/fig4_umap.png", title: "UMAP Cluster", source: "show_image", exists: true },
  ],
  deliverables: [
    { path: "/research/proj/figures/fig1_volcano.png", title: "Volcano Plot", kind: "figure", primary: true, source: "deliver_files", exists: true },
    { path: "/research/proj/figures/fig2_heatmap.png", title: "DE Heatmap", kind: "figure", source: "deliver_files", exists: true },
    { path: "/research/proj/figures/fig3_go.png", title: "GO Enrichment", kind: "figure", source: "deliver_files", exists: true },
    { path: "/research/proj/figures/fig4_umap.png", title: "UMAP Cluster", kind: "figure", source: "deliver_files", exists: true },
    { path: "/research/proj/tables/deg_summary.csv", title: "差异基因汇总表", kind: "table", primary: true, source: "deliver_files", exists: true },
    { path: "/research/proj/reports/analysis_report.md", title: "差异表达分析报告", kind: "document", source: "deliver_files", exists: true },
  ],
};

const LIT_RECORDS: readonly LiteratureRecord[] = [
  {
    id: "lit-1",
    title: "Single-cell multi-omics reveals regulatory dynamics in developing mammalian cortex",
    authors: "Zhang, Y., Li, M., Chen, W.",
    journal: "Nature Neuroscience",
    year: 2025,
    doi: "10.1038/s41593-025-0001-1",
    category: "单细胞测序",
    verification: "verified",
    abstractZh: "利用多组学联合测序解析哺乳动物皮层发育中的染色质可及性与转录调控轨迹。",
    abstractEn: "",
    previewKind: "html",
    previewPath: "https://example.org/lit-1",
    pageCount: 18,
    lastPage: 7,
  },
  {
    id: "lit-2",
    title: "Spatial transcriptomics atlas of tumor microenvironment remodeling under therapy",
    authors: "Wang, H., Patel, R.",
    journal: "Cell",
    year: 2024,
    doi: "10.1016/j.cell.2024.0002",
    category: "空间转录组",
    verification: "verified",
    abstractZh: "系统刻画免疫治疗前后肿瘤微环境空间异质性与关键细胞互作网络。",
    abstractEn: "",
    previewKind: "html",
    previewPath: "https://example.org/lit-2",
    pageCount: 22,
    lastPage: 15,
  },
  {
    id: "lit-3",
    title: "Foundation models for cross-species gene expression prediction",
    authors: "Liu, K., Smith, A.",
    journal: "Nature Methods",
    year: 2025,
    doi: "10.1038/s41592-025-0003-3",
    category: "生信基础模型",
    verification: "pending",
    abstractZh: "提出跨物种基因表达基础模型，实现零样本细胞类型注释与扰动预测。",
    abstractEn: "",
    previewKind: "html",
    previewPath: "https://example.org/lit-3",
    pageCount: 14,
    lastPage: 1,
  },
];

const LIT_CATEGORIES = [
  "全部", "单细胞测序", "空间转录组", "生信基础模型", "表观遗传",
  "蛋白质结构", "进化基因组", "微生物组", "临床队列", "实验方案",
].map((label, i) => ({
  id: `cat-${i}`,
  label,
  active: i === 0,
  count: i === 0 ? 48 : 4 + (i % 5),
}));

const KNOWLEDGE_NODES: readonly KnowledgeNode[] = [
  {
    id: "f-methods",
    path: "Methods",
    title: "Methods",
    kind: "folder",
    children: [
      { id: "n-1", path: "Methods/scRNA_qc.md", title: "scRNA-seq 质控与去批次规范", kind: "note" },
      { id: "n-2", path: "Methods/volcano_palette.md", title: "Nature 科研配色与火山图模板", kind: "note" },
    ],
  },
  {
    id: "f-manuscript",
    path: "Manuscript",
    title: "Manuscript",
    kind: "folder",
    children: [
      { id: "n-3", path: "Manuscript/rebuttal_plan.md", title: "一审返修策略与补实验清单", kind: "note" },
      { id: "n-4", path: "Manuscript/figure_legends.md", title: "Figure 1-4 图注草稿", kind: "note" },
    ],
  },
];

const SQUADRON_BOTS: readonly BotSquadronMember[] = [
  {
    id: "bee",
    nameZh: "科研主助手",
    nameEn: "Research Lead",
    role: "科研主助手",
    status: "idle",
    progressText: "已完成首轮审稿意见核查，2 项核心数据结论已通过复核，无阻塞性问题。",
    handoffSummary: "已完成首轮审稿意见核查，2 项核心数据结论已通过复核，无阻塞性问题。",
    recentRuns: [],
    handoffs: [
      { id: "ho-pass", title: "差异基因复核", peerBotId: "beetle", status: "pass", summary: "全部 p-adj 阈值与脚本一致。" },
      { id: "ho-issue", title: "附图分辨率检查", peerBotId: "mantis", status: "issue", summary: "Figure 2B 字体需调大至 7pt。" },
    ],
  },
];

const DUPE_SKILL: SkillCatalogEntry = {
  id: "magpie-skills",
  name: "magpie-skills",
  version: "1.0.0",
  repo: "local/magpie-skills",
  source: "user",
  removable: false,
  summaryEn: "The user's skills. Read this before any task one of them may fit, to find the skill and read its SKILL.md.",
  summaryZh: "The user's skills. Read this before any task one of them may fit, to find the skill and read its SKILL.md.",
  summarySource: "original",
  detailMarkdown: "The user's skills. Read this before any task one of them may fit, to find the skill and read its SKILL.md.",
};

const NOOP_ACTIONS = {
  updatingSkillId: signal<string | null>(null),
  updatingRepo: signal<string | null>(null),
  pendingRemoveSkill: signal<SkillCatalogEntry | null>(null),
  updateSkill: async () => {},
  updateRepo: async () => {},
  previewRemoveSkillRepo: async () => {},
} as unknown as SkillShelfActions;

interface Wave3HarnessParams {
  readonly scene?: SceneId;
  readonly theme?: "light" | "dark";
}

function Wave3PolishHarness() {
  const params = (host.params ?? {}) as Wave3HarnessParams;
  setLanguage("zh");
  applyHarnessTheme(params.theme === "dark" ? "dark" : "light");
  const scene: SceneId = params.scene ?? "gallery";

  return (
    <View
      testID={`wave3-scene-${scene}`}
      style={{ flex: 1, backgroundColor: palette().canvas, padding: 20, gap: 16 }}
    >
      <If when={scene === "gallery"}>
        <MessageRow
          message={() => GALLERY_MESSAGE}
          turnDeliverables={computeTurnDeliverablesByMessageId([GALLERY_MESSAGE], "/research/proj").get(GALLERY_MESSAGE.id)}
          isTurnTail={true}
          client={FAKE_CLIENT}
          cwd="/research/proj"
        />
      </If>

      <If when={scene === "usage"}>
        <UsageBentoRow1
          report={USAGE_REPORT}
          currency="USD"
          selectedDate={null}
          onSelectDate={() => {}}
          expanded53w={false}
          onToggleExpand53w={() => {}}
          contentWidth={1180}
        />
      </If>

      <If when={scene === "literature"}>
        <View style={{ flex: 1, gap: 12 }}>
          <LiteratureHeaderBar
            visibleCount={48}
            searchQuery=""
            onSearchChange={() => {}}
            viewMode="bookshelf"
            onViewModeChange={() => {}}
            batchMode={false}
            checkedCount={0}
            onToggleBatch={() => {}}
            onOpenImport={() => {}}
            importButtonRef={() => {}}
            categoryItems={LIT_CATEGORIES}
            onToggleCategory={() => {}}
            verificationItems={[
              { id: "all", label: "全部", active: true, count: 48 },
              { id: "verified", label: "已核验", active: false, count: 39 },
            ]}
            onToggleVerification={() => {}}
            sortMode="year-desc"
            onSortChange={() => {}}
            batchCategoryDraft=""
            onBatchCategoryChange={() => {}}
            onBatchSelectAll={() => {}}
            onBatchClear={() => {}}
            onBatchApplyCategory={() => {}}
            onBatchCopyBibtex={() => {}}
            onBatchCopyRis={() => {}}
            batchFeedback={null}
          />
          <LiteratureBookshelf
            records={LIT_RECORDS}
            selectedId={null}
            checkedIds={new Set()}
            stageWidth={1120}
            onSelect={() => {}}
            onToggleCheck={() => {}}
            onOpenPreview={() => {}}
            onOpenAsk={() => {}}
          />
        </View>
      </If>

      <If when={scene === "knowledge"}>
        <View style={{ flex: 1, flexDirection: "row", gap: 14 }}>
          <View style={{ width: 248 }}>
            <KnowledgeTree
              nodes={KNOWLEDGE_NODES}
              expandedIds={["f-methods", "f-manuscript"]}
              selectedPath={null}
              searchQuery=""
              searchResults={[]}
              onSearchChange={() => {}}
              onExpandedChange={() => {}}
              onSelectPath={() => {}}
              createButtonRef={() => {}}
              onCreateNote={() => {}}
            />
          </View>
          <View style={{ flex: 1 }}>
            <KnowledgeEditor
              document={null}
              draft=""
              mode="read"
              onDraftChange={() => {}}
              onModeChange={() => {}}
              onResetDraft={() => {}}
              onApplyPatch={() => {}}
              nodes={KNOWLEDGE_NODES}
              onSelectPath={() => {}}
              onCreateNote={() => {}}
              onOpenGraph={() => {}}
            />
          </View>
        </View>
      </If>

      <If when={scene === "dedupe"}>
        <View style={{ flexDirection: "row", gap: 16, flex: 1 }}>
          <View style={{ flex: 1.2, gap: 14 }}>
            <BotSquadronTab bots={SQUADRON_BOTS} stageWidth={760} />
            <LocalLayaUpdateCard
              client={FAKE_CLIENT}
              localLaya={{
                state: "ready",
                installed: true,
                modelId: "drone-laya-zh-en-v1",
                source: "huggingface",
                installedVersion: "1.2.0",
                installedSha256Short: "e022f9e6",
                dir: "/Users/alice/.pi/agent/drone/models/laya-v1",
                percent: 100,
              }}
              layaState="ready"
              layaAction={null}
              layaBusy={false}
              layaUpdateCheck={null}
              layaNotice={null}
              layaError={null}
              testing={false}
              onRunLayaAction={async () => {}}
              onCheckLayaUpdate={async () => {}}
              onTestConnection={async () => {}}
            />
          </View>
          <View style={{ flex: 0.9, gap: 12 }}>
            <ResourceSkillInspector
              client={FAKE_CLIENT}
              skill={DUPE_SKILL}
              narrow={false}
              removable={false}
              actions={NOOP_ACTIONS}
            />
            <InspectorTaskCard
              isRunning={false}
              todos={[{ id: "t-think", label: "思考过程 · 待处理", status: "pending", done: false }]}
            />
          </View>
        </View>
      </If>
    </View>
  );
}

mount(Wave3PolishHarness);
