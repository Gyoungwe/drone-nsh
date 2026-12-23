import { describe, expect, test } from "nsh/test";
import {
  formatBytes,
  formatBytesCompact,
  formatElapsedDuration,
  normalizeScopePath,
  pad2,
  pathBasename,
} from "./format";

describe("src/lib/format shared helpers", () => {
  test("pad2 pads single digits with leading zero and preserves multi-digit values", () => {
    expect(pad2(0)).toBe("00");
    expect(pad2(7)).toBe("07");
    expect(pad2(12)).toBe("12");
    expect(pad2(105)).toBe("105");
  });

  test("formatBytes and formatBytesCompact handle invalid, small, KB, MB, and GB sizes", () => {
    expect(formatBytes(undefined)).toBe("");
    expect(formatBytes(-5)).toBe("");
    expect(formatBytes(Number.NaN)).toBe("");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(2.5 * 1024 * 1024)).toBe("2.5 MB");
    expect(formatBytes(1.25 * 1024 * 1024 * 1024)).toBe("1.25 GB");

    expect(formatBytesCompact(0)).toBe("0 B");
    expect(formatBytesCompact(-1)).toBe("0 B");
    expect(formatBytesCompact(1536)).toBe("1.5 KB");
    expect(formatBytesCompact(2.5 * 1024 * 1024)).toBe("2.50 MB");
  });

  test("formatElapsedDuration matches dashboard timing format boundaries", () => {
    expect(formatElapsedDuration(0)).toBe("0s");
    expect(formatElapsedDuration(-100)).toBe("0s");
    expect(formatElapsedDuration(Number.NaN)).toBe("0s");
    expect(formatElapsedDuration(Number.POSITIVE_INFINITY)).toBe("0s");
    expect(formatElapsedDuration(4200)).toBe("4.2s");
    expect(formatElapsedDuration(45_000)).toBe("45s");
    expect(formatElapsedDuration(120_000)).toBe("2m");
    expect(formatElapsedDuration(125_000)).toBe("2m 5s");
    expect(formatElapsedDuration(3_600_000)).toBe("1h");
    expect(formatElapsedDuration(4_500_000)).toBe("1h 15m");
  });

  test("pathBasename handles POSIX, Windows, trailing slashes, and option variants", () => {
    expect(pathBasename("/a/b/c.txt")).toBe("c.txt");
    expect(pathBasename("/a/b/")).toBe("b");
    expect(pathBasename("C:\\foo\\bar\\baz.md")).toBe("baz.md");
    expect(pathBasename("C:\\foo\\bar\\")).toBe("bar");
    expect(pathBasename("C:\\foo/bar\\数据.tsv")).toBe("数据.tsv");
    expect(pathBasename("C:\\")).toBe("C:");
    expect(pathBasename("plain.txt")).toBe("plain.txt");
    expect(pathBasename("/")).toBe("/");
    expect(pathBasename("///")).toBe("///");
    expect(pathBasename("")).toBe("");

    // Options for callers that preserve trailing-slash semantics or empty fallback
    expect(pathBasename("a/b/", { stripTrailing: false, fallback: "empty" })).toBe("");
    expect(pathBasename("a\\b\\", { stripTrailing: false, fallback: "empty" })).toBe("");
    expect(pathBasename("a/b/", { stripTrailing: false })).toBe("a/b/");
    expect(pathBasename("/", { fallback: "empty" })).toBe("");
    expect(pathBasename("///", { fallback: "empty" })).toBe("");
    expect(pathBasename("/Users/test/project/", { fallback: "empty" })).toBe("project");
  });

  test("normalizeScopePath unifies Windows/UNC, preserves POSIX case, and supports macOS /private folding", () => {
    expect(normalizeScopePath(" /Research/Atlas/// ")).toBe("/Research/Atlas");
    expect(normalizeScopePath("/a//b/./c/")).toBe("/a/b/c");
    expect(normalizeScopePath("/a/b/../c")).toBe("/a/c");
    expect(normalizeScopePath("C:\\Research\\Atlas\\")).toBe("c:/research/atlas");
    expect(normalizeScopePath("\\\\Server\\Share\\Atlas\\")).toBe("//server/share/atlas");

    // macOS /private/* folding option
    expect(normalizeScopePath("/private/var/folders/x")).toBe("/private/var/folders/x");
    expect(normalizeScopePath("/private/var/folders/x", { foldMacPrivate: true })).toBe("/var/folders/x");
    expect(normalizeScopePath("/private/tmp/work/", { foldMacPrivate: true })).toBe("/tmp/work");
    expect(normalizeScopePath("/private/etc/hosts", { foldMacPrivate: true })).toBe("/etc/hosts");
    expect(normalizeScopePath("/Work/Proj", { caseInsensitive: true })).toBe("/work/proj");

    // Reject invalid / relative / traversal / control / tilde paths
    expect(normalizeScopePath("")).toBe("");
    expect(normalizeScopePath(null)).toBe("");
    expect(normalizeScopePath(undefined)).toBe("");
    expect(normalizeScopePath("~")).toBe("");
    expect(normalizeScopePath("~/proj")).toBe("");
    expect(normalizeScopePath("relative/path")).toBe("");
    expect(normalizeScopePath("C:")).toBe("");
    expect(normalizeScopePath("\\work")).toBe("");
    expect(normalizeScopePath("\\\\work")).toBe("");
    expect(normalizeScopePath("/../escape")).toBe("");
    expect(normalizeScopePath("/bad\0path")).toBe("");
  });
});
