import { describe, expect, test } from "nsh/test";
import { resolveLocalImageSrc, toFileImageSrc } from "./ArtifactImagePreview";
import {
  formatImageLoadError,
  IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH,
  isImageTooLargePixelsError,
  resolveImagePreviewSrc,
} from "./artifact-image-src";
import { computeArtifactPreviewHeight } from "./ArtifactPreviewSlot";
import { decoratePreviewHtml } from "../screens/literature/LazyArtifactWebView";
import {
  buildSandboxedHtmlPreview,
  stitchContinuousPdfHtml,
} from "../screens/literature/reader-continuous-pdf";
import {
  buildHtmlPreviewDocument,
  detectArtifactFormat,
  formatJsonContent,
  parseDelimitedTable,
  wrapCodeAsMarkdownFence,
} from "./artifact-preview-format";

describe("detectArtifactFormat", () => {
  test("detects Markdown, Table, JSON/JSONL, and Code scientific formats accurately", () => {
    const md = detectArtifactFormat("/research/notes/methods.md");
    expect(md.kind).toBe("markdown");
    expect(md.skipTextRead).toBe(false);
    expect(md.supportsSourceToggle).toBe(true);

    expect(detectArtifactFormat("paper.MDX").kind).toBe("markdown");
    expect(detectArtifactFormat("README.markdown").kind).toBe("markdown");

    const csv = detectArtifactFormat("/data/counts.csv");
    expect(csv.kind).toBe("table");
    expect(csv.delimiter).toBe(",");
    expect(csv.supportsSourceToggle).toBe(true);

    const tsv = detectArtifactFormat("/data/markers.tsv");
    expect(tsv.kind).toBe("table");
    expect(tsv.delimiter).toBe("\t");
    expect(detectArtifactFormat("matrix.tab").delimiter).toBe("\t");

    const json = detectArtifactFormat("/data/config.json");
    expect(json.kind).toBe("json");
    expect(json.isJsonl).toBe(false);
    expect(json.language).toBe("json");

    const jsonl = detectArtifactFormat("/data/traces.jsonl");
    expect(jsonl.kind).toBe("json");
    expect(jsonl.isJsonl).toBe(true);

    const py = detectArtifactFormat("/scripts/run_scvi.py");
    expect(py.kind).toBe("code");
    expect(py.language).toBe("python");
    expect(py.supportsSourceToggle).toBe(true);

    const rUpper = detectArtifactFormat("/scripts/deseq2.R");
    expect(rUpper.kind).toBe("code");
    expect(rUpper.language).toBe("r");

    const yaml = detectArtifactFormat("workflow.yaml");
    expect(yaml.kind).toBe("code");
    expect(yaml.language).toBe("yaml");

    expect(detectArtifactFormat("pipeline.nf").language).toBe("groovy");
    expect(detectArtifactFormat("rules.smk").language).toBe("python");
    expect(detectArtifactFormat("manuscript.tex").language).toBe("latex");
    expect(detectArtifactFormat("refs.bib").language).toBe("bibtex");
    expect(detectArtifactFormat("/repo/Dockerfile").language).toBe("dockerfile");
    expect(detectArtifactFormat("query.sql").language).toBe("sql");
    expect(detectArtifactFormat("submit.sh").language).toBe("bash");
  });

  test("detects Image, PDF, HTML/SVG, Binary scientific formats, and Plain Text", () => {
    const png = detectArtifactFormat("/figures/umap.png");
    expect(png.kind).toBe("image");
    expect(png.skipTextRead).toBe(true);
    expect(png.supportsSourceToggle).toBe(false);
    expect(detectArtifactFormat("fig2.JPEG").kind).toBe("image");
    expect(detectArtifactFormat("plot.webp").kind).toBe("image");

    const pdf = detectArtifactFormat("/papers/nature_2026.pdf");
    expect(pdf.kind).toBe("pdf");
    expect(pdf.skipTextRead).toBe(true);

    const html = detectArtifactFormat("/reports/qc_report.html");
    expect(html.kind).toBe("html");
    expect(html.isSvg).toBe(false);
    expect(html.skipTextRead).toBe(false);
    expect(html.supportsSourceToggle).toBe(true);

    const svg = detectArtifactFormat("/figures/pathway.svg");
    expect(svg.kind).toBe("html");
    expect(svg.isSvg).toBe(true);
    expect(svg.language).toBe("xml");

    for (const binFile of [
      "draft.docx",
      "supp_table.xlsx",
      "slides.pptx",
      "atlas.h5ad",
      "seurat.rds",
      "aligned.bam",
      "expression.parquet",
      "embeddings.npy",
      "archive.tar.gz",
    ]) {
      const info = detectArtifactFormat(`/research/${binFile}`);
      expect(info.kind).toBe("binary");
      expect(info.skipTextRead).toBe(true);
      expect(info.supportsSourceToggle).toBe(false);
    }

    const vcf = detectArtifactFormat("/variants/sample.vcf");
    expect(vcf.kind).toBe("text");
    expect(vcf.skipTextRead).toBe(false);
    expect(detectArtifactFormat("notes.txt").kind).toBe("text");
    expect(detectArtifactFormat("run.log").kind).toBe("text");
    expect(detectArtifactFormat("genome.fasta").kind).toBe("text");
  });

  test("detects extended scientific, literature, notebook, and bioinformatics formats", () => {
    expect(detectArtifactFormat("analysis.rmd").kind).toBe("markdown");
    expect(detectArtifactFormat("report.qmd").kind).toBe("markdown");
    expect(detectArtifactFormat("notebook.ipynb")).toMatchObject({
      kind: "json",
      language: "json",
      skipTextRead: false,
      supportsSourceToggle: true,
    });
    expect(detectArtifactFormat("manuscript.latex").language).toBe("latex");
    expect(detectArtifactFormat("library.bibtex").language).toBe("bibtex");
    expect(detectArtifactFormat("article.jats").language).toBe("xml");
    expect(detectArtifactFormat("nature.csl").language).toBe("xml");
    expect(detectArtifactFormat("refs.ris").kind).toBe("text");
    expect(detectArtifactFormat("refs.enw").kind).toBe("text");

    for (const bioExt of ["fna", "faa", "fastq", "gff3", "nwk", "newick", "nex", "nexus", "phy", "aln"]) {
      const info = detectArtifactFormat(`/bio/sample.${bioExt}`);
      expect(info.kind).toBe("text");
      expect(info.skipTextRead).toBe(false);
    }

    for (const pubBin of ["microscopy.tif", "gel.tiff", "fig1.eps"]) {
      const info = detectArtifactFormat(`/figures/${pubBin}`);
      expect(info.kind).toBe("binary");
      expect(info.skipTextRead).toBe(true);
    }
  });
});

