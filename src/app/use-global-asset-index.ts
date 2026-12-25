import { effect, signal } from "nsh";
import { flattenNotes } from "../screens/knowledge/notes";
import { filterJobsForProject, isSameProjectScope, normalizeScopePath } from "./job-project-scope";
import type { ComputeJob, DroneClient, KnowledgeDocument, KnowledgeNode, LiteratureRecord, ProjectSpace, SessionSummary, WorkspaceEntry } from "../client";

export type MentionAssetKind = "file" | "note" | "paper" | "script" | "job";
export const MENTION_ASSET_KINDS: readonly MentionAssetKind[] = ["script", "note", "paper", "file", "job"];

export interface MentionReference {
  readonly id: string;
  readonly kind: MentionAssetKind;
  readonly label: string;
  readonly subtitle?: string;
  readonly path?: string;
  readonly projectDir?: string;
  readonly summary?: string;
  readonly badge?: string;
  readonly meta?: {
    readonly noteKind?: "note" | "handbook";
    readonly authors?: string;
    readonly year?: number;
    readonly doi?: string;
    readonly annotationCount?: number;
    readonly jobState?: ComputeJob["state"];
    readonly hostId?: string;
    readonly size?: number;
  };
}
export interface ParsedMentionQuery { readonly kind: MentionAssetKind | null; readonly query: string; readonly raw: string }
export interface ActiveMentionMatch { readonly start: number; readonly end: number; readonly raw: string; readonly parsed: ParsedMentionQuery }
export interface MentionAssetGroup { readonly kind: MentionAssetKind; readonly items: readonly MentionReference[] }
export interface GlobalAssetSearchResult { readonly groups: readonly MentionAssetGroup[]; readonly items: readonly MentionReference[]; readonly usedFallbackFiles: boolean }

const DEFAULT_MAX_CACHE_ENTRIES = 64;

export class GlobalAssetIndexCache {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly buckets = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(ttlMs = 15_000, maxEntries = DEFAULT_MAX_CACHE_ENTRIES) {
    this.ttlMs = Number.isFinite(ttlMs) ? Math.max(0, ttlMs) : 0;
    this.maxEntries = Number.isFinite(maxEntries)
      ? Math.max(1, Math.floor(maxEntries))
      : DEFAULT_MAX_CACHE_ENTRIES;
  }

  get size(): number {
    return this.buckets.size;
  }

  pruneExpired(now = Date.now()): number {
    const ts = Number.isFinite(now) ? now : Date.now();
    let removed = 0;
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.expiresAt <= ts) {
        this.buckets.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  get<T>(key: string, now = Date.now()): T | null {
    const ts = Number.isFinite(now) ? now : Date.now();
    this.pruneExpired(ts);
    const hit = this.buckets.get(key);
    if (!hit) return null;
    // Promote on read to preserve strict LRU eviction order
    this.buckets.delete(key);
    this.buckets.set(key, hit);
    return hit.value as T;
  }

  set<T>(key: string, value: T, now = Date.now()): void {
    const ts = Number.isFinite(now) ? now : Date.now();
    this.pruneExpired(ts);
    if (this.buckets.has(key)) this.buckets.delete(key);
    if (this.ttlMs <= 0) return;
    while (this.buckets.size >= this.maxEntries) {
      const oldest = this.buckets.keys().next().value;
      if (oldest === undefined) break;
      this.buckets.delete(oldest);
    }
    this.buckets.set(key, { value, expiresAt: ts + this.ttlMs });
  }

  clear(): void {
    this.buckets.clear();
  }
}

const PREFIX_RE = /^(file|note|paper|script|job):(.*)$/i;

export function parseMentionQuery(raw: string): ParsedMentionQuery {
  const m = raw.match(PREFIX_RE);
  return m
    ? { kind: m[1]!.toLowerCase() as MentionAssetKind, query: (m[2] ?? "").trim(), raw }
    : { kind: null, query: raw.trim(), raw };
}

export function extractActiveMention(draft: string): ActiveMentionMatch | null {
  const m = draft.match(/(?:^|\s)@([^\s@]*)$/);
  if (!m || m.index === undefined) return null;
  const start = m.index + m[0].lastIndexOf("@");
  const raw = m[1] ?? "";
  return { start, end: draft.length, raw, parsed: parseMentionQuery(raw) };
}

export function isLibraryScriptPath(path: string): boolean {
  return /(?:^|\/)library\/scripts\//i.test(path.replaceAll("\\", "/").replace(/^\.?\//, ""));
}

function isHandbookPath(path: string, tags?: readonly string[]): boolean {
  return /handbook|manual|手册/i.test(path) || (tags ?? []).some((t) => /handbook|manual|手册/i.test(t));
}

function extractSummary(content: string | undefined): string | undefined {
  if (!content) return undefined;
  const line = content.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith("#") && !l.startsWith("---"));
  return line ? (line.length > 110 ? `${line.slice(0, 107)}…` : line) : undefined;
}

