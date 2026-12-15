import { expect, test } from "nsh/test";
import { buildQuickCaptureNote, extractDoi } from "./QuickCaptureWindow";

test("extractDoi parses clean DOI from pasted literature excerpts and strips trailing punctuation", () => {
  expect(extractDoi("See Budden et al., 10.1038/s41579-023-00874-1. Key finding.")).toBe(
    "10.1038/s41579-023-00874-1",
  );
  expect(extractDoi("https://doi.org/10.1101/2025.01.12.632100)")).toBe(
    "10.1101/2025.01.12.632100",
  );
  expect(extractDoi("Just a quick RNA-seq normalization idea without DOI")).toBeNull();
});

test("buildQuickCaptureNote generates inbox markdown path, DOI metadata, and tags", () => {
  const fixedDate = new Date(2026, 11, 16, 9, 5, 7);
  const withDoi = buildQuickCaptureNote(
    "Gut-lung SCFA axis insight\nDOI: 10.1038/s41579-023-00874-1\nFollow up with DESeq2",
    fixedDate,
  );
  expect(withDoi.path).toBe("inbox/capture-20261216-090507.md");
  expect(withDoi.title).toBe("Gut-lung SCFA axis insight");
  expect(withDoi.doi).toBe("10.1038/s41579-023-00874-1");
  expect(withDoi.tags).toEqual(["quick-capture", "doi"]);
  expect(withDoi.content).toContain("DOI: `10.1038/s41579-023-00874-1`");
  expect(withDoi.content).toContain("Follow up with DESeq2");

  const ideaOnly = buildQuickCaptureNote("Test whether batch correction preserves rare cell states", fixedDate);
  expect(ideaOnly.doi).toBeNull();
  expect(ideaOnly.tags).toEqual(["quick-capture"]);
  expect(ideaOnly.content).not.toContain("DOI:");
});
