import type {
  AskRequest,
  ChatMessage,
  KnowledgeDocument,
  KnowledgeNode,
  LiteratureRecord,
  MemoryProposal,
  PermissionRequest,
  ProjectSpace,
  SessionSummary,
} from "../../src/client/types";
import type { MockKnowledgeProposalFixture } from "./mock-fixtures";

export type BreakUiDatasetMode = "demo" | "worst" | "empty" | "one" | "huge";

export interface BreakUiMockDataset {
  readonly sessions: SessionSummary[];
  readonly messages: Record<string, ChatMessage[]>;
  readonly projects: ProjectSpace[];
  readonly knowledgeTree: KnowledgeNode[];
  readonly docs: Record<string, KnowledgeDocument>;
  readonly knowledgeProposals: MockKnowledgeProposalFixture[];
  readonly memoryProposals: MemoryProposal[];
  readonly literature: LiteratureRecord[];
  readonly pendingAsk?: AskRequest;
  readonly pendingPerm?: PermissionRequest;
}

export function buildBreakUiMockDataset(mode: Exclude<BreakUiDatasetMode, "demo">): BreakUiMockDataset {
  const now = Date.now();
  const isoNow = new Date(now).toISOString();
  if (mode === "empty") {
    return {
      sessions: [],
      messages: {},
      projects: [],
      knowledgeTree: [],
      docs: {},
      knowledgeProposals: [],
      memoryProposals: [],
      literature: [],
    };
  }
  if (mode === "one") {
    const s1: SessionSummary = {
      id: "sess-one-1",
      title: "J",
      cwd: "/research/one",
      botId: "bee",
      updatedAt: now - 30_000,
      messageCount: 1,
      running: false,
    };
    return {
      sessions: [s1],
      messages: {
        "sess-one-1": [
          {
            id: "m-one-1",
            role: "assistant",
            botId: "bee",
            content: "已完成 1 项单样本核验。",
            createdAt: now - 25_000,
            tokens: 1,
            durationMs: 420,
          },
        ],
      },
      projects: [
        {
          id: "proj-one-1",
          name: "Jo",
          cwd: "/research/one",
          sessionCount: 1,
          trusted: true,
        },
      ],
      knowledgeTree: [
        {
          id: "kn-one-1",
          title: "J",
          path: "notes/one.md",
          kind: "note",
          tags: ["one"],
        },
      ],
      docs: {
        "notes/one.md": {
          path: "notes/one.md",
          title: "J",
          content: "# J\n\n1 item dataset.",
          tags: ["one"],
          updatedAt: now,
        },
      },
      knowledgeProposals: [
        {
          id: "kp-one-1",
          kind: "update",
          targetPath: "notes/one.md",
          title: "Jo",
          summary: "1 pending update.",
          proposalHash: "sha256:0000000000000001",
          status: "pending",
          createdAt: isoNow,
          diffPreview: "--- a/notes/one.md\n+++ b/notes/one.md\n@@ -1 +1 @@\n-old\n+new",
          proposedMarkdown: "# J\n\nnew",
        },
      ],
      memoryProposals: [],
      literature: [
        {
          id: "lit-one-1",
          title: "A",
          authors: "Jo",
          year: 2026,
          journal: "Cell",
          doi: "10.1016/j.cell.2026.01.001",
          verification: "verified",
          abstractZh: "单条文献边界核验。",
          abstractEn: "Single item boundary check.",
          previewKind: "pdf",
          previewPath: "/research/papers/break-ui-stress.pdf",
        },
      ],
    };
  }
  if (mode === "huge") {
    const sessions: SessionSummary[] = Array.from({ length: 1000 }, (_, i) => ({
      id: `sess-huge-${i + 1}`,
      title: `大规模多中心队列批次 #${i + 1} — Aleksandra Wiśniewska-Kowalczyk`,
      cwd: "/research/lung-gut-atlas",
      botId: "bee",
      updatedAt: now - i * 60_000,
      messageCount: 1284 + i,
      running: i === 0,
    }));
    const literature: LiteratureRecord[] = Array.from({ length: 1020 }, (_, i) => ({
      id: `lit-huge-${i + 1}`,
      title: `Cross-cohort single-cell harmonization benchmark study #${i + 1}`,
      authors: "Aleksandra Wiśniewska-Kowalczyk, Đặng Thị Ngọc Hân, 王秀英",
      year: 2020 + (i % 7),
      journal: "Nature Methods",
      doi: `10.1038/s41592-026-${String(i + 1).padStart(5, "0")}-x`,
      verification: i % 3 === 0 ? "verified" : i % 3 === 1 ? "pending" : "conflict",
      abstractZh: "千级文献滚动性能与渐进分页压测。",
      abstractEn: "1,000+ unpaginated rows stress benchmark.",
      previewKind: "pdf",
      previewPath: "/research/papers/break-ui-stress.pdf",
    }));
    return {
      sessions,
      messages: {
        "sess-huge-1": [
          {
            id: "mh-1",
            role: "assistant",
            botId: "bee",
            content: "已加载 1,000 条会话与 1,020 篇文献记录。",
            createdAt: now,
          },
        ],
      },
      projects: [
        {
          id: "proj-huge-1",
          name: "千级样本队列 (1,284 成员)",
          cwd: "/research/lung-gut-atlas",
          sessionCount: 1000,
          trusted: true,
        },
      ],
      knowledgeTree: Array.from({ length: 240 }, (_, i) => ({
        id: `kn-huge-${i + 1}`,
        title: `队列质控规范 #${i + 1}`,
        path: `protocols/qc-${i + 1}.md`,
        kind: "note" as const,
      })),
      docs: {},
      knowledgeProposals: [],
      memoryProposals: [],
      literature,
    };
  }
  // "worst" realistic adversarial dataset from CATALOG.md
  const sessions: SessionSummary[] = [
    {
      id: "sess-worst-1",
      title: "Aleksandra Wiśniewska-Kowalczyk — Đặng Thị Ngọc Hân: Benachrichtigungseinstellungen & scVI 跨组织图谱整合",
      cwd: "/Users/bartholomew.fitzgerald/northwind-industries-holdings/lung-gut-atlas-2026-v12",
      botId: "bee",
      updatedAt: now - 15_000,
      messageCount: 1284,
      running: true,
    },
    {
      id: "sess-worst-2",
      title: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
      cwd: "/research/9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f",
      botId: "dragonfly",
      updatedAt: now - 180_000,
      messageCount: 1_000_000,
      running: false,
    },
    {
      id: "sess-worst-3",
      title: "J",
      cwd: "/a",
      botId: "beetle",
      updatedAt: now - 360_000,
      messageCount: 1,
      running: false,
    },
    {
      id: "sess-worst-4",
      title: "👩‍🏽‍💻 Priya · نور الهدى عبد الرحمن · 王秀英",
      cwd: "/research/rtl-cjk",
      botId: "mantis",
      updatedAt: now - 720_000,
      messageCount: 0,
      running: false,
    },
  ];
  return {
    sessions,
    messages: {
      "sess-worst-1": [
        {
          id: "mw-1",
          role: "user",
          content:
            "核对 bartholomew.fitzgerald@northwind-industries-holdings.example.com 提交的 https://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved 与 <script>alert(1)</script>",
          createdAt: now - 60_000,
        },
        {
          id: "mw-2",
          role: "assistant",
          botId: "bee",
          tokens: 128400,
          durationMs: 14820,
          costUsd: 1.2845,
          createdAt: now - 20_000,
          content:
            "已完成共享前缀文件核验：`Q3_scVI_Atlas_Integration_FINAL_(revised)_v11_[draft].tsv` 与 `Q3_scVI_Atlas_Integration_FINAL_(revised)_v12_[approved_by_PI].tsv`。",
        },
      ],
    },
    projects: [
      {
        id: "proj-worst-1",
        name: "Konstantin Oberhauser-Wettstein — 跨洲际多中心临床单细胞队列",
        cwd: "/Users/bartholomew.fitzgerald/northwind-industries-holdings/lung-gut-atlas-2026-v12",
        sessionCount: 1284,
        trusted: true,
      },
      {
        id: "proj-worst-2",
        name: "Jo",
        cwd: "/a",
        sessionCount: 1,
        trusted: true,
      },
    ],
    knowledgeTree: [
      {
        id: "kn-worst-folder",
        title: "Đặng Thị Ngọc Hân — Benachrichtigungseinstellungen",
        path: "protocols/compound",
        kind: "folder",
        children: [
          {
            id: "kn-worst-1",
            title: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
            path: "protocols/compound/contact.md",
            kind: "note",
            tags: ["customer-feedback-from-enterprise-onboarding", "design", "q3", "needs-review"],
          },
        ],
      },
    ],
    docs: {
      "protocols/compound/contact.md": {
        path: "protocols/compound/contact.md",
        title: "bartholomew.fitzgerald@northwind-industries-holdings.example.com",
        content: "# 极端标识符\n\nhttps://example.com/workspaces/acme/projects/q3-launch/docs/9f8e7d6c5b4a?tab=comments&filter=unresolved",
        tags: ["customer-feedback-from-enterprise-onboarding"],
        updatedAt: now,
      },
    },
    knowledgeProposals: [
      {
        id: "kp-worst-1",
        kind: "create",
        targetPath: "protocols/compound/contact.md",
        title: "Paramètres de confidentialité et de sécurité — Benachrichtigungseinstellungen",
        summary: "bartholomew.fitzgerald@northwind-industries-holdings.example.com 跨队列元数据审校提案。",
        proposalHash: "sha256:9f8e7d6c5b4a4c3d",
        status: "pending",
        createdAt: isoNow,
        diffPreview: "+bartholomew.fitzgerald@northwind-industries-holdings.example.com",
        proposedMarkdown: "# 极端标识符\n\nbartholomew.fitzgerald@northwind-industries-holdings.example.com",
      },
    ],
    memoryProposals: [],
    literature: [
      {
        id: "lit-worst-1",
        title: "Đặng Thị Ngọc Hân & Aleksandra Wiśniewska-Kowalczyk: Cross-cohort harmonization under Benachrichtigungseinstellungen constraints in 1,284-donor atlases",
        authors: "Aleksandra Wiśniewska-Kowalczyk, Christopher Alexander Montgomery III, Đặng Thị Ngọc Hân, نور الهدى عبد الرحمن, 王秀英",
        year: 2026,
        journal: "Proceedings of the International Consortium on Very-Long-Compound-Biomedical-Informatics-Identifiers",
        doi: "10.1038/s41586-026-08492-x-supplementary-dataset-v12",
        verification: "conflict",
        abstractZh: "验证超长期刊名、多语言声调与无空格 URL https://example.com/papers/9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f 的排版边界。",
        abstractEn: "Stress test for long compound titles, stacked diacritics, and unbreakable strings.",
        previewKind: "pdf",
        previewPath: "/research/papers/break-ui-stress.pdf",
      },
      {
        id: "lit-worst-2",
        title: "   ",
        authors: "",
        year: 2026,
        journal: "",
        doi: "",
        verification: "pending",
        abstractZh: "",
        abstractEn: "",
        previewKind: "pdf",
        previewPath: "/research/papers/break-ui-stress.pdf",
      },
    ],
    pendingPerm: {
      requestId: "perm-worst-1",
      sessionId: "sess-worst-1",
      action: "ssh_exec",
      subject: "ssh://bartholomew.fitzgerald@northwind-industries-holdings.example.com:2222/scratch/9f8e7d6c-5b4a-4c3d-8e2f-1a0b9c8d7e6f/run_scvi_v12.sh",
      risk: "high",
    },
    pendingAsk: {
      requestId: "ask-worst-1",
      sessionId: "sess-worst-1",
      title: "Paramètres de confidentialité et de sécurité — 批次校正策略",
      questions: [
        {
          id: "qw-1",
          prompt: "Benachrichtigungseinstellungen — 选择 Aleksandra Wiśniewska-Kowalczyk 队列整合参数：",
          multiSelect: true,
          options: ["scVI (n_latent=30) — Q3_Board_Deck_FINAL_v12_[approved].pdf · 保留稀有亚群", "J"],
        },
      ],
    },
  };
}
