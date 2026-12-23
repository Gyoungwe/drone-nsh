import { expect, open, test } from "nsh/test";
import type { ChatMessage, SubBotReceipt, SubagentHandoffSnapshot } from "../../client";
import type { DeliveredArtifact } from "../../client/protocol.generated";
import { setLanguage } from "../../i18n";
import { beautifyDeliverableTitle, formatDeliverableSubtitle } from "./DeliveryArtifactCard";
import { resolveSafeReceiptArtifactPath } from "./SubBotReceiptRow";
import {
  computeTurnDeliverablesByMessageId,
  deriveSessionRecentArtifacts,
  extractFallbackDeliverables,
} from "./turn-deliverables";

function msg(overrides: Partial<ChatMessage> & Pick<ChatMessage, "id" | "role">): ChatMessage {
  return { content: "", createdAt: 1_735_000_000_000, ...overrides };
}

function makeReceipt(overrides: Partial<SubBotReceipt> = {}): SubBotReceipt {
  return {
    receiptKey: "s1:r1:h1",
    parentSessionId: "s1",
    runId: "r1",
    handoffId: "h1",
    childSessionId: "c1",
    botId: "analysis",
    botDisplayName: "分析助手",
    revision: 1,
    createdAt: 1_735_000_010_000,
    outcome: "succeeded",
    summary: "分析完成",
    artifacts: [],
    isUnreported: false,
    verification: "signed",
    ...overrides,
  };
}

function makeHandoff(receipt: SubBotReceipt, overrides: Partial<SubagentHandoffSnapshot> = {}): SubagentHandoffSnapshot {
  return {
    childSessionId: receipt.childSessionId,
    runId: receipt.runId,
    botId: "beetle",
    title: "子任务",
    status: "completed",
    summary: receipt.summary,
    stepCount: 2,
    childMessages: [],
    receipt,
    ...overrides,
  };
}

function makeArtifact(overrides: Partial<DeliveredArtifact> & Pick<DeliveredArtifact, "path">): DeliveredArtifact {
  return {
    title: overrides.path.split("/").pop() ?? overrides.path,
    source: "deliver_files",
    exists: true,
    ...overrides,
  };
}

test("I576-N3: explicit deliverables aggregate from earlier turn messages onto last visible assistant tail", () => {
  const cwd = "/research/project-a";
  const messages: ChatMessage[] = [
    msg({ id: "u1", role: "user", content: "生成最终总结报告" }),
    msg({
      id: "a1",
      role: "assistant",
      content: "已先运行 scripts/step1.py 与 scripts/step2.py。",
      deliverables: [
        makeArtifact({ path: `${cwd}/scripts/debug_1.py`, kind: "script" }),
        makeArtifact({ path: `${cwd}/reports/项目清单_结果脚本与数据路径.md`, kind: "document", primary: true }),
      ],
    }),
    msg({
      id: "a2",
      role: "assistant",
      content: "完整汇报已整理完成。",
      deliverables: [
        makeArtifact({ path: "reports/项目清单_结果脚本与数据路径.md", kind: "document" }),
        makeArtifact({ path: `${cwd}/figures/火山图.png`, kind: "figure" }),
        makeArtifact({ path: `${cwd}/tables/差异基因.csv`, kind: "table" }),
      ],
    }),
    msg({
      id: "r1",
      role: "assistant",
      content: "",
      subagentHandoff: makeHandoff(
        makeReceipt({ artifacts: [{ path: "reports/不应覆盖显式交付.md", kind: "report" }] }),
      ),
    }),
  ];

  const byId = computeTurnDeliverablesByMessageId(messages, cwd);
  // Pure receipt row is ignored as tail when visible assistant prose exists
  expect(byId.has("a1")).toBe(false);
  expect(byId.has("r1")).toBe(false);
  const tail = byId.get("a2")!;
  expect(tail).toBeDefined();
  expect(tail.map((x) => `${x.deliverableKind}:${x.name}`)).toEqual([
    "document:项目清单_结果脚本与数据路径.md",
    "figure:火山图.png",
    "table:差异基因.csv",
    "script:debug_1.py",
  ]);
  expect(tail[0]!.primary).toBe(true);
  expect(tail[0]!.title).toBe("项目清单 结果脚本与数据路径");
});

