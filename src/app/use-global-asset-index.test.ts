import { expect, test } from "nsh/test";
import type { DroneClient, WorkspaceEntry } from "../client";
import {
  extractActiveMention,
  filterMentionsForProject,
  formatMentionsForPrompt,
  GlobalAssetIndexCache,
  isLibraryScriptPath,
  parseMentionQuery,
  queryGlobalAssets,
} from "./use-global-asset-index";

function createMockClient(options?: { withSearchFiles?: boolean; failSearchFiles?: boolean }): DroneClient {
  return {
    workspace: {
      ...(options?.withSearchFiles
        ? {
            searchFiles: async (_cwd: string, q: string) => {
              if (options.failSearchFiles) throw new Error("RPC not supported");
              return [
                { path: "results/deseq2_volcano.png", name: "deseq2_volcano.png", size: 42000 },
                { path: "scripts/run_deseq2.R", name: "run_deseq2.R", size: 1200 },
              ].filter((f) => !q || f.path.toLowerCase().includes(q.toLowerCase()));
            },
          }
        : {}),
      listFiles: async () => [],
      readFile: async () => "",
      writeFile: async () => {},
      diff: async () => ({ path: "", before: "", after: "" }),
    },
    knowledge: {
      tree: async () => [
        {
          id: "folder-lib",
          path: "Library",
          title: "Library",
          kind: "folder",
          children: [
            {
              id: "script-1",
              path: "Library/Scripts/volcano_plot.R",
              title: "volcano_plot.R",
              kind: "note",
              tags: ["r", "plot"],
            },
            {
              id: "handbook-1",
              path: "Library/Handbooks/DESeq2_Manual.md",
              title: "DESeq2 手册",
              kind: "note",
              tags: ["handbook"],
            },
          ],
        },
        {
          id: "note-1",
          path: "Notes/RNA_Batch_Effect.md",
          title: "RNA 批次效应排查",
          kind: "note",
          tags: ["rna-seq"],
        },
      ],
      search: async (q: string) => {
        if (q.toLowerCase().includes("deseq2")) {
          return [
            {
              path: "Library/Handbooks/DESeq2_Manual.md",
              title: "DESeq2 手册",
              content: "# DESeq2\nStandard differential expression workflow for RNA-seq.",
              updatedAt: 100,
              tags: ["handbook"],
            },
          ];
        }
        return [];
      },
      read: async () => ({ path: "", title: "", content: "", updatedAt: 0, tags: [] }),
      applyPatch: async () => ({ path: "", before: "", after: "" }),
      createNote: async () => ({ path: "", title: "", content: "", updatedAt: 0, tags: [] }),
      listVaults: async () => [],
      bindVault: async () => ({ id: "v1", name: "v1", path: "/v", noteCount: 0, active: true }),
      runTidy: async () => ({ scanned: 0, fixed: 0, warnings: [] }),
      listProposals: async () => [],
      previewProposal: async () => ({ id: "", title: "", diff: "" }),
      resolveProposal: async () => ({ id: "", decision: "accept", applied: true }),
    },
    literature: {
      search: async (q: string) =>
        q.toLowerCase().includes("wang")
          ? [
              {
                id: "p-wang-2024",
                title: "Single-cell RNA-seq batch correction at scale",
                authors: "Wang et al.",
                journal: "Nature Methods",
                year: 2024,
                doi: "10.1038/s41592-024-0001",
                verification: "verified",
                abstractZh: "提出单细胞批次校正方法。",
                abstractEn: "A scalable batch correction method.",
                previewKind: "pdf",
                previewPath: "/papers/wang2024.pdf",
                managedPath: "/papers/wang2024.pdf",
              },
            ]
          : [],
      list: async () => [
        {
          id: "p-wang-2024",
          title: "Single-cell RNA-seq batch correction at scale",
          authors: "Wang et al.",
          journal: "Nature Methods",
          year: 2024,
          doi: "10.1038/s41592-024-0001",
          verification: "verified",
          abstractZh: "提出单细胞批次校正方法。",
          abstractEn: "A scalable batch correction method.",
          previewKind: "pdf",
          previewPath: "/papers/wang2024.pdf",
        },
      ],
      inspect: async () => { throw new Error("unused"); },
      previewUrl: async () => "",
      importRecord: async () => { throw new Error("unused"); },
      translateSelection: async () => ({ translated: "", model: "" }),
      askAboutPaper: async () => ({ answer: "", citations: [] }),
      institutionStatus: async () => ({ loggedIn: false }),
      toggleInstitutionLogin: async () => ({ loggedIn: false }),
    },
    ops: {
      listJobs: async () => [
        { id: "j-done", hostId: "slurm-1", projectDir: "/research/rna", name: "qc_fastp", state: "succeeded", progress: 100, elapsed: "3m", finished: 200 },
        { id: "j-run", hostId: "slurm-1", projectDir: "/research/rna", name: "deseq2_run", state: "running", progress: 55, elapsed: "1m", started: 300 },
        { id: "j-other", hostId: "slurm-1", projectDir: "/research/other", name: "secret_other", state: "running", progress: 80, elapsed: "2m", started: 400, logSnippet: "OTHER_SECRET_LOG" },
        { id: "j-unscoped", hostId: "slurm-1", cwd: "/scratch/remote", name: "legacy_unscoped", state: "running", progress: 90, elapsed: "4m", started: 500 },
      ],
    } as unknown as DroneClient["ops"],
  } as unknown as DroneClient;
}

