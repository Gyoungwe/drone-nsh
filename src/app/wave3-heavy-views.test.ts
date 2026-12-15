import { describe, expect, test } from "nsh/test";
import type { ComputeJob, KnowledgeDocument, KnowledgeNode, LiteratureRecord } from "../client";
import { UI_ICON_PATHS, buildUiIconDataUri, type UiIconName } from "../primitives/UiIcon";
import { buildKnowledgeGraph } from "../screens/knowledge/KnowledgeGraphView";
import { sortLiteratureRecords } from "../screens/literature/LiteratureTable";
import { sortComputeJobs } from "../screens/ops/ComputeTab";
import { detectCodeEditorLanguage } from "./ArtifactCodeEditor";
import {
  buildBioPlotSpec,
  formatSelectedRowsMarkdown,
  isTabDelimitedText,
  parseBioTable,
  sortBioTableRows,
} from "./ArtifactDataTablePreview";

describe("Wave 3-A: Native Heavy Views & Ecosystem Integrations", () => {
  test("ArtifactCodeEditor detects all bioinformatics and source code extensions accurately", () => {
    const expected: [string, string][] = [
      ["Library/Scripts/deseq2.R", "r"],
      ["scripts/qc.r", "r"],
      ["analysis/scvi.py", "python"],
      ["bin/run.sh", "bash"],
      ["bin/submit.bash", "bash"],
      ["bin/env.zsh", "bash"],
      ["main.nf", "groovy"],
      ["workflow/rules.smk", "python"],
      ["src/app.ts", "typescript"],
      ["src/view.tsx", "tsx"],
      ["tool.js", "javascript"],
      ["script.mjs", "javascript"],
      ["config.json", "json"],
      ["env.yaml", "yaml"],
      ["ci.yml", "yaml"],
      ["Cargo.toml", "toml"],
      ["query.sql", "sql"],
      ["pipeline.wdl", "wdl"],
      ["tool.cwl", "yaml"],
      ["/repo/Dockerfile", "dockerfile"],
      ["/repo/Snakefile", "python"],
    ];

    for (const [path, lang] of expected) {
      const info = detectCodeEditorLanguage(path);
      expect(info.isCode).toBe(true);
      expect(info.language).toBe(lang);
    }

    for (const nonCode of ["notes/summary.md", "papers/cell_2026.pdf", "figures/umap.png"]) {
      expect(detectCodeEditorLanguage(nonCode).isCode).toBe(false);
    }
  });

  test("ArtifactDataTablePreview parses 10,000-row bio TSV, sorts numerically by padj/log2FC, exports Markdown, and builds volcano plot", () => {
    const lines = ["gene\tlog2FC\tpadj\tbaseMean"];
    lines.push("TP53\t3.42\t1e-12\t1842.5");
    lines.push("BRCA1\t-2.85\t0.0004\t920.1");
    lines.push("MYC\t1.95\t0.02\t3100.0");
    lines.push("GAPDH\t0.12\t0.85\t15200.0");
    lines.push("UNDEF_GENE\tNA\tNA\t45.0");
    for (let i = 0; i < 9995; i += 1) {
      const fc = ((i % 200) - 100) / 25;
      const p = i % 10 === 0 ? 0.001 : 0.42;
      lines.push(`GENE_${i}\t${fc.toFixed(3)}\t${p}\t${(100 + i).toFixed(1)}`);
    }
    const rawTsv = lines.join("\n");
    expect(isTabDelimitedText(rawTsv)).toBe(true);
    expect(isTabDelimitedText("Just a plain text note without tabs.\nSecond line.")).toBe(false);

    const parsed = parseBioTable(rawTsv, "\t");
    expect(parsed.totalRows).toBe(10000);
    expect(parsed.totalCols).toBe(4);
    expect(parsed.numericCols).toEqual([false, true, true, true]);

    // Numeric ascending sort on padj puts 1e-12 first, NA last
    const byPadjAsc = sortBioTableRows(parsed.rows, 2, "ascending", true);
    expect(byPadjAsc[0]?.[0]).toBe("TP53");
    expect(byPadjAsc[1]?.[0]).toBe("BRCA1");
    expect(byPadjAsc.at(-1)?.[0]).toBe("UNDEF_GENE");

    // Numeric descending sort on log2FC puts highest positive FC first, NA last
    const byFcDesc = sortBioTableRows(parsed.rows, 1, "descending", true);
    expect(Number(byFcDesc[0]?.[1])).toBeGreaterThanOrEqual(3.42);
    expect(byFcDesc.at(-1)?.[0]).toBe("UNDEF_GENE");

    // Selected rows Markdown citation export
    const md = formatSelectedRowsMarkdown(parsed.headers, [byPadjAsc[0]!, byPadjAsc[1]!], "deg_results.tsv");
    expect(md).toContain("deg_results.tsv");
    expect(md).toContain("| gene | log2FC | padj | baseMean |");
    expect(md).toContain("| TP53 | 3.42 | 1e-12 | 1842.5 |");
    expect(md).toContain("| BRCA1 | -2.85 | 0.0004 | 920.1 |");

    // Auto volcano plot detection from log2FC + padj
    const plot = buildBioPlotSpec(parsed);
    expect(plot.kind).toBe("volcano");
    expect(plot.xLabel).toBe("log2FC");
    expect(plot.yLabel).toBe("-log10(padj)");
    expect((plot.points?.length ?? 0)).toBeGreaterThan(0);
    expect((plot.points?.length ?? 0)).toBeLessThanOrEqual(1505);

    // Single numeric column falls back to histogram distribution
    const histParsed = parseBioTable("sample,score\ns1,10\ns2,20\ns3,25\ns4,40", ",");
    const histPlot = buildBioPlotSpec(histParsed);
    expect(histPlot.kind).toBe("histogram");
    expect(histPlot.bins?.length).toBe(12);

    // Malformed unclosed quote recovers subsequent rows and skips whitespace-only blank lines
    const malformed = parseBioTable('gene,val\n"ORPHAN,1.5\n   \nBRCA1,2.5\nMYC,3.5', ",");
    expect(malformed.totalRows).toBe(3);
    expect(malformed.rows[1]?.[0]).toBe("BRCA1");
    expect(malformed.rows[2]?.[0]).toBe("MYC");

    // Oversized table triggers safe truncation guard instead of unbounded growth
    const oversizedLines = ["id\tval"];
    for (let i = 0; i < 25010; i += 1) oversizedLines.push(`R${i}\t${i}`);
    const capped = parseBioTable(oversizedLines.join("\n"), "\t");
    expect(capped.truncated).toBe(true);
    expect(capped.totalRows).toBe(25000);

    // Numeric sort preserves stability for tied numbers & NaN/Infinity values
    const tieRows = [
      ["G1", "NaN"],
      ["G2", "1.0"],
      ["G3", "Infinity"],
      ["G4", "1.0"],
      ["G5", "-2.0"],
    ];
    const sortedTies = sortBioTableRows(tieRows, 1, "ascending", true);
    expect(sortedTies.map((r) => r[0])).toEqual(["G5", "G2", "G4", "G1", "G3"]);

    // Markdown table citation escapes pipes, backslashes before pipes, newlines, and title backticks
    const trickyMd = formatSelectedRowsMarkdown(
      ["gene|id", "note\nline"],
      [["TP53\\|mut", "line1\r\nline2"]],
      "deg`inject\nline.tsv",
    );
    expect(trickyMd).toContain("> Source: `deg inject line.tsv` (1 rows)");
    expect(trickyMd).toContain("| gene\\|id | note line |");
    expect(trickyMd).toContain("| TP53\\\\\\|mut | line1 line2 |");
  });

  test("KnowledgeGraphView handles dangling wikilinks, self-loops, and duplicate node titles without crashing", () => {
    const nodes: KnowledgeNode[] = [
      { id: "a/intro.md", path: "a/intro.md", title: "Intro", kind: "note", tags: [] },
      { id: "b/intro.md", path: "b/intro.md", title: "Intro", kind: "note", tags: [] },
      { id: "a/intro.md", path: "a/intro.md", title: "Intro", kind: "note", tags: [] },
    ];
    const docs: KnowledgeDocument[] = [
      {
        path: "a/intro.md",
        title: "Intro",
        content: "Self [[a/intro]] [[Intro]] dangling [[DoesNotExist]] link to [[b/intro]]",
        updatedAt: 1700000000000,
        tags: [],
      },
      {
        path: "b/intro.md",
        title: "Intro",
        content: "Back to [[a/intro]] and [[Missing/Target]]",
        updatedAt: 1700000000001,
        tags: [],
      },
    ];
    const built = buildKnowledgeGraph(nodes, docs);
    expect(built.nodeCount).toBe(2);
    expect(built.edgeCount).toBe(2);
    expect(built.data.edges.every((e) => e.from !== e.to)).toBe(true);
  });

  test("KnowledgeGraphView builds 526-note wikilink graph in < 150ms and supports search highlight", () => {
    const nodes: KnowledgeNode[] = [];
    const docs: KnowledgeDocument[] = [];
    for (let i = 0; i < 526; i += 1) {
      const folder = i % 3 === 0 ? "Notes" : i % 3 === 1 ? "Literature" : "Library/Scripts";
      const path = `${folder}/note-${i}.md`;
      const title = i === 0 ? "DESeq2 Workflow" : `Research Note ${i}`;
      nodes.push({ id: path, path, title, kind: "note", tags: i % 5 === 0 ? ["rnaseq"] : [] });
      const next = (i + 1) % 526;
      const hub = i % 10 === 0 ? "[[DESeq2 Workflow]]" : "";
      docs.push({
        path,
        title,
        content: `# ${title}\n\nLinked to [[note-${next}]] ${hub}`,
        updatedAt: 1700000000000 + i,
        tags: i % 5 === 0 ? ["rnaseq"] : [],
      });
    }

    const built = buildKnowledgeGraph(nodes, docs);
    expect(built.nodeCount).toBe(526);
    expect(built.edgeCount).toBeGreaterThanOrEqual(526);
    expect(built.buildMs).toBeLessThan(150);

    // Search hides non-matching nodes and keeps matching nodes visible
    const filtered = buildKnowledgeGraph(nodes, docs, [], "DESeq2");
    const visible = filtered.data.nodes.filter((n) => !n.hidden);
    expect(visible.length).toBe(1);
    expect(visible[0]?.caption).toBe("DESeq2 Workflow");
  });

  test("LiteratureTable sorts 513+ records across title, authors, journal, year, and verification", () => {
    const records: LiteratureRecord[] = [];
    for (let i = 0; i < 513; i += 1) {
      records.push({
        id: `lit-${i}`,
        title: `Paper ${String(513 - i).padStart(3, "0")}`,
        authors: i % 2 === 0 ? `Zhang et al.` : `Adams et al.`,
        journal: i % 3 === 0 ? "Nature" : "Cell",
        year: 2010 + (i % 17),
        doi: `10.1000/test.${i}`,
        verification: i % 3 === 0 ? "verified" : i % 3 === 1 ? "pending" : "conflict",
        abstractZh: "",
        abstractEn: "",
        previewKind: "pdf",
        previewPath: "",
      });
    }

    const byTitleAsc = sortLiteratureRecords(records, { key: "title", direction: "ascending" });
    expect(byTitleAsc[0]?.title).toBe("Paper 001");
    expect(byTitleAsc.at(-1)?.title).toBe("Paper 513");

    const byAuthorAsc = sortLiteratureRecords(records, { key: "authors", direction: "ascending" });
    expect(byAuthorAsc[0]?.authors).toBe("Adams et al.");

    const byYearDesc = sortLiteratureRecords(records, { key: "year", direction: "descending" });
    expect(byYearDesc[0]?.year).toBe(2026);

    const byStatusAsc = sortLiteratureRecords(records, { key: "verification", direction: "ascending" });
    expect(byStatusAsc[0]?.verification).toBe("verified");
    expect(byStatusAsc.at(-1)?.verification).toBe("conflict");
  });

  test("ComputeTab sorts jobs deterministically by state, friendly host label, and elapsed time", () => {
    const hostMap = { "host-hpc-01": "BioHPC · Slurm GPU", local: "本机" };
    const jobs: ComputeJob[] = [
      { id: "j1", hostId: "host-hpc-01", name: "DESeq2", state: "succeeded", progress: 1, elapsed: "04:12", started: 100 },
      { id: "j2", hostId: "local", name: "FastQC", state: "running", progress: 0.4, elapsed: "01:05", started: 300 },
      { id: "j3", hostId: "host-hpc-01", name: "STAR Align", state: "failed", progress: 1, elapsed: "09:40", started: 200 },
    ];

    const byState = sortComputeJobs(jobs, { key: "state", direction: "ascending" }, hostMap);
    expect(byState.map((j) => j.id)).toEqual(["j2", "j3", "j1"]);

    const byHost = sortComputeJobs(jobs, { key: "host", direction: "ascending" }, hostMap);
    expect(byHost[0]?.hostId).toBe("host-hpc-01");

    const byTimeDesc = sortComputeJobs(jobs, { key: "elapsed", direction: "descending" }, hostMap);
    expect(byTimeDesc.map((j) => j.id)).toEqual(["j2", "j3", "j1"]);
  });

  test("UiIcon bridges every curated icon to a valid nsh-icon SVG data URI", () => {
    const names = Object.keys(UI_ICON_PATHS) as UiIconName[];
    expect(names.length).toBeGreaterThanOrEqual(25);
    for (const name of names) {
      const uri = buildUiIconDataUri(name, "#256960");
      expect(uri.startsWith("data:image/svg+xml,")).toBe(true);
      expect(decodeURIComponent(uri)).toContain("stroke='#256960'");
    }
  });
});