describe("image data-URL resolution and full-size preview height", () => {
  test("resolveLocalImageSrc uses native readImageDataUrl for local files and falls back cleanly", async () => {
    const seen: string[] = [];
    const ok = await resolveLocalImageSrc("/research/figures/umap.png", {
      readImageDataUrl: async (p) => {
        seen.push(p);
        return "data:image/png;base64,iVBORw0KGgo=";
      },
    });
    expect(seen).toEqual(["/research/figures/umap.png"]);
    expect(ok).toEqual({ src: "data:image/png;base64,iVBORw0KGgo=", error: null });

    const passthrough = await resolveLocalImageSrc("data:image/webp;base64,AAAA");
    expect(passthrough).toEqual({ src: "data:image/webp;base64,AAAA", error: null });

    const decoded = await resolveLocalImageSrc("file:///research/fig%201.jpg", {
      readImageDataUrl: async (p) => {
        expect(p).toBe("/research/fig 1.jpg");
        return "data:image/jpeg;base64,/9j/4AAQ";
      },
    });
    expect(decoded.src).toBe("data:image/jpeg;base64,/9j/4AAQ");

    const failed = await resolveLocalImageSrc("/research/missing.png", {
      readImageDataUrl: async () => {
        throw new Error("file not found");
      },
    });
    expect(failed.src).toBeNull();
    expect(failed.error).toContain("file not found");

    const fallback = await resolveLocalImageSrc("/research/plot.png", {});
    expect(fallback).toEqual({ src: toFileImageSrc("/research/plot.png"), error: null });

    // Reject unsafe data URIs, javascript: URIs, and '..' traversal without falling back to toFileImageSrc
    for (const bad of [
      "data:image/svg+xml,<svg onload=alert(1)>",
      "data:text/html,<script>alert(1)</script>",
      "javascript:alert(1)",
      "/research/../etc/passwd",
      "file:///research/../etc/passwd",
      "/research/bad\0img.png",
    ]) {
      const res = await resolveLocalImageSrc(bad, {});
      expect(res.src).toBeNull();
      expect(res.error).not.toBeNull();
    }
  });

  test("resolveImagePreviewSrc prefers host thumbnail, falls back on missing thumbnail, and formats IMAGE_TOO_LARGE_PIXELS gently", async () => {
    const thumbCalls: Array<{ path: string; cwd?: string; maxWidth?: number }> = [];
    let nativeCalls = 0;

    // 1. Prefers host workspace.readImageThumbnail({ maxWidth: 1600 }) without calling native full-image reader
    const thumbRes = await resolveImagePreviewSrc("/research/48mp_heatmap.png", {
      cwd: "/research",
      thumbnailReader: {
        readImageThumbnail: async (input) => {
          thumbCalls.push(input);
          return {
            dataUrl: "data:image/png;base64,iVBORw0KGgo=",
            width: 1600,
            height: 1200,
            isThumbnail: true,
          };
        },
      },
      nativeReader: {
        readImageDataUrl: async () => {
          nativeCalls += 1;
          return "data:image/png;base64,FULL";
        },
      },
    });
    expect(thumbCalls).toEqual([
      { path: "/research/48mp_heatmap.png", cwd: "/research", maxWidth: IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH },
    ]);
    expect(nativeCalls).toBe(0);
    expect(thumbRes).toEqual({
      src: "data:image/png;base64,iVBORw0KGgo=",
      error: null,
      isThumbnail: true,
      tooLargePixels: false,
      dimensions: { width: 1600, height: 1200 },
    });

    // 2. Falls back to SystemOs.readImageDataUrl when host thumbnail fails and surfaces IMAGE_TOO_LARGE_PIXELS gently
    const bombRes = await resolveImagePreviewSrc("/research/bomb_16k.png", {
      thumbnailReader: {
        readImageThumbnail: async () => {
          throw new Error("thumbnail unavailable");
        },
      },
      nativeReader: {
        readImageDataUrl: async () => {
          nativeCalls += 1;
          throw new Error("IMAGE_TOO_LARGE_PIXELS: 16000x16000 (256000000 pixels) exceeds 48000000 pixel limit");
        },
      },
    });
    expect(nativeCalls).toBe(1);
    expect(bombRes.src).toBeNull();
    expect(bombRes.tooLargePixels).toBe(true);
    expect(isImageTooLargePixelsError(bombRes.error)).toBe(true);
    expect(formatImageLoadError(bombRes.error, true)).toContain("用系统预览打开");
    expect(formatImageLoadError(bombRes.error, false)).toContain("Open in System Viewer");
  });

  test("computeArtifactPreviewHeight fills tall viewports instead of capping JSON at 440px", () => {
    expect(computeArtifactPreviewHeight(500)).toBe(360);
    expect(computeArtifactPreviewHeight(900)).toBe(690);
    expect(computeArtifactPreviewHeight(1080)).toBe(870);
    expect(computeArtifactPreviewHeight(1080)).toBeGreaterThan(440);
  });
});

