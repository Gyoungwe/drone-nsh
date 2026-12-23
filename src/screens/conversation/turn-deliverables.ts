import type {
  ChatMessage,
  SubagentHandoffSnapshot,
  SubBotReceipt,
  WorkspaceEntry,
} from "../../client";
import type { DeliverableKind, DeliveredArtifact } from "../../client/protocol.generated";
import { isPureReceiptRow } from "./receipt-reducer";

export type DeliveryArtifactKind = "report" | "script" | "image" | "data";
export type DeliveryOpenMode = "preview" | "source";
export type DeliveryArtifactSource = "deliver_files" | "subbot_receipt" | "content_fallback";

export interface DeliveryArtifactItem {
  readonly id: string;
  readonly name: string;
  readonly title?: string;
  readonly path: string;
  readonly relativePath?: string;
  readonly resolvedPath: string;
  readonly ext: string;
  /** Legacy 4-bucket classification kept for backward compatibility. */
  readonly kind: DeliveryArtifactKind;
  /** Canonical host deliverable kind used for icons, subtitles, and priority sorting. */
  readonly deliverableKind?: DeliverableKind;
  readonly primary?: boolean;
  readonly source?: DeliveryArtifactSource;
  readonly description?: string;
  readonly bytes?: number;
  readonly exists?: boolean;
}