const matchesText = (haystack: string, needle: string) => !needle || haystack.toLowerCase().includes(needle.toLowerCase());

export interface GlobalAssetQueryInput {
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly workspaceFiles?: readonly WorkspaceEntry[];
  readonly sessions?: readonly SessionSummary[];
  readonly projects?: readonly ProjectSpace[];
  readonly query: string;
  readonly kind?: MentionAssetKind | null;
  readonly limitPerGroup?: number;
  readonly cache?: GlobalAssetIndexCache;
}

async function queryFiles(input: GlobalAssetQueryInput, limit: number): Promise<{ items: MentionReference[]; usedFallback: boolean }> {
  const q = input.query.trim();
  const key = `file:${input.cwd ?? ""}:${q.toLowerCase()}`;
  const cached = input.cache?.get<MentionReference[]>(key);
  if (cached) return { items: cached.slice(0, limit), usedFallback: false };

  if (input.client?.workspace.searchFiles && input.cwd) {
    try {
      const hits = await input.client.workspace.searchFiles(input.cwd, q, limit);
      const refs: MentionReference[] = hits.slice(0, limit).map((e) => ({
        id: `file:${e.path}`,
        kind: "file",
        label: e.name || e.path.split("/").pop() || e.path,
        subtitle: e.path,
        path: e.path,
        meta: { size: e.size },
      }));
      input.cache?.set(key, refs);
      return { items: refs, usedFallback: false };
    } catch {
      // Graceful degradation to workspaceFiles
    }
  }

  const fallback: MentionReference[] = (input.workspaceFiles ?? [])
    .filter((e) => e.kind === "file" && matchesText(`${e.name} ${e.path}`, q))
    .slice(0, limit)
    .map((e) => ({ id: `file:${e.path}`, kind: "file", label: e.name, subtitle: e.path, path: e.path }));
  return { items: fallback, usedFallback: true };
}

async function queryKnowledgeAndScripts(
  input: GlobalAssetQueryInput,
  wantNotes: boolean,
  wantScripts: boolean,
  limit: number,
): Promise<{ notes: MentionReference[]; scripts: MentionReference[] }> {
  if (!input.client?.knowledge || (!wantNotes && !wantScripts)) return { notes: [], scripts: [] };
  const q = input.query.trim();
  let tree = input.cache?.get<KnowledgeNode[]>("knowledge:tree") ?? null;
  if (!tree) {
    try { tree = await input.client.knowledge.tree(); input.cache?.set("knowledge:tree", tree); } catch { tree = []; }
  }
  let searchDocs: KnowledgeDocument[] = [];
  if (q) {
    try { searchDocs = await input.client.knowledge.search(q); } catch { searchDocs = []; }
  }
  const docByPath = new Map(searchDocs.map((d) => [d.path, d]));
  const seen = new Set<string>();
  const notes: MentionReference[] = [];
  const scripts: MentionReference[] = [];

  const pushRef = (path: string, title: string, tags?: readonly string[], doc?: KnowledgeDocument) => {
    if (seen.has(path)) return;
    seen.add(path);
    if (!matchesText(`${title} ${path} ${(tags ?? []).join(" ")} ${doc?.content ?? ""}`, q)) return;
    const summary = extractSummary(doc?.content);
    const label = title || path.split("/").pop() || path;
    if (isLibraryScriptPath(path)) {
      if (wantScripts) scripts.push({ id: `script:${path}`, kind: "script", label, subtitle: path, path, summary, badge: "Script" });
    } else if (wantNotes) {
      const handbook = isHandbookPath(path, tags);
      notes.push({ id: `note:${path}`, kind: "note", label, subtitle: path, path, summary, badge: handbook ? "手册" : "笔记", meta: { noteKind: handbook ? "handbook" : "note" } });
    }
  };

  for (const doc of searchDocs) pushRef(doc.path, doc.title, doc.tags, doc);
  for (const node of flattenNotes(tree)) pushRef(node.path, node.title, node.tags, docByPath.get(node.path));
  return { notes: notes.slice(0, limit), scripts: scripts.slice(0, limit) };
}

