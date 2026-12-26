import { expect, test } from "nsh/test";
import type { DroneClient, LiteratureRecord } from "../client";
import { droneToast } from "../primitives/ToastHost";
import {
  buildJobTroubleshootQuote,
  buildPaperPromptFromContext,
  createWave2Linkage,
  stripAnsiCodes,
} from "./wave2-linkage";

const SAMPLE_PAPER: LiteratureRecord = {
  id: "paper-1",
  title: "Gut-Lung Axis Single-Cell Atlas",
  authors: "Budden K. F.",
  journal: "Nature Reviews Microbiology",
  year: 2023,
  doi: "10.1038/s41579-023-00874-1",
  category: "单细胞与空间转录组",
  verification: "verified",
  previewKind: "pdf",
  previewPath: "/Users/lab/papers/budden2023.pdf",
  abstractZh: "",
  abstractEn: "",
  importedAt: 1000,
};

test("stripAnsiCodes and quote builders format clean troubleshooting & paper prompts", () => {
  expect(stripAnsiCodes("\x1B[1;31mFatal:\x1B[0m OOM killed\r\n")).toBe("Fatal: OOM killed");

  const paperBuilt = buildPaperPromptFromContext(
    SAMPLE_PAPER,
    {
      mode: "current",
      paperId: SAMPLE_PAPER.id,
      title: SAMPLE_PAPER.title,
      doi: SAMPLE_PAPER.doi,
      year: 2023,
      pdfPath: "/Users/lab/papers/budden2023.pdf",
      excerpt: "SCFA regulates alveolar macrophages.",
      annotations: [{ id: "a1", paperId: SAMPLE_PAPER.id, kind: "highlight", page: 4, color: "yellow", sortIndex: "00004|00000|00000", quote: "SCFA axis", note: "Key mechanism", createdAt: 1, updatedAt: 1 }],
    },
    true,
  );
  expect(paperBuilt.prompt).toContain("/Users/lab/papers/budden2023.pdf");
  expect(paperBuilt.prompt).toContain("SCFA regulates alveolar macrophages.");
  expect(paperBuilt.prompt).toContain("Key mechanism");
  expect(paperBuilt.mention.kind).toBe("paper");

  const jobBuilt = buildJobTroubleshootQuote(
    { jobId: "j9", jobName: "star_align", hostId: "hpc-1", hostLabel: "hpc-gpu01", state: "failed", elapsed: "4m", logTail: "\x1B[31mEXIT 137\x1B[0m", prompt: "" },
    true,
  );
  expect(jobBuilt.text).toContain("EXIT 137");
  expect(jobBuilt.text).not.toContain("\x1B[31m");
  expect(jobBuilt.mention.id).toBe("job:j9");
});

test("createWave2Linkage wires inspector, literature (current & new), Cmd+K cite/split, and terminal troubleshoot", () => {
  droneToast.resetForTests();
  const events: string[] = [];
  let route = "literature";
  let activeSession: string | null = "sess-active";

  const linkage = createWave2Linkage({
    client: () => ({} as DroneClient),
    activeSessionId: () => activeSession,
    route: () => route,
    setRoute: (r) => { route = r; events.push(`route:${r}`); },
    setKnowledgeFocusPath: (p) => events.push(`kb:${p}`),
    setInspectorOpen: (open) => events.push(`inspector:${open}`),
    openFilePreview: (e) => events.push(`preview:${e.path}`),
    createNewSession: async (opts) => { events.push(`newSession:${opts?.botId}:${opts?.title}`); },
  });

  // 1. Literature "current" mode quotes into active conversation + pops Toast
  linkage.handleAskDroneAboutPaper(SAMPLE_PAPER, {
    mode: "current",
    paperId: SAMPLE_PAPER.id,
    title: SAMPLE_PAPER.title,
    doi: SAMPLE_PAPER.doi,
    pdfPath: SAMPLE_PAPER.previewPath,
  });
  expect(linkage.pendingQuote()?.mention?.id).toBe("paper:paper-1");
  expect(route).toBe("conversation");
  expect(droneToast.visible().length).toBe(1);

  // 2. Literature "new" mode starts a new dragonfly session
  linkage.handleAskDroneAboutPaper(SAMPLE_PAPER, {
    mode: "new",
    paperId: SAMPLE_PAPER.id,
    title: SAMPLE_PAPER.title,
    doi: SAMPLE_PAPER.doi,
  });
  expect(events.some((e) => e.startsWith("newSession:dragonfly:"))).toBe(true);

  // 3. Literature onNotify with notePath pushes Toast & handleOpenKnowledgeNote focuses note
  linkage.handleLiteratureNotify({ tone: "ok", message: "已生成文献笔记", notePath: "literature/budden2023.md" });
  linkage.handleOpenKnowledgeNote("literature/budden2023.md");
  expect(events).toContain("kb:literature/budden2023.md");
  expect(route).toBe("knowledge");

  // 4. Cmd+K Shift+Enter cite & Opt+Enter right split
  linkage.handleCommandCite({ kind: "script", id: "deseq2.R", label: "deseq2.R", path: "/proj/deseq2.R" });
  expect(linkage.pendingQuote()?.mention?.id).toBe("script:deseq2.R");
  linkage.handleCommandRightSplit({ kind: "note", id: "n1", label: "Protocol", path: "methods/p1.md" });
  expect(events).toContain("preview:methods/p1.md");
  expect(events).toContain("inspector:true");

  // 5. Compute job & Terminal troubleshoot inject clean quotes into active conversation
  linkage.handleSendJobToAssistant({ jobId: "j1", jobName: "scvi_train", hostId: "hpc-1", hostLabel: "hpc", state: "failed", elapsed: "12m", logTail: "\x1B[31mCUDA OOM\x1B[0m", prompt: "" });
  expect(linkage.pendingQuote()?.text).toContain("CUDA OOM");
  linkage.handleTerminalTroubleshoot("lung-gut-atlas", "\x1B[33mModuleNotFoundError: scanpy\x1B[0m");
  expect(linkage.pendingQuote()?.text).toContain("ModuleNotFoundError: scanpy");

  // 6. When no active session exists, terminal troubleshoot opens a new beetle session
  activeSession = null;
  linkage.handleTerminalTroubleshoot("shell", "segfault");
  expect(events.some((e) => e.startsWith("newSession:beetle:"))).toBe(true);

  droneToast.resetForTests();
});
