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

  test("handles deeply nested trees without stack overflow and guards cyclic references", () => {
    let cur: KnowledgeNode = { id: "leaf", kind: "note", title: "Leaf", path: "deep/Leaf.md" };
    for (let i = 4999; i >= 0; i -= 1) {
      cur = { id: `f-${i}`, kind: "folder", title: `L${i}`, path: `L${i}`, children: [cur] };
    }
    const flatDeep = flattenNotes([cur]);
    expect(flatDeep.length).toBe(1);
    expect(flatDeep[0]?.path).toBe("deep/Leaf.md");

    const flatDeepFolder = flattenNotesWithFolder([cur]);
    expect(flatDeepFolder.length).toBe(1);
    expect(flatDeepFolder[0]?.node.path).toBe("deep/Leaf.md");
    expect(flatDeepFolder[0]?.folderLabel.startsWith("L0 / L1 / ")).toBe(true);
    expect(flatDeepFolder[0]?.folderLabel.endsWith(" / L4999")).toBe(true);

    // Cyclic folder reference must terminate cleanly
    const cyclicChildren: KnowledgeNode[] = [];
    const cyclicFolder: KnowledgeNode = {
      id: "cycle",
      kind: "folder",
      title: "Cycle",
      path: "Cycle",
      children: cyclicChildren,
    };
    const innerNote: KnowledgeNode = { id: "n-in", kind: "note", title: "Inside", path: "Cycle/Inside.md" };
    cyclicChildren.push(innerNote, cyclicFolder);

    expect(flattenNotes([cyclicFolder]).map((n) => n.path)).toEqual(["Cycle/Inside.md"]);
    expect(flattenNotesWithFolder([cyclicFolder]).map((e) => e.node.path)).toEqual(["Cycle/Inside.md"]);
  });
});