describe("parseDelimitedTable", () => {
  test("handles RFC 4180 quoted commas, escaped quotes, embedded newlines, and BOM", () => {
    const csv =
      '\uFEFFgene,note,log2fc,pval\r\n' +
      '"IL17A","expressed in ""Th17"", lung",2.41,0.0001\r\n' +
      '"FOXP3","line1\nline2",1.12,0.023\r\n';
    const parsed = parseDelimitedTable(csv, ",");
    expect(parsed.headers).toEqual(["gene", "note", "log2fc", "pval"]);
    expect(parsed.totalRows).toBe(2);
    expect(parsed.totalCols).toBe(4);
    expect(parsed.truncated).toBe(false);
    expect(parsed.rows[0]).toEqual(["IL17A", 'expressed in "Th17", lung', "2.41", "0.0001"]);
    expect(parsed.rows[1]).toEqual(["FOXP3", "line1\nline2", "1.12", "0.023"]);
  });

  test("parses TSV tab-delimited data cleanly", () => {
    const tsv = "sample\tgroup\treads\nS1\tctrl\t120000\nS2\ttreated\t145000\n";
    const parsed = parseDelimitedTable(tsv, "\t");
    expect(parsed.headers).toEqual(["sample", "group", "reads"]);
    expect(parsed.rows).toEqual([
      ["S1", "ctrl", "120000"],
      ["S2", "treated", "145000"],
    ]);
    expect(parsed.totalRows).toBe(2);
    expect(parsed.totalCols).toBe(3);
    expect(parsed.truncated).toBe(false);
  });

  test("truncates oversized tables safely by maxRows and maxCols", () => {
    const header = Array.from({ length: 30 }, (_, i) => `col_${i}`).join(",");
    const dataLines = Array.from(
      { length: 200 },
      (_, r) => Array.from({ length: 30 }, (_, c) => `${r}_${c}`).join(","),
    );
    const bigCsv = [header, ...dataLines].join("\n");
    const parsed = parseDelimitedTable(bigCsv, ",", 150, 24);
    expect(parsed.headers.length).toBe(24);
    expect(parsed.rows.length).toBe(150);
    expect(parsed.totalRows).toBe(200);
    expect(parsed.totalCols).toBe(30);
    expect(parsed.truncated).toBe(true);
    expect(parsed.rows[149]?.[0]).toBe("149_0");
  });

  test("handles empty input without throwing", () => {
    expect(parseDelimitedTable("", ",")).toEqual({
      headers: [],
      rows: [],
      totalRows: 0,
      totalCols: 0,
      truncated: false,
    });
  });
});