test("I576-N3: priority order keeps primary/report ahead of scripts and handles receipt-only turns", () => {
  const cwd = "/research/p";
  const messages: ChatMessage[] = [
    msg({ id: "u1", role: "user", content: "跑批" }),
    msg({
      id: "a1",
      role: "assistant",
      content: "产出多个文件",
      deliverables: [
        makeArtifact({ path: "scripts/s1.py", kind: "script" }),
        makeArtifact({ path: "scripts/s2.R", kind: "script" }),
        makeArtifact({ path: "scripts/s3.sh", kind: "script" }),
        makeArtifact({ path: "scripts/s4.py", kind: "script" }),
        makeArtifact({ path: "data/counts.h5ad", kind: "data" }),
        makeArtifact({ path: "notebooks/qc.ipynb", kind: "notebook" }),
        makeArtifact({ path: "tables/deg.tsv", kind: "table" }),
        makeArtifact({ path: "figures/umap.png", kind: "figure" }),
        makeArtifact({ path: "reports/summary.pdf", kind: "report" }),
        makeArtifact({ path: "README.md", kind: "document", primary: true }),
      ],
    }),
    // Turn 2: pure receipts only -> attaches to last receipt row, skips blind-isolated & temp artifacts
    msg({ id: "u2", role: "user", content: "子助手并行" }),
    msg({
      id: "rc1",
      role: "assistant",
      content: "",
      subagentHandoff: makeHandoff(
        makeReceipt({
          receiptKey: "s1:r2:h1",
          artifacts: [
            { path: "reports/sub_report.md", kind: "report" },
            { path: "tmp/debug.txt", kind: "other" },
            { path: "scratch/temp.py", kind: "script" },
            { path: ".local/state.json", kind: "data" },
          ],
        }),
      ),
    }),
    msg({
      id: "rc2",
      role: "assistant",
      content: "",
      subagentHandoff: makeHandoff(
        makeReceipt({
          receiptKey: "s1:r2:h2",
          childSessionId: "c-blind",
          artifacts: [{ path: "review/blind_secret.md", kind: "report" }],
          ...({ blindVisibility: "isolated" } as object),
        }),
      ),
    }),
  ];

  const byId = computeTurnDeliverablesByMessageId(messages, cwd);
  const turn1 = byId.get("a1")!;
  expect(turn1.map((x) => x.name)).toEqual([
    "README.md",
    "summary.pdf",
    "umap.png",
    "deg.tsv",
    "qc.ipynb",
    "counts.h5ad",
    "s1.py",
    "s2.R",
    "s3.sh",
    "s4.py",
  ]);

  const turn2 = byId.get("rc2")!;
  expect(turn2.map((x) => x.path)).toEqual(["reports/sub_report.md"]);

  // deriveSessionRecentArtifacts returns newest turn first and deduplicates
  const recent = deriveSessionRecentArtifacts(messages, cwd, 5);
  expect(recent.map((e) => e.name)).toEqual([
    "sub_report.md",
    "README.md",
    "summary.pdf",
    "umap.png",
    "deg.tsv",
  ]);
});

test("I576-N3: enhanced fallback supports Chinese, spaces in backticks, root files, ./ and ~/, rejects globs and URLs", () => {
  const md = [
    "本轮已生成以下核心文件：",
    "- `项目清单 结果脚本与数据路径.md`",
    "- `结果/最终 报告.pdf`",
    "- README.md 与 项目清单.md",
    "- ./figures/火山图.png",
    "- ~/notes/科研日志.md",
    "- [差异结果](tables/基因表.csv) 和 [官网](https://example.com/guide.html)",
    "- 通配符忽略：reports/*.png、data/sample?.tsv、out/{a,b}.csv",
    "- 临时文件忽略：tmp/scratch.txt、scratch/debug.py、.local/cache.json",
    "```bash",
    "echo ignored/inside_fence.md",
    "```",
  ].join("\n");

  const items = extractFallbackDeliverables(md, "/research/cn");
  const paths = items.map((x) => x.path);
  expect(paths).toContain("项目清单 结果脚本与数据路径.md");
  expect(paths).toContain("结果/最终 报告.pdf");
  expect(paths).toContain("README.md");
  expect(paths).toContain("项目清单.md");
  expect(paths).toContain("./figures/火山图.png");
  expect(paths).toContain("~/notes/科研日志.md");
  expect(paths).toContain("tables/基因表.csv");
  expect(paths.some((p) => p.includes("example.com"))).toBe(false);
  expect(paths.some((p) => p.includes("*"))).toBe(false);
  expect(paths.some((p) => p.includes("?"))).toBe(false);
  expect(paths.some((p) => p.includes("{"))).toBe(false);
  expect(paths.some((p) => p.includes("scratch"))).toBe(false);
  expect(paths.some((p) => p.includes(".local"))).toBe(false);
  expect(paths.some((p) => p.includes("inside_fence"))).toBe(false);

  const tilde = items.find((x) => x.path === "~/notes/科研日志.md")!;
  expect(tilde.resolvedPath).toBe("~/notes/科研日志.md");
  const dotRel = items.find((x) => x.path === "./figures/火山图.png")!;
  expect(dotRel.resolvedPath).toBe("/research/cn/figures/火山图.png");
});