async function queryPapers(input: GlobalAssetQueryInput, limit: number): Promise<MentionReference[]> {
  if (!input.client?.literature) return [];
  const q = input.query.trim();
  let records: LiteratureRecord[] = [];
  if (q) {
    try { records = await input.client.literature.search(q); } catch { records = []; }
  }
  if (records.length === 0) {
    let cached = input.cache?.get<LiteratureRecord[]>("literature:list") ?? null;
    if (!cached) {
      try { cached = await input.client.literature.list(); input.cache?.set("literature:list", cached); } catch { cached = []; }
    }
    records = cached.filter((p) => matchesText(`${p.title} ${p.authors} ${p.year} ${p.doi} ${p.journal}`, q));
  }
  return records.slice(0, limit).map((p) => ({
    id: `paper:${p.id}`,
    kind: "paper",
    label: p.title,
    subtitle: [p.authors, p.year ? String(p.year) : "", p.doi].filter(Boolean).join(" · "),
    path: p.managedPath || p.sourcePath || p.previewPath,
    summary: p.abstractZh || p.abstractEn || undefined,
    badge: p.year ? String(p.year) : undefined,
    meta: { authors: p.authors, year: p.year, doi: p.doi },
  }));
}

async function queryJobs(input: GlobalAssetQueryInput, limit: number): Promise<MentionReference[]> {
  if (!input.client?.ops) return [];
  const q = input.query.trim();
  const scopeKey = normalizeScopePath(input.cwd);
  if (!scopeKey) return [];
  const cacheKey = `ops:jobs:${scopeKey}`;
  let jobs = input.cache?.get<ComputeJob[]>(cacheKey) ?? null;
  if (!jobs) {
    try {
      jobs = await input.client.ops.listJobs({ projectDir: input.cwd!.trim() });
      input.cache?.set(cacheKey, jobs);
    } catch { jobs = []; }
  }
  const scoped = filterJobsForProject(jobs, input.cwd, input.sessions ?? [], input.projects ?? []);
  const rank = (s: ComputeJob["state"]) => (s === "running" ? 0 : s === "queued" ? 1 : 2);
  return scoped
    .filter((j) => matchesText(`${j.name} ${j.id} ${j.state} ${j.command ?? ""} ${j.hostId}`, q))
    .slice()
    .sort((a, b) => rank(a.state) - rank(b.state) || (b.finished ?? b.started ?? 0) - (a.finished ?? a.started ?? 0))
    .slice(0, limit)
    .map((j) => ({
      id: `job:${j.id}`,
      kind: "job",
      label: j.name || j.id,
      subtitle: [j.state, j.elapsed, j.hostId].filter(Boolean).join(" · "),
      projectDir: input.cwd!.trim(),
      summary: j.logSnippet || j.command,
      badge: j.state,
      meta: { jobState: j.state, hostId: j.hostId },
    }));
}

export async function queryGlobalAssets(input: GlobalAssetQueryInput): Promise<GlobalAssetSearchResult> {
  const limit = input.limitPerGroup ?? 8;
  const target = input.kind ?? null;
  const want = (k: MentionAssetKind) => target === null || target === k;

  const [fileRes, knowledgeRes, papers, jobs] = await Promise.all([
    want("file") ? queryFiles(input, target === "file" ? Math.max(limit, 20) : limit) : Promise.resolve({ items: [], usedFallback: false }),
    queryKnowledgeAndScripts(input, want("note"), want("script"), limit),
    want("paper") ? queryPapers(input, limit) : Promise.resolve([]),
    want("job") ? queryJobs(input, limit) : Promise.resolve([]),
  ]);

  const byKind: Record<MentionAssetKind, MentionReference[]> = {
    script: knowledgeRes.scripts,
    note: knowledgeRes.notes,
    paper: papers,
    file: fileRes.items,
    job: jobs,
  };
  const groups: MentionAssetGroup[] = MENTION_ASSET_KINDS.filter((k) => byKind[k].length > 0).map((kind) => ({ kind, items: byKind[kind] }));
  return { groups, items: groups.flatMap((g) => g.items), usedFallbackFiles: fileRes.usedFallback };
}

