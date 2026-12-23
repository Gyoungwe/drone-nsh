import { describe, expect, test } from "nsh/test";
import type { KnowledgeNode } from "../../client";
import { flattenNotes, flattenNotesWithFolder } from "./notes";

const SAMPLE_TREE: readonly KnowledgeNode[] = [
  { id: "n-root", kind: "note", title: "Home", path: "Home.md" },
  {
    id: "f-bio",
    kind: "folder",
    title: "Bio",
    path: "Bio",
    children: [
      { id: "n-rna", kind: "note", title: "RNA-seq", path: "Bio/RNA-seq.md", tags: ["omics"] },
      {
        id: "f-empty",
        kind: "folder",
        title: "Empty",
        path: "Bio/Empty",
        children: [],
      },
      {
        id: "f-sub",
        kind: "folder",
        title: "SingleCell",
        path: "Bio/SingleCell",
        children: [
          { id: "n-scvi", kind: "note", title: "scVI", path: "Bio/SingleCell/scVI.md" },
        ],
      },
    ],
  },
];

describe("knowledge notes tree flattening", () => {
  test("flattenNotes returns only note nodes in depth-first order", () => {
    expect(flattenNotes([])).toEqual([]);
    expect(flattenNotes(SAMPLE_TREE).map((n) => n.path)).toEqual([
      "Home.md",
      "Bio/RNA-seq.md",
      "Bio/SingleCell/scVI.md",
    ]);
  });

  test("flattenNotesWithFolder joins ancestor folder titles with slash delimiter", () => {
    expect(flattenNotesWithFolder(SAMPLE_TREE).map((entry) => ({
      path: entry.node.path,
      folderLabel: entry.folderLabel,
    }))).toEqual([
      { path: "Home.md", folderLabel: "" },
      { path: "Bio/RNA-seq.md", folderLabel: "Bio" },
      { path: "Bio/SingleCell/scVI.md", folderLabel: "Bio / SingleCell" },
    ]);
  });
});