export const DEFAULT_VISIBLE_DELIVERABLES = 3;
const MAX_TURN_DELIVERABLES = 16;
const UNSAFE_PATH_RE = /[\u0000-\u001f\u007f\p{Cf}]/u;
const GLOB_CHAR_RE = /[*?{}\[\]]/;
const URI_SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;
const BACKTICK_SPAN_RE = /`([^`\r\n]{1,512})`/g;
const MARKDOWN_LINK_RE = /\]\(([^)\r\n]{1,512})\)/g;
const TEMP_DIRS = new Set("tmp temp scratch .local .tmp .cache node_modules __pycache__".split(" "));

const EXT_TO_KIND = new Map<string, DeliverableKind>(
  (
    [
      ["document", "md markdown html htm pdf docx doc pptx ppt rtf odt tex"],
      ["figure", "png svg jpg jpeg webp tif tiff eps gif"],
      ["table", "csv tsv xlsx xls ods"],
      ["notebook", "ipynb rmd qmd"],
      ["data", "json jsonl parquet h5 h5ad rds rdata fasta fa fastq fq vcf bed bam gff gtf txt xml yaml yml zip gz tar"],
      ["script", "py r sh bash zsh nf ts tsx js mjs cjs pl jl sql"],
    ] as ReadonlyArray<readonly [DeliverableKind, string]>
  ).flatMap(([kind, exts]) => exts.split(" ").map((e) => [e, kind] as const)),
);
const PLAIN_PATH_RE = new RegExp(
  `(?:^|[\\s"'\\(\\[（【:：,，;；、|])((?:\\.{1,2}\\/|~\\/|\\/)?(?:[^\\s"'<>()\\[\\]{}|*?,;:：，；。、（）【】\\/]+\\/)*[^\\s"'<>()\\[\\]{}|*?,;:：，；。、（）【】\\/]+\\.(${[...EXT_TO_KIND.keys()].join("|")}))(?=$|[\\s"'\\)\\]）】:：,，;；。、|])`,
  "giu",
);

/** Primary items first, then document/report > figure > table > notebook > data > script > other. */
const KIND_SORT_RANK = new Map<DeliverableKind, number>([
  ["document", 0], ["report", 0], ["figure", 1], ["table", 2],
  ["notebook", 3], ["data", 4], ["script", 5], ["other", 6],
]);
const SOURCE_RANK = new Map<DeliveryArtifactSource, number>([
  ["deliver_files", 0], ["subbot_receipt", 1], ["content_fallback", 2],
]);

export function classifyDeliverableKind(ext?: string): DeliverableKind {
  return EXT_TO_KIND.get((ext ?? "").trim().replace(/^\./, "").toLowerCase()) ?? "other";
}

function normalizeDeliverableKind(raw: string | undefined, ext?: string): DeliverableKind {
  const lower = (raw ?? "").trim().toLowerCase() as DeliverableKind;
  return KIND_SORT_RANK.has(lower) ? lower : classifyDeliverableKind(ext);
}

export function toLegacyArtifactKind(kind: DeliverableKind, ext?: string): DeliveryArtifactKind {
  if (kind === "document" || kind === "report") return "report";
  if (kind === "figure") return "image";
  if (kind === "script" || kind === "notebook") return "script";
  if (kind === "table" || kind === "data") return "data";
  const lower = (ext ?? "").toLowerCase();
  return /^(md|html|pdf)$/.test(lower)
    ? "report"
    : /^(png|svg|jpe?g)$/.test(lower)
      ? "image"
      : /^(r|py|sh|nf)$/.test(lower)
        ? "script"
        : "data";
}

function pathBaseName(rawPath: string): string {
  const parts = rawPath.replace(/\\/g, "/").split("/").filter(Boolean);
  return parts[parts.length - 1] ?? rawPath;
}

function fileExt(path: string): string {
  const base = pathBaseName(path);
  const dot = base.lastIndexOf(".");
  return dot <= 0 || dot === base.length - 1 ? "" : base.slice(dot + 1);
}

/** Produce a clean, human-readable title matching Claude/Antigravity deliverable cards. */
export function beautifyDeliverableTitle(name: string, explicitTitle?: string): string {
  const explicit = explicitTitle?.trim();
  if (explicit && explicit !== name && !explicit.includes("/")) return explicit;
  const source = explicit || name;
  const dot = source.lastIndexOf(".");
  const stem = dot > 0 ? source.slice(0, dot) : source;
  return stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim() || source || name;
}

const isRootedPath = (p: string) => p.startsWith("/") || WIN_DRIVE_RE.test(p) || p.startsWith("\\\\");

function resolveArtifactPath(rawPath: string, cwd?: string): string {
  if (isRootedPath(rawPath) || rawPath.startsWith("~/") || !cwd) return rawPath;
  return `${cwd.replace(/[/\\]+$/, "")}/${rawPath.replace(/^(?:\.\/)+/, "")}`;
}

function deriveRelativePath(absOrRaw: string, cwd?: string): string | undefined {
  const norm = absOrRaw.replace(/\\/g, "/");
  if (!isRootedPath(norm)) return norm.replace(/^(?:\.\/)+/, "");
  if (!cwd) return undefined;
  const prefix = `${cwd.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
  return norm.startsWith(prefix) ? norm.slice(prefix.length) || undefined : undefined;
}

function canonicalDedupeKey(rawPath: string, cwd?: string): string {
  const resolved = resolveArtifactPath(rawPath.trim(), cwd).replace(/\\/g, "/");
  const rooted = resolved.startsWith("/");
  const stack: string[] = [];
  for (const seg of resolved.split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") stack.pop();
      else if (!rooted) stack.push(seg);
      continue;
    }
    stack.push(seg);
  }
  return (rooted ? `/${stack.join("/")}` : stack.join("/")).toLowerCase();
}

function isTempPath(rawPath: string, isRelative: boolean): boolean {
  const parts = rawPath.replace(/\\/g, "/").split("/").filter(Boolean);
  if (parts.length === 0) return true;
  if ((isRelative ? parts.slice(0, -1) : parts.slice(-2, -1)).some((s) => TEMP_DIRS.has(s.toLowerCase()))) return true;
  const file = parts[parts.length - 1]?.toLowerCase() ?? "";
  return file.startsWith(".") || /\.(tmp|bak|log)$/.test(file);
}

function isSafeCandidatePath(raw: string): boolean {
  if (!raw || raw.length > 512 || UNSAFE_PATH_RE.test(raw) || GLOB_CHAR_RE.test(raw)) return false;
  if (raw.startsWith("//") || raw.startsWith("\\\\")) return false;
  if (raw.includes("://") || (URI_SCHEME_RE.test(raw) && !WIN_DRIVE_RE.test(raw))) return false;
  return !raw.replace(/\\/g, "/").split("/").includes("..");
}

function buildItem(
  rawPath: string,
  source: DeliveryArtifactSource,
  cwd?: string,
  meta?: { title?: string; ext?: string; kind?: string; primary?: boolean; description?: string; bytes?: number; exists?: boolean; relativePath?: string },
): DeliveryArtifactItem {
  const resolvedPath = resolveArtifactPath(rawPath, cwd);
  const name = pathBaseName(rawPath);
  const ext = (meta?.ext?.replace(/^\./, "") || fileExt(rawPath)).toUpperCase();
  const dKind = normalizeDeliverableKind(meta?.kind, ext);
  const relativePath = meta?.relativePath?.trim() || deriveRelativePath(resolvedPath, cwd);
  return {
    id: `artifact:${relativePath || rawPath}`,
    name,
    title: beautifyDeliverableTitle(name, meta?.title),
    path: source === "content_fallback" ? rawPath : relativePath || rawPath,
    relativePath,
    resolvedPath,
    ext,
    kind: toLegacyArtifactKind(dKind, ext),
    deliverableKind: dKind,
    primary: meta?.primary,
    source,
    description: meta?.description,
    bytes: meta?.bytes,
    exists: meta?.exists,
  };
}

/**
 * Enhanced fallback extractor for assistant prose (strips fenced code blocks).
 * Supports Unicode/Chinese, backtick spaces, root-level filenames, `./`, and `~/`,
 * while filtering globs, URLs, and temp paths.
 */
export function extractFallbackDeliverables(
  content: string,
  cwd?: string,
  maxItems = MAX_TURN_DELIVERABLES,
): DeliveryArtifactItem[] {
  if (!content) return [];
  const noFences = content.replace(/```[\s\S]*?```/g, " ").replace(/~~~[\s\S]*?~~~/g, " ");
  const seen = new Set<string>();
  const items: DeliveryArtifactItem[] = [];

  const pushPath = (raw: string) => {
    if (items.length >= maxItems) return;
    const candidate = raw.trim().replace(/^["'“”‘’]+|["'“”‘’.,;:，。；：、]+$/g, "").trim();
    if (!candidate || (candidate.includes("@") && !candidate.includes("/"))) return;
    if (!isSafeCandidatePath(candidate)) return;
    const ext = fileExt(candidate).toLowerCase();
    if (!ext || !EXT_TO_KIND.has(ext) || isTempPath(candidate, !isRootedPath(candidate))) return;
    const key = canonicalDedupeKey(candidate, cwd);
    if (seen.has(key)) return;
    seen.add(key);
    items.push(buildItem(candidate, "content_fallback", cwd));
  };

  const withoutBackticks = noFences.replace(BACKTICK_SPAN_RE, (_all, inner: string) => (pushPath(inner), " "));
  const withoutLinks = withoutBackticks.replace(MARKDOWN_LINK_RE, (_all, t: string) => (pushPath(t.trim().split(/\s+"/)[0] ?? ""), " "));
  PLAIN_PATH_RE.lastIndex = 0;
  for (const m of withoutLinks.matchAll(PLAIN_PATH_RE)) {
    if (m[1]) pushPath(m[1]);
    if (items.length >= maxItems) break;
  }
  return items;
}

function isIsolatedReceipt(handoff: SubagentHandoffSnapshot): boolean {
  const recs = [handoff.receipt, handoff] as unknown as Array<Record<string, unknown> | undefined>;
  return recs.some((rec) => {
    if (!rec) return false;
    const iso = rec.isolated;
    if (iso === true || iso === 1 || iso === "true" || iso === "1" || iso === "isolated" || rec.blindReview === true) return true;
    return [rec.blindVisibility, rec.blind_visibility].some((v) => typeof v === "string" && v.trim().toLowerCase() === "isolated");
  });
}

function mapDelivered(art: DeliveredArtifact, cwd?: string): DeliveryArtifactItem | null {
  const raw = typeof art.path === "string" ? art.path.trim() : "";
  if (!isSafeCandidatePath(raw)) return null;
  return buildItem(raw, art.source, cwd, art);
}

function mapReceipt(receipt: SubBotReceipt, cwd?: string): DeliveryArtifactItem[] {
  const out: DeliveryArtifactItem[] = [];
  for (const art of receipt.artifacts ?? []) {
    const raw = typeof art.path === "string" ? art.path.trim() : "";
    if (!isSafeCandidatePath(raw) || isTempPath(raw, !isRootedPath(raw))) continue;
    out.push(buildItem(raw, "subbot_receipt", cwd, { kind: art.kind, description: art.summary }));
  }
  return out;
}

/** Deduplicate by canonical path (explicit > receipt > fallback) and sort by priority. */
function dedupeAndSort(items: readonly DeliveryArtifactItem[], cwd?: string): DeliveryArtifactItem[] {
  const byKey = new Map<string, { item: DeliveryArtifactItem; order: number }>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const key = canonicalDedupeKey(item.resolvedPath || item.path, cwd);
    const prev = byKey.get(key);
    const rank = SOURCE_RANK.get(item.source ?? "content_fallback") ?? 2;
    const prevRank = prev ? (SOURCE_RANK.get(prev.item.source ?? "content_fallback") ?? 2) : 99;
    if (prev && rank > prevRank) continue;
    if (prev && rank === prevRank) {
      byKey.set(key, {
        item: {
          ...prev.item,
          primary: prev.item.primary === true || item.primary === true ? true : prev.item.primary,
          description: prev.item.description ?? item.description,
          bytes: prev.item.bytes ?? item.bytes,
          exists: prev.item.exists ?? item.exists,
        },
        order: prev.order,
      });
      continue;
    }
    byKey.set(key, { item, order: i });
  }
  return [...byKey.values()]
    .sort((a, b) => {
      const s = (SOURCE_RANK.get(a.item.source ?? "content_fallback") ?? 2) - (SOURCE_RANK.get(b.item.source ?? "content_fallback") ?? 2);
      if (s !== 0) return s;
      const p = (a.item.primary === true ? 0 : 1) - (b.item.primary === true ? 0 : 1);
      if (p !== 0) return p;
      const k = (KIND_SORT_RANK.get(a.item.deliverableKind ?? "other") ?? 6) - (KIND_SORT_RANK.get(b.item.deliverableKind ?? "other") ?? 6);
      return k !== 0 ? k : a.order - b.order;
    })
    .slice(0, MAX_TURN_DELIVERABLES)
    .map((entry) => entry.item);
}

/** Backward-compatible single-message deliverable extractor (preserves discovery order). */
export function extractDeliveryArtifacts(
  message: Pick<ChatMessage, "role" | "content" | "deliverables">,
  cwd?: string,
  maxItems = 4,
): DeliveryArtifactItem[] {
  if (message.role !== "assistant") return [];
  if (message.deliverables?.length) {
    const mapped = message.deliverables.map((d) => mapDelivered(d, cwd)).filter((x): x is DeliveryArtifactItem => x !== null);
    if (mapped.length > 0) return mapped.slice(0, maxItems);
  }
  return extractFallbackDeliverables(message.content, cwd, maxItems);
}

function collectTurnBuckets(messages: readonly ChatMessage[], cwd?: string) {
  const buckets: Array<{ tailId: string; items: DeliveryArtifactItem[] }> = [];
  let explicit: DeliveryArtifactItem[] = [];
  let receipt: DeliveryArtifactItem[] = [];
  let fallback: DeliveryArtifactItem[] = [];
  let lastVisibleId: string | null = null;
  let lastAssistantId: string | null = null;

  const flush = () => {
    const tailId = lastVisibleId ?? lastAssistantId;
    const chosen = explicit.length > 0 ? explicit : receipt.length > 0 ? receipt : fallback;
    if (tailId && chosen.length > 0) buckets.push({ tailId, items: dedupeAndSort(chosen, cwd) });
    explicit = []; receipt = []; fallback = []; lastVisibleId = null; lastAssistantId = null;
  };

  for (const msg of messages) {
    if (msg.role === "user") { flush(); continue; }
    if (msg.role !== "assistant") continue;
    lastAssistantId = msg.id;
    if (!isPureReceiptRow(msg)) lastVisibleId = msg.id;
    for (const art of msg.deliverables ?? []) {
      const mapped = mapDelivered(art, cwd);
      if (mapped) explicit.push(mapped);
    }
    if (msg.subagentHandoff?.receipt && !isIsolatedReceipt(msg.subagentHandoff)) {
      receipt.push(...mapReceipt(msg.subagentHandoff.receipt, cwd));
    }
    if (explicit.length === 0 && receipt.length === 0 && msg.content.trim()) {
      fallback.push(...extractFallbackDeliverables(msg.content, cwd));
    }
  }
  flush();
  return buckets;
}

/** Single-pass O(N) turn-level deliverable aggregator keyed by turn tail assistant message id. */
export function computeTurnDeliverablesByMessageId(
  messages: readonly ChatMessage[],
  cwd?: string,
): ReadonlyMap<string, readonly DeliveryArtifactItem[]> {
  const result = new Map<string, readonly DeliveryArtifactItem[]>();
  for (const bucket of collectTurnBuckets(messages, cwd)) result.set(bucket.tailId, bucket.items);
  return result;
}

/** Derive deduplicated session deliverables (newest turn first) for RightInspectorPane `recentArtifacts`. */
export function deriveSessionRecentArtifacts(
  messages: readonly ChatMessage[],
  cwd?: string,
  limit = 24,
): WorkspaceEntry[] {
  const buckets = collectTurnBuckets(messages, cwd);
  const seen = new Set<string>();
  const entries: WorkspaceEntry[] = [];
  for (let i = buckets.length - 1; i >= 0; i--) {
    for (const item of buckets[i]!.items) {
      const path = item.resolvedPath || item.path;
      const key = canonicalDedupeKey(path, cwd);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push({ path, name: item.name, kind: "file", ...(item.bytes !== undefined ? { size: item.bytes } : {}) });
      if (entries.length >= limit) return entries;
    }
  }
  return entries;
}