test("parseMentionQuery and extractActiveMention handle all 5 prefixes and free queries", () => {
  expect(parseMentionQuery("file:results/a.tsv")).toEqual({ kind: "file", query: "results/a.tsv", raw: "file:results/a.tsv" });
  expect(parseMentionQuery("note:DESeq2")).toEqual({ kind: "note", query: "DESeq2", raw: "note:DESeq2" });
  expect(parseMentionQuery("paper:Wang")).toEqual({ kind: "paper", query: "Wang", raw: "paper:Wang" });
  expect(parseMentionQuery("script:volcano")).toEqual({ kind: "script", query: "volcano", raw: "script:volcano" });
  expect(parseMentionQuery("job:slurm")).toEqual({ kind: "job", query: "slurm", raw: "job:slurm" });
  expect(parseMentionQuery("DESeq2")).toEqual({ kind: null, query: "DESeq2", raw: "DESeq2" });

  const match = extractActiveMention("请帮我分析 @paper:Wang");
  expect(match?.start).toBe(6);
  expect(match?.parsed).toEqual({ kind: "paper", query: "Wang", raw: "paper:Wang" });
  expect(extractActiveMention("email@domain.com")).toBeNull();
});

test("queryGlobalAssets pins Library/Scripts into dedicated script group and ranks running jobs first", async () => {
  expect(isLibraryScriptPath("Library/Scripts/volcano_plot.R")).toBe(true);
  expect(isLibraryScriptPath("Notes/volcano.md")).toBe(false);

  const client = createMockClient({ withSearchFiles: true });
  const cache = new GlobalAssetIndexCache(10_000);
  const res = await queryGlobalAssets({ client, cwd: "/research/rna", query: "", cache });

  expect(res.usedFallbackFiles).toBe(false);
  expect(res.groups.map((g) => g.kind)).toEqual(["script", "note", "paper", "file", "job"]);
  expect(res.groups[0]!.items[0]!.path).toBe("Library/Scripts/volcano_plot.R");
  // Notes must NOT duplicate Library/Scripts
  const noteGroup = res.groups.find((g) => g.kind === "note")!;
  expect(noteGroup.items.some((i) => isLibraryScriptPath(i.path ?? ""))).toBe(false);
  expect(noteGroup.items.find((i) => i.path?.includes("DESeq2_Manual"))?.meta?.noteKind).toBe("handbook");
  // Running job must come before succeeded job; other-project and unscoped jobs must be excluded
  const jobGroup = res.groups.find((g) => g.kind === "job")!;
  expect(jobGroup.items.map((i) => i.id)).toEqual(["job:j-run", "job:j-done"]);
  expect(jobGroup.items.some((i) => i.summary?.includes("OTHER_SECRET_LOG"))).toBe(false);

  // Empty cwd MUST fail-closed and exclude all jobs
  const noCwdRes = await queryGlobalAssets({ client, cwd: "", query: "", kind: "job", cache: new GlobalAssetIndexCache(10_000) });
  expect(noCwdRes.items).toEqual([]);
});

test("queryGlobalAssets gracefully falls back to workspaceFiles when workspace.searchFiles is missing or fails", async () => {
  const workspaceFiles: WorkspaceEntry[] = [
    { name: "counts.tsv", path: "/research/counts.tsv", kind: "file" },
    { name: "notes", path: "/research/notes", kind: "dir" },
  ];

  const legacyClient = createMockClient({ withSearchFiles: false });
  const resMissing = await queryGlobalAssets({
    client: legacyClient,
    cwd: "/research",
    workspaceFiles,
    kind: "file",
    query: "counts",
  });
  expect(resMissing.usedFallbackFiles).toBe(true);
  expect(resMissing.items.length).toBe(1);
  expect(resMissing.items[0]!.label).toBe("counts.tsv");

  const failingClient = createMockClient({ withSearchFiles: true, failSearchFiles: true });
  const resFailed = await queryGlobalAssets({
    client: failingClient,
    cwd: "/research",
    workspaceFiles,
    kind: "file",
    query: "counts",
  });
  expect(resFailed.usedFallbackFiles).toBe(true);
  expect(resFailed.items[0]!.path).toBe("/research/counts.tsv");
});

