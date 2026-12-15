import { describe, expect, open, test } from "nsh/test";
import type { LiteratureRecord } from "../../client";
import { chunkBookshelfRows, resolveBookshelfColumns } from "./bookshelf-rows";

function makePaper(index: number): LiteratureRecord {
  const num = String(index + 1).padStart(3, "0");
  return {
    id: `zotero-${num}`,
    title: `Zotero Study ${num}`,
    authors: `Author ${num}`,
    journal: "Nature",
    year: 2025,
    doi: `10.1038/s41586-026-${num}`,
    verification: "verified",
    abstractZh: "",
    abstractEn: "",
    previewKind: "html",
    previewPath: `https://doi.org/10.1038/s41586-026-${num}`,
  };
}

describe("LiteratureBookshelf virtualized <List> (Perf P2)", () => {
  test("chunks 513 Zotero papers across 1/2/3 columns with stable keys and trailing alignment spacers", () => {
    expect(resolveBookshelfColumns(480)).toBe(1);
    expect(resolveBookshelfColumns(560)).toBe(2);
    expect(resolveBookshelfColumns(960)).toBe(3);

    expect(chunkBookshelfRows([], 3)).toEqual([]);
    const singleRow = chunkBookshelfRows([makePaper(0)], 3);
    expect(singleRow.length).toBe(1);
    expect(singleRow[0]!.key).toBe("3:zotero-001");
    expect(singleRow[0]!.trailingSpacers).toBe(2);

    const papers513 = Array.from({ length: 513 }, (_, i) => makePaper(i));

    const rows1 = chunkBookshelfRows(papers513, 1);
    expect(rows1.length).toBe(513);
    expect(rows1[0]!.key).toBe("1:zotero-001");
    expect(rows1[512]!.trailingSpacers).toBe(0);

    const rows2 = chunkBookshelfRows(papers513, 2);
    expect(rows2.length).toBe(257);
    expect(rows2[0]!.key).toBe("2:zotero-001|zotero-002");
    expect(rows2[256]!.items.map((r) => r.id)).toEqual(["zotero-513"]);
    expect(rows2[256]!.trailingSpacers).toBe(1);

    const rows3 = chunkBookshelfRows(papers513, 3);
    expect(rows3.length).toBe(171);
    expect(rows3[0]!.key).toBe("3:zotero-001|zotero-002|zotero-003");
    expect(rows3[170]!.items.length).toBe(3);
    expect(rows3[170]!.trailingSpacers).toBe(0);

    const rows3Remainder = chunkBookshelfRows(papers513.slice(0, 511), 3);
    expect(rows3Remainder.at(-1)!.items.length).toBe(1);
    expect(rows3Remainder.at(-1)!.trailingSpacers).toBe(2);
  });

  test("renders 513 papers in native virtualized <List> without mounting off-screen cards", async () => {
    const app = await open("../../../tests/harnesses/screens/literature/__bookshelf_virtual_harness__.tsx", {
      width: 1120,
      height: 780,
      platform: "macos",
    });

    await app.waitFor("id:lit-bookshelf-list");
    await app.waitFor("id:lit-shelf-card-zotero-001");
    expect(app.shows("id:lit-shelf-card-zotero-002")).toBe(true);
    expect(app.shows("id:lit-shelf-card-zotero-003")).toBe(true);

    // Off-screen tail cards must NOT be mounted at scroll offset 0 (proves native <List> virtualization)
    expect(app.shows("id:lit-shelf-card-zotero-500")).toBe(false);
    expect(app.shows("id:lit-shelf-card-zotero-513")).toBe(false);

    // Interactive selection & Read CTA still work on recycled cells
    await app.press("id:lit-row-zotero-001");
    await app.waitUntil(() => app.texts().join("\n").includes("selected:zotero-001"));
    await app.press("id:lit-shelf-read-zotero-001");
    await app.waitUntil(() => app.texts().join("\n").includes("preview:zotero-001"));

    // Scroll virtualized list down smoothly without errors
    await app.scroll("id:lit-bookshelf-list", 600);
    await app.waitFor("id:lit-bookshelf-list");
  });
});