describe("JSON, fenced code, and HTML/SVG helpers", () => {
  test("pretty-prints JSON and JSONL and falls back gracefully on invalid JSON", () => {
    const ok = formatJsonContent('{"b":2,"a":[1,2]}', false);
    expect(ok.valid).toBe(true);
    expect(ok.formatted).toContain('\n  "b": 2');

    const bad = formatJsonContent("{broken", false);
    expect(bad.valid).toBe(false);
    expect(bad.formatted).toBe("{broken");

    const jsonl = formatJsonContent('{"id":1}\n{"id":2}\n', true);
    expect(jsonl.valid).toBe(true);
    expect(jsonl.formatted).toContain('"id": 1');
    expect(jsonl.formatted).toContain('"id": 2');
  });

  test("wrapCodeAsMarkdownFence avoids fence collision when code contains triple backticks", () => {
    const code = 'const doc = "```python\\nprint(1)\\n```";';
    const wrapped = wrapCodeAsMarkdownFence(code, "typescript");
    expect(wrapped.startsWith("````typescript\n")).toBe(true);
    expect(wrapped.endsWith("\n````")).toBe(true);
  });

  test("buildHtmlPreviewDocument wraps SVG in standalone HTML shell", () => {
    const svg = '<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4"/></svg>';
    const doc = buildHtmlPreviewDocument(svg, true);
    expect(doc).toContain("<!doctype html>");
    expect(doc).toContain("Content-Security-Policy");
    expect(doc).toContain(svg);
    const htmlDoc = buildHtmlPreviewDocument(
      '<h1>Hi</h1><scr<script></script>ipt>alert(1)</script><a href="javascript&colon;alert(1)" onclick="x()">x</a>',
      false,
    );
    expect(htmlDoc).toContain("Content-Security-Policy");
    expect(htmlDoc).toContain("<h1>Hi</h1>");
    expect(htmlDoc).not.toMatch(/<script/i);
    expect(htmlDoc).not.toMatch(/onclick|javascript/i);

    // Resist CSP comment-injection bypass, <link>/<animate>/<set>, quoted '>' attribute breakout, and external src
    const adversarial =
      '<!-- <head> --><html><head><link rel="stylesheet" href="https://evil.test/x.css"></head><body>' +
      '<img title="a>b" onerror="alert(1)" src="https://evil.test/track.png">' +
      '<svg><animate attributeName="href" values="javascript:alert(1)"/><use xlink:href="https://evil.test/s.svg#x"/></svg>' +
      "</body></html>";
    const hardened = buildHtmlPreviewDocument(adversarial, false);
    expect(hardened).not.toContain("<!--");
    expect(hardened).toContain("<head><meta http-equiv=\"Content-Security-Policy\"");
    expect(hardened).not.toMatch(/<link\b|<animate\b|onerror|evil\.test|javascript:/i);

    // Sandboxed HTML previews never receive injected PDF selection scripts
    const decoratedHtml = decoratePreviewHtml(hardened, { kind: "html" });
    expect(decoratedHtml).not.toMatch(/<script/i);
  });

  test("buildHtmlPreviewDocument resists CSP raw-text/body bypass, unclosed/escaped CSS, 9-layer nested script, and external attrs", () => {
    // 1. Style comment containing <head> cannot swallow CSP meta
    const styleHeadBypass =
      '<style>/* <head> */</style><html><head></head><body><img srcset="https://evil.example/track.png 1x"></body></html>';
    const out1 = buildHtmlPreviewDocument(styleHeadBypass, false);
    expect(out1.startsWith('<!doctype html><html><head><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(out1).not.toContain("evil.example");
    expect(out1).not.toContain("srcset=");

    // 2. Implicit body before <head> cannot push CSP meta into body
    const implicitBodyBypass =
      '<p>intro</p><head></head><img srcset="https://evil.example/track.png 1x"><video poster="https://evil.example/p.png"></video>';
    const out2 = buildHtmlPreviewDocument(implicitBodyBypass, false);
    expect(out2.startsWith('<!doctype html><html><head><meta http-equiv="Content-Security-Policy"')).toBe(true);
    expect(out2).not.toContain("evil.example");
    expect(out2).toContain("<p>intro</p>");

    // 3. Unclosed <style> and CSS backslash escapes (@\69 mport, u\72 l) are neutralized and closed
    const unclosedEscapedStyle =
      '<style>@\\69 mport "https://evil.example/x.css"; body { background: u\\72 l(https://evil.example/bg.png); color: #222; }';
    const out3 = buildHtmlPreviewDocument(unclosedEscapedStyle, false);
    expect(out3).toContain("</style></head>");
    expect(out3).not.toContain("evil.example");
    expect(out3).not.toMatch(/\\69|\\72|@import/i);

    // 4. Deeply nested dangerous tags (9+ layers) never leak <script> and fail closed past loop cap
    let nestedScript = "<script></script>";
    for (let i = 0; i < 9; i++) {
      nestedScript = `<scr${nestedScript}ipt>`;
    }
    const out4a = buildHtmlPreviewDocument(`<p>hi</p>${nestedScript}`, false);
    expect(out4a).not.toMatch(/<script/i);

    let nestedEmbed = "<embed>";
    for (let i = 0; i < 10; i++) {
      nestedEmbed = `<em${nestedEmbed}bed>`;
    }
    const out4b = buildHtmlPreviewDocument(`<p>hi</p>${nestedEmbed}`, false);
    expect(out4b).not.toMatch(/<embed/i);
    expect(out4b).toContain("<body></body>");

    // 5. External attributes (background, ping, poster, SVG fill url) are stripped
    const extAttrs =
      '<div background="https://evil.example/bg.png"></div>' +
      '<a href="https://ok.example" ping="https://evil.example/ping">ok</a>' +
      '<svg><rect fill="url(https://evil.example/a.svg#x)" stroke="url(#local)"/></svg>';
    const out5 = buildHtmlPreviewDocument(extAttrs, false);
    expect(out5).not.toContain("evil.example");
    expect(out5).not.toContain("ping=");
    expect(out5).toContain('stroke="url(#local)"');

    // 6. Backslash-split closing </style> and <script> before '}' cannot escape in preview or stitched PDF
    const styleBreakout = "<style>a{</st\\yle><scr\\ipt>/* injected */</scr\\ipt>}</style>";
    const previewOut = buildSandboxedHtmlPreview(styleBreakout, false);
    expect(previewOut).not.toMatch(/<script/i);
    expect(previewOut).not.toContain("/* injected */");
    expect(previewOut).toContain("<body></body>");

    const stitchedOut = stitchContinuousPdfHtml(
      ["<html><body><p>Page 1</p></body></html>"],
      `<head>${styleBreakout}</head>`,
    );
    const stitchedHead = stitchedOut.slice(0, stitchedOut.indexOf("</head>"));
    expect(stitchedHead).not.toMatch(/<script/i);
    expect(stitchedHead).not.toContain("/* injected */");
  });
});
