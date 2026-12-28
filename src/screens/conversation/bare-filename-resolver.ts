import { toWorkspaceRelativeDisplayPath } from "../../app/artifact-path-resolver";
import type { ChatMessage, SubagentHandoffSnapshot, WorkspaceEntry } from "../../client";
import {
  type BareFilenameResolver,
  hasAllowedChatPathExtension,
  isBareFilename,
  isBlockedSensitivePath,
  isSafeChatPathCandidate,
  parseChatPathCandidate,
  stripLineAnchorFromPath,
} from "./chat-path-links";

export type { BareFilenameResolver };
export { isBareFilename };

export interface KnownFilePathContext {
  readonly sessionPaths?: readonly string[];
  readonly workspacePaths?: readonly string[];
  readonly cwd?: string;
}

const TOKEN_BOUNDARY_RE = /[\s"'`<>()[\]{}|,;，。、；：（）【】《》“”‘’]+/;

function basenameOfNormalized(normPath: string): string {
  const idx = normPath.lastIndexOf("/");
  return idx >= 0 ? normPath.slice(idx + 1) : normPath;
}

function isFenceLine(line: string): { readonly ch: "`" | "~"; readonly len: number } | null {
  let i = 0;
  while (i < line.length && i < 3 && line[i] === " ") i += 1;
  const ch = line[i];
  if (ch !== "`" && ch !== "~") return null;
  let len = 0;
  while (i + len < line.length && line[i + len] === ch) len += 1;
  return len >= 3 ? { ch, len } : null;
}

/** Validates and normalizes a candidate path against `cwd`; rejects traversal/out-of-workspace/sensitive paths. */
export function normalizeKnownFilePath(rawPath: string, cwd?: string): string | null {
  const trimmed = rawPath.trim();
  if (!trimmed) return null;
  const stripped = stripLineAnchorFromPath(trimmed).path.trim();
  if (!stripped || !isSafeChatPathCandidate(stripped, true) || !hasAllowedChatPathExtension(stripped)) return null;
  const rel = toWorkspaceRelativeDisplayPath(stripped, cwd);
  const candidate = rel.path.trim();
  if (!rel.isRelative || !candidate || candidate === "." || !isSafeChatPathCandidate(candidate, true) || !hasAllowedChatPathExtension(candidate)) {
    return null;
  }
  return candidate.replace(/\\/g, "/");
}

function addExplicitPathsFromLine(line: string, out: string[], cwd?: string): void {
  const pushIfExplicit = (raw: string, allowSpaces: boolean) => {
    const parsed = parseChatPathCandidate(raw, { allowSpaces });
    if (!parsed || isBareFilename(parsed.path)) return;
    const norm = normalizeKnownFilePath(parsed.path, cwd);
    if (norm) out.push(norm);
  };

  let plain = "";
  let i = 0;
  const n = line.length;
  let noMoreCloseParen = false;
  while (i < n) {
    const ch = line[i]!;
    if (ch === "`") {
      let tickLen = 0;
      while (i + tickLen < n && line[i + tickLen] === "`") tickLen += 1;
      const closeIdx = line.indexOf("`".repeat(tickLen), i + tickLen);
      if (closeIdx === -1) { plain += line.slice(i); break; }
      if (tickLen === 1) pushIfExplicit(line.slice(i + 1, closeIdx), true);
      plain += " ";
      i = closeIdx + tickLen;
      continue;
    }
    if (ch === "]" && line[i + 1] === "(" && !noMoreCloseParen) {
      const closeParen = line.indexOf(")", i + 2);
      if (closeParen > i + 2) {
        let rawHref = line.slice(i + 2, closeParen).trim().split(/\s+["']/)[0] ?? "";
        if (rawHref.startsWith("<") && rawHref.endsWith(">")) rawHref = rawHref.slice(1, -1).trim();
        let decoded = rawHref;
        if (/%[0-9A-Fa-f]{2}/.test(decoded)) {
          try { decoded = decodeURIComponent(decoded); } catch { decoded = ""; }
        }
        if (decoded) pushIfExplicit(decoded, true);
        plain += " ";
        i = closeParen + 1;
        continue;
      }
      if (closeParen === -1) noMoreCloseParen = true;
    }
    plain += ch;
    i += 1;
  }

  if (plain.includes("/") || plain.includes("\\")) {
    for (const token of plain.split(TOKEN_BOUNDARY_RE)) {
      if (!token || (!token.includes("/") && !token.includes("\\"))) continue;
      pushIfExplicit(token, false);
    }
  }
}

/**
 * Single-pass O(N) extractor for explicit file paths (containing `/` or `\`)
 * appearing in markdown outside fenced code blocks.
 */
export function extractExplicitPathsFromMarkdown(markdown: string, cwd?: string): string[] {
  if (!markdown || (!markdown.includes("/") && !markdown.includes("\\"))) return [];
  const lines = markdown.split("\n");
  const out: string[] = [];
  let activeFence: { readonly ch: "`" | "~"; readonly len: number } | null = null;
  for (let idx = 0; idx < lines.length; idx += 1) {
    const line = lines[idx]!;
    const fence = isFenceLine(line);
    if (activeFence) {
      if (fence && fence.ch === activeFence.ch && fence.len >= activeFence.len && line.trim().length === fence.len) {
        activeFence = null;
      }
      continue;
    }
    if (fence) {
      activeFence = fence;
      continue;
    }
    if (line.includes("/") || line.includes("\\")) {
      addExplicitPathsFromLine(line, out, cwd);
    }
  }
  return out;
}

function isIsolatedHandoff(handoff?: SubagentHandoffSnapshot): boolean {
  if (!handoff) return false;
  const recs = [handoff.receipt, handoff] as unknown as Array<Record<string, unknown> | undefined>;
  return recs.some((rec) => {
    if (!rec) return false;
    const iso = rec.isolated;
    if (iso === true || iso === 1 || iso === "true" || iso === "1" || iso === "isolated" || rec.blindReview === true) {
      return true;
    }
    return [rec.blindVisibility, rec.blind_visibility].some(
      (v) => typeof v === "string" && v.trim().toLowerCase() === "isolated",
    );
  });
}

/** Collects normalized safe file paths produced or referenced across a conversation session. */
export function collectSessionKnownPaths(
  messages: readonly ChatMessage[],
  cwd?: string,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (raw?: string | null) => {
    if (!raw) return;
    const norm = normalizeKnownFilePath(raw, cwd);
    if (!norm) return;
    const key = norm.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(norm);
  };

  for (const msg of messages) {
    if (isIsolatedHandoff(msg.subagentHandoff)) continue;
    for (const art of msg.deliverables ?? []) push(art.relativePath || art.path);
    for (const img of msg.images ?? []) push(img.relativePath || img.path);
    for (const art of msg.subagentHandoff?.receipt?.artifacts ?? []) push(art.path);
    for (const step of msg.processSteps ?? []) {
      for (const src of step.sources ?? []) push(src.path);
    }
    if (msg.role === "assistant" && msg.content) {
      for (const p of extractExplicitPathsFromMarkdown(msg.content, cwd)) push(p);
    }
  }
  return out;
}

/** Collects normalized safe file paths from the already-loaded project `workspaceFiles` list. */
export function collectWorkspaceKnownPaths(
  entries: readonly WorkspaceEntry[] | undefined,
  cwd?: string,
): string[] {
  if (!entries || entries.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (entry.kind !== "file") continue;
    const norm = normalizeKnownFilePath(entry.path || entry.name, cwd);
    if (!norm) continue;
    const key = norm.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(norm);
  }
  return out;
}

export function buildKnownFilePathContext(input: {
  readonly messages?: readonly ChatMessage[];
  readonly workspaceFiles?: readonly WorkspaceEntry[];
  readonly cwd?: string;
}): KnownFilePathContext {
  return {
    sessionPaths: input.messages ? collectSessionKnownPaths(input.messages, input.cwd) : undefined,
    workspacePaths: collectWorkspaceKnownPaths(input.workspaceFiles, input.cwd),
    cwd: input.cwd,
  };
}

interface TierBucket {
  readonly exactRoot: Map<string, string>;
  readonly exactRootLower: Map<string, string>;
  readonly byBase: Map<string, Map<string, string>>;
  readonly byBaseLower: Map<string, Map<string, string>>;
}

function buildTierBucket(paths: readonly string[] | undefined, cwd?: string): TierBucket {
  const exactRoot = new Map<string, string>();
  const exactRootLower = new Map<string, string>();
  const byBase = new Map<string, Map<string, string>>();
  const byBaseLower = new Map<string, Map<string, string>>();
  if (!paths || paths.length === 0) {
    return { exactRoot, exactRootLower, byBase, byBaseLower };
  }

  const addToMap = (map: Map<string, Map<string, string>>, key: string, normKey: string, norm: string) => {
    let set = map.get(key);
    if (!set) {
      set = new Map<string, string>();
      map.set(key, set);
    }
    if (!set.has(normKey)) set.set(normKey, norm);
  };

  for (const raw of paths) {
    const norm = normalizeKnownFilePath(raw, cwd);
    if (!norm) continue;
    const normKey = norm.toLowerCase();
    if (isBareFilename(norm)) {
      if (!exactRoot.has(norm)) exactRoot.set(norm, norm);
      if (!exactRootLower.has(normKey)) exactRootLower.set(normKey, norm);
    }
    const base = basenameOfNormalized(norm);
    addToMap(byBase, base, normKey, norm);
    addToMap(byBaseLower, base.toLowerCase(), normKey, norm);
  }

  return { exactRoot, exactRootLower, byBase, byBaseLower };
}

type TierLookupResult =
  | { readonly status: "matched"; readonly path: string }
  | { readonly status: "ambiguous" }
  | { readonly status: "none" };

function lookupUniqueInBucket(bucket: TierBucket, bare: string): TierLookupResult {
  const exact = bucket.byBase.get(bare);
  if (exact && exact.size > 0) {
    if (exact.size === 1) return { status: "matched", path: exact.values().next().value! };
    return { status: "ambiguous" };
  }
  const lower = bucket.byBaseLower.get(bare.toLowerCase());
  if (lower && lower.size > 0) {
    if (lower.size === 1) return { status: "matched", path: lower.values().next().value! };
    return { status: "ambiguous" };
  }
  return { status: "none" };
}

function lookupExactRoot(buckets: readonly TierBucket[], bare: string): string | null {
  for (const bucket of buckets) {
    const exact = bucket.exactRoot.get(bare);
    if (exact) return exact;
  }
  const lower = bare.toLowerCase();
  for (const bucket of buckets) {
    const hit = bucket.exactRootLower.get(lower);
    if (hit) return hit;
  }
  return null;
}

/**
 * Resolves a bare filename (no `/` or `\`) using strict 3-tier precedence:
 * 1. Exact root-level path match (`INDEX.md` exists at workspace root / deliverables).
 * 2. Unique basename match in the same message's explicit paths, then session deliverables/paths.
 * 3. Unique basename match in the current project's known workspace file list (`count === 1`).
 * Ambiguous basenames (`count > 1`) and unknown/domain/fake names always return `null`.
 */
export function createBareFilenameResolver(
  markdown: string,
  context?: KnownFilePathContext,
): BareFilenameResolver {
  const cwd = context?.cwd;
  const messageBucket = buildTierBucket(extractExplicitPathsFromMarkdown(markdown, cwd), cwd);
  const sessionBucket = buildTierBucket(context?.sessionPaths, cwd);
  const workspaceBucket = buildTierBucket(context?.workspacePaths, cwd);
  const allBuckets = [messageBucket, sessionBucket, workspaceBucket] as const;

  return {
    resolve(bareFilename: string): string | null {
      const trimmed = bareFilename.trim();
      if (!trimmed || !isBareFilename(trimmed)) return null;
      if (!isSafeChatPathCandidate(trimmed, true) || !hasAllowedChatPathExtension(trimmed)) {
        return null;
      }
      if (isBlockedSensitivePath(trimmed)) return null;

      // Priority 1: Exact root-level path match (preserves existing behavior for e.g. `INDEX.md`)
      const exactRoot = lookupExactRoot(allBuckets, trimmed);
      if (exactRoot) return exactRoot;

      // Priority 2a: Same-message explicit paths unique basename match
      const msgHit = lookupUniqueInBucket(messageBucket, trimmed);
      if (msgHit.status === "matched") return msgHit.path;
      if (msgHit.status === "ambiguous") return null;

      // Priority 2b: Session / turn deliverables & tool paths unique basename match
      const sessionHit = lookupUniqueInBucket(sessionBucket, trimmed);
      if (sessionHit.status === "matched") return sessionHit.path;
      if (sessionHit.status === "ambiguous") return null;

      // Priority 3: Workspace known files unique basename match
      const wsHit = lookupUniqueInBucket(workspaceBucket, trimmed);
      if (wsHit.status === "matched") return wsHit.path;
      return null;
    },
  };
}