/** Drop job mentions (or any mention tagged with a projectDir) that do not belong to `targetProjectDir`. */
export function filterMentionsForProject(
  refs: readonly MentionReference[],
  targetProjectDir: string | null | undefined,
): MentionReference[] {
  const hasTarget = Boolean(normalizeScopePath(targetProjectDir));
  return refs.filter((ref) => {
    if (ref.projectDir) return hasTarget && isSameProjectScope(ref.projectDir, targetProjectDir);
    if (ref.kind === "job") return false;
    return true;
  });
}

export function formatMentionsForPrompt(
  refs: readonly MentionReference[],
  text: string,
  options?: { readonly targetProjectDir?: string },
): string {
  const scoped = options?.targetProjectDir !== undefined
    ? filterMentionsForProject(refs, options.targetProjectDir)
    : refs;
  if (scoped.length === 0) return text;
  const lines = scoped.map((ref) => {
    const details = [
      ref.path ? `path=${ref.path}` : "",
      ref.meta?.authors ? `authors=${ref.meta.authors}` : "",
      ref.meta?.year ? `year=${ref.meta.year}` : "",
      ref.meta?.doi ? `doi=${ref.meta.doi}` : "",
      ref.meta?.annotationCount !== undefined ? `annotations=${ref.meta.annotationCount}` : "",
      ref.meta?.jobState ? `state=${ref.meta.jobState}` : "",
    ].filter(Boolean);
    const detailStr = details.length > 0 ? ` (${details.join(", ")})` : "";
    const summaryStr = ref.summary ? ` — ${ref.summary}` : "";
    return `- @${ref.kind}:${ref.label}${detailStr}${summaryStr}`;
  });
  const block = `[Referenced Assets]\n${lines.join("\n")}`;
  return text.trim().length > 0 ? `${text.trimEnd()}\n\n${block}` : block;
}

export interface UseGlobalAssetIndexOptions {
  readonly enabled: () => boolean;
  readonly rawQuery: () => string;
  readonly activeKind?: () => MentionAssetKind | null;
  readonly client?: () => DroneClient | undefined;
  readonly cwd?: () => string | undefined;
  readonly workspaceFiles?: () => readonly WorkspaceEntry[];
  readonly sessions?: () => readonly SessionSummary[];
  readonly projects?: () => readonly ProjectSpace[];
  readonly debounceMs?: number;
}

export function useGlobalAssetIndex(options: UseGlobalAssetIndexOptions) {
  const groups = signal<readonly MentionAssetGroup[]>([]);
  const items = signal<readonly MentionReference[]>([]);
  const loading = signal(false);
  const cache = new GlobalAssetIndexCache(15_000);
  let seq = 0;

  effect(() => {
    const enabled = options.enabled();
    const raw = options.rawQuery();
    const forcedKind = options.activeKind?.() ?? null;
    const client = options.client?.();
    const cwd = options.cwd?.();
    const workspaceFiles = options.workspaceFiles?.() ?? [];
    const sessions = options.sessions?.() ?? [];
    const projects = options.projects?.() ?? [];
    if (!enabled) {
      ++seq;
      loading.set(false);
      return;
    }
    const parsed = parseMentionQuery(raw);
    const mySeq = ++seq;
    loading.set(true);
    const timer = setTimeout(() => {
      void queryGlobalAssets({ client, cwd, workspaceFiles, sessions, projects, query: parsed.query, kind: parsed.kind ?? forcedKind, cache })
        .then((res) => { if (mySeq === seq) { groups.set(res.groups); items.set(res.items); loading.set(false); } })
        .catch(() => { if (mySeq === seq) { groups.set([]); items.set([]); loading.set(false); } });
    }, options.debounceMs ?? 120);
    return () => {
      clearTimeout(timer);
      ++seq;
    };
  });

  return { groups, items, loading, clearCache: () => cache.clear() };
}