test("formatMentionsForPrompt appends structured referenced assets block", () => {
  const out = formatMentionsForPrompt(
    [
      {
        id: "paper:p1",
        kind: "paper",
        label: "Single-cell RNA-seq",
        path: "/papers/wang2024.pdf",
        meta: { authors: "Wang et al.", year: 2024, doi: "10.1038/x", annotationCount: 3 },
      },
      {
        id: "script:s1",
        kind: "script",
        label: "volcano_plot.R",
        path: "Library/Scripts/volcano_plot.R",
      },
    ],
    "请对比这篇论文并运行火山图脚本",
  );
  expect(out).toContain("[Referenced Assets]");
  expect(out).toContain("@paper:Single-cell RNA-seq");
  expect(out).toContain("annotations=3");
  expect(out).toContain("@script:volcano_plot.R (path=Library/Scripts/volcano_plot.R)");

  // Cross-project job mentions are stripped when formatting for a different or empty project
  const jobRefA = { id: "job:a", kind: "job" as const, label: "jobA", projectDir: "/research/a", summary: "SECRET_LOG_A" };
  const jobRefB = { id: "job:b", kind: "job" as const, label: "jobB", projectDir: "/research/b", summary: "OK_LOG_B" };
  expect(filterMentionsForProject([jobRefA, jobRefB], "/research/b").map((r) => r.id)).toEqual(["job:b"]);
  expect(filterMentionsForProject([jobRefA, jobRefB], "")).toEqual([]);
  const filteredOut = formatMentionsForPrompt([jobRefA, jobRefB], "run", { targetProjectDir: "/research/b" });
  expect(filteredOut).toContain("OK_LOG_B");
  expect(filteredOut).not.toContain("SECRET_LOG_A");
  expect(formatMentionsForPrompt([jobRefA], "run", { targetProjectDir: "" })).toBe("run");
});

test("GlobalAssetIndexCache actively deletes expired entries and enforces strict LRU capacity", () => {
  const cache = new GlobalAssetIndexCache(1_000, 3);
  cache.set("k1", "v1", 100);
  cache.set("k2", "v2", 200);
  cache.set("k3", "v3", 300);
  expect(cache.size).toBe(3);

  // Reading k1 promotes it in LRU order so k2 becomes the least-recently-used key
  expect(cache.get<string>("k1", 400)).toBe("v1");
  cache.set("k4", "v4", 450);
  expect(cache.size).toBe(3);
  expect(cache.get<string>("k2", 460)).toBeNull();
  expect(cache.get<string>("k1", 460)).toBe("v1");
  expect(cache.get<string>("k3", 460)).toBe("v3");
  expect(cache.get<string>("k4", 460)).toBe("v4");

  // Once TTL elapses, reading any key actively evicts all expired entries so size drops to 0
  expect(cache.get<string>("k1", 2_000)).toBeNull();
  expect(cache.size).toBe(0);

  // Writing a fresh entry after partial expiration evicts expired entries before enforcing cap
  cache.set("old1", 1, 100);
  cache.set("old2", 2, 100);
  cache.set("fresh", 3, 900);
  expect(cache.size).toBe(3);
  cache.set("newest", 4, 1_200);
  expect(cache.size).toBe(2);
  expect(cache.get<number>("old1", 1_200)).toBeNull();
  expect(cache.get<number>("fresh", 1_200)).toBe(3);
  expect(cache.get<number>("newest", 1_200)).toBe(4);

  // Default cap (<= 64) bounds size under heavy churn
  const defaultCache = new GlobalAssetIndexCache(10_000);
  for (let i = 0; i < 120; i += 1) {
    defaultCache.set(`item-${i}`, i, 1_000 + i);
  }
  expect(defaultCache.size).toBeLessThanOrEqual(64);
  expect(defaultCache.get<number>("item-0", 2_000)).toBeNull();
  expect(defaultCache.get<number>("item-119", 2_000)).toBe(119);

  // Non-finite or non-positive ttlMs / maxEntries / now never bypass TTL or 64-entry cap
  const nanTtl = new GlobalAssetIndexCache(Number.NaN);
  nanTtl.set("k", 1, 1_000);
  expect(nanTtl.size).toBe(0);
  expect(nanTtl.get<number>("k", 1_001)).toBeNull();

  const negTtl = new GlobalAssetIndexCache(-100);
  negTtl.set("k", 1, 1_000);
  expect(negTtl.size).toBe(0);

  const nanCap = new GlobalAssetIndexCache(15_000, Number.NaN);
  for (let i = 0; i < 200; i += 1) nanCap.set(`k-${i}`, i, 1_000);
  expect(nanCap.size).toBeLessThanOrEqual(64);

  const infCap = new GlobalAssetIndexCache(15_000, Number.POSITIVE_INFINITY);
  for (let i = 0; i < 100; i += 1) infCap.set(`k-${i}`, i, 1_000);
  expect(infCap.size).toBeLessThanOrEqual(64);

  // NaN `now` falls back to Date.now() instead of disabling expiry
  const validCache = new GlobalAssetIndexCache(1_000, 4);
  validCache.set("live", "ok", Number.NaN);
  expect(validCache.get<string>("live", Number.NaN)).toBe("ok");
});
