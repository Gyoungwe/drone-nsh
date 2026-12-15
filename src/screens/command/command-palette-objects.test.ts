import { expect, test } from "nsh/test";
import {
  buildCommandCatalog,
  buildObjectCommandItems,
  dispatchCommandAction,
  filterCommands,
} from "./command-catalog";
import { flattenKnowledgeTree, normalizeCommandRemoteScripts } from "./CommandPalette";

test("object-level Cmd+K aggregates commands, sessions, projects, notes, papers, scripts, and jobs", () => {
  const calls: string[] = [];
  const base = buildCommandCatalog({
    onNavigateScreen: (s) => calls.push(`nav:${s}`),
  });
  const objects = buildObjectCommandItems(
    {
      sessions: [
        { id: "s1", title: "RNA-seq QC", cwd: "/lab/rna", botId: "bee", updatedAt: 100, messageCount: 4, running: true },
        { id: "s2", title: "Archived", cwd: "/lab/old", botId: "bee", updatedAt: 50, messageCount: 1, running: false, archived: true },
      ],
      projects: [{ id: "p1", name: "SingleCell Atlas", cwd: "/lab/sc", trusted: true, sessionCount: 2 }],
      notes: [{ path: "methods/deseq2.md", title: "DESeq2 Protocol", summary: "Differential expression" }],
      papers: [{ id: "doi-1", title: "Wang et al. Spatial Omics", authors: ["Wang"], year: 2026, pdfPath: "/zotero/wang2026.pdf" }],
      scripts: [{ path: "Library/Scripts/volcano_plot.R", name: "volcano_plot.R" }],
      jobs: [{ id: "job-42", name: "star_align_batch1", status: "running", hostLabel: "hpc-gpu01" }],
    },
    {
      onSelectSession: (id) => calls.push(`open:session:${id}`),
      onOpenProject: (id) => calls.push(`open:project:${id}`),
      onOpenNote: (path) => calls.push(`open:note:${path}`),
      onOpenPaper: (p) => calls.push(`open:paper:${p.id}`),
      onOpenScript: (path) => calls.push(`open:script:${path}`),
      onOpenJob: (id) => calls.push(`open:job:${id}`),
      onCiteEntity: (e) => calls.push(`cite:${e.kind}:${e.id}`),
      onOpenRightSplit: (e) => calls.push(`split:${e.kind}:${e.id}`),
    },
    true,
  );

  const all = [...base, ...objects];
  // Archived session is excluded
  expect(objects.some((o) => o.id === "obj:session:s2")).toBe(false);

  // Filter across all 6 asset types
  expect(filterCommands(all, "RNA-seq").map((i) => i.id)).toContain("obj:session:s1");
  expect(filterCommands(all, "SingleCell").map((i) => i.id)).toContain("obj:project:p1");
  expect(filterCommands(all, "DESeq2").map((i) => i.id)).toContain("obj:note:methods/deseq2.md");
  expect(filterCommands(all, "Wang Spatial").map((i) => i.id)).toContain("obj:paper:doi-1");
  expect(filterCommands(all, "volcano_plot").map((i) => i.id)).toContain("obj:script:Library/Scripts/volcano_plot.R");
  expect(filterCommands(all, "star_align hpc-gpu01").map((i) => i.id)).toContain("obj:job:job-42");

  // Enter (open), Shift+Enter (cite), Opt+Enter (split) dispatch
  const paperSpec = all.find((i) => i.id === "obj:paper:doi-1");
  expect(dispatchCommandAction(paperSpec, "open")).toBe("open");
  expect(dispatchCommandAction(paperSpec, "cite")).toBe("cite");
  expect(dispatchCommandAction(paperSpec, "split")).toBe("split");

  // Command without onCite returns "none" cleanly
  const navSpec = all.find((i) => i.id === "nav:home");
  expect(dispatchCommandAction(navSpec, "cite")).toBe("none");
  expect(dispatchCommandAction(navSpec, "open")).toBe("open");

  expect(calls).toEqual([
    "open:paper:doi-1",
    "cite:paper:doi-1",
    "split:paper:doi-1",
    "nav:home",
  ]);
});

test("CommandPalette helpers parse KnowledgeNode (kind=note) and WorkspaceSearchFileEntry[] accurately", () => {
  const notes = flattenKnowledgeTree([
    {
      path: "methods",
      title: "Methods",
      kind: "folder",
      children: [
        { path: "methods/deseq2.md", title: "DESeq2 Protocol", kind: "note" },
        { path: "methods/qc.md", name: "qc.md", kind: "file" },
      ],
    },
  ]);
  expect(notes).toEqual([
    { path: "methods/deseq2.md", title: "DESeq2 Protocol" },
    { path: "methods/qc.md", title: "qc" },
  ]);

  const scripts = normalizeCommandRemoteScripts([
    { path: "Library/Scripts/volcano_plot.R", name: "volcano_plot.R", size: 1204 },
    { path: "results/summary.csv", name: "summary.csv", size: 400 },
    "scripts/align.py",
  ]);
  expect(scripts).toEqual([
    { path: "Library/Scripts/volcano_plot.R", name: "volcano_plot.R" },
    { path: "scripts/align.py", name: "align.py" },
  ]);
});