test("I576-N3: beautify title, subtitle formatting, and SubBotReceiptRow safe Chinese/./path resolution", () => {
  expect(beautifyDeliverableTitle("项目清单_结果脚本与数据路径.md")).toBe("项目清单 结果脚本与数据路径");
  expect(beautifyDeliverableTitle("volcano-plot_v2.png")).toBe("volcano plot v2");
  expect(beautifyDeliverableTitle("deg_report.md", "差异分析主报告")).toBe("差异分析主报告");

  setLanguage("en");
  expect(
    formatDeliverableSubtitle(
      {
        id: "a",
        name: "summary.md",
        path: "summary.md",
        resolvedPath: "/p/summary.md",
        ext: "MD",
        kind: "report",
        deliverableKind: "document",
        primary: true,
      },
      false,
    ),
  ).toBe("Document · MD · Primary");
  setLanguage("zh");
  expect(
    formatDeliverableSubtitle(
      {
        id: "b",
        name: "volcano.png",
        path: "volcano.png",
        resolvedPath: "/p/volcano.png",
        ext: "PNG",
        kind: "image",
        deliverableKind: "figure",
      },
      true,
    ),
  ).toBe("图表 · PNG");

  // SubBotReceiptRow path safety + Chinese/spaces/./ + enclosing projectRoot
  expect(resolveSafeReceiptArtifactPath("./reports/项目清单 最终版.md", "/research/proj")).toBe(
    "/research/proj/reports/项目清单 最终版.md",
  );
  expect(resolveSafeReceiptArtifactPath("./reports/中文.md")).toBe("reports/中文.md");
  expect(
    resolveSafeReceiptArtifactPath("/research/proj/reports/总表.csv", "/research/proj/sub", "/research/proj"),
  ).toBe("/research/proj/reports/总表.csv");
  // Unrelated projectRoot must NOT widen scope
  expect(
    resolveSafeReceiptArtifactPath("/other/secret.md", "/research/proj/sub", "/other"),
  ).toBeNull();
  // Reject traversal, control chars, bidi format chars, schemes
  expect(resolveSafeReceiptArtifactPath("../../etc/passwd", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("reports/\u202eevil.md", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("reports/a\nb.md", "/research/proj")).toBeNull();
  expect(resolveSafeReceiptArtifactPath("file:///etc/passwd", "/research/proj")).toBeNull();

  // Reject mixed-slash Windows UNC paths in turn deliverables and fallback extraction
  const uncTurns = computeTurnDeliverablesByMessageId(
    [
      msg({ id: "u-unc", role: "user", content: "go" }),
      msg({
        id: "a-unc",
        role: "assistant",
        content: "参见 `/\\evil.com\\share\\leak.md` 与 `\\/evil.com/share/leak2.md`",
        deliverables: [
          makeArtifact({ path: "/\\evil.com\\share\\d1.md" }),
          makeArtifact({ path: "\\/evil.com/share/d2.md" }),
        ],
      }),
    ],
    "/research/proj",
  );
  expect(uncTurns.get("a-unc")).toBeUndefined();
  expect(extractFallbackDeliverables("参见 `/\\evil.com\\share\\leak.md` 与 `\\/evil.com/share/leak2.md`", "/research/proj")).toEqual([]);
});

test("I576-N3 UI: sub-bot receipt artifact aggregates onto visible turn tail as clickable Claude/Antigravity card", async () => {
  const app = await open("../../../tests/harnesses/screens/conversation/__i571g_573t4_harness__.tsx", {
    width: 900,
    height: 820,
    platform: "macos",
  });
  await app.waitFor("id:delivery-artifacts-msg-parent-a1");
  // Pure receipt row does not duplicate the card
  expect(app.shows("id:delivery-artifacts-sess-i571g:run-ops-571:handoff-ops-1")).toBe(false);
  const cardText = app.texts().join("\n");
  expect(cardText).toContain("hot channel verify");
  expect(cardText).toContain("报告 · MD");
  // Single-click card opens preview with cwd-resolved path
  await app.press("id:delivery-card-artifact:reports/hot-channel-verify.md");
  await new Promise((resolve) => setTimeout(resolve, 40));
  expect(app.texts().join("\n")).toContain("preview:/research/drone-ops/reports/hot-channel-verify.md");
});
