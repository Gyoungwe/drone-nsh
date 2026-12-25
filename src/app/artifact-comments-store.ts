import { signal, untracked } from "nsh";
import type { TextViewRange } from "nsh/base";
import type { ArtifactComment, ArtifactCommentAnchor, ArtifactCommentRef, DroneClient } from "../client";
import { language } from "../i18n";
import { isMethodMissingError } from "../client/resource-truth-utils";

export interface ActiveCommentsRuntime {
  readonly client: DroneClient | null;
  readonly sessionId: string | null;
  readonly projectCwd: string;
}

export interface DirectCommentSubmitRequest {
  readonly seq: number;
  readonly sessionId?: string;
  readonly commentRefs: readonly ArtifactCommentRef[];
  readonly prompt: string;
}

export interface CommentJumpTarget {
  readonly seq: number;
  readonly relativePath: string;
  readonly commentId: string;
  readonly anchor: ArtifactCommentAnchor;
}

/** Shared active conversation runtime so right-rail previewers can reach `client.comments.*`. */
export const activeCommentsRuntime = signal<ActiveCommentsRuntime>({
  client: null,
  sessionId: null,
  projectCwd: "",
});

import {
  clearStagedCommentRefs, clearStagedCommentRefsForSession, clearStagedCommentRefsForSessionSwitch,
  getStagedCommentRefsForSession, isArtifactReadyForCommentJump, matchesArtifactCommentJumpPath,
  removeStagedCommentRef, stageCommentRefsInMap, stagedCommentRefs, stagedCommentRefsBySession, stagedCommentSessionId,
} from "./artifact-comments-staging";

export {
  clearStagedCommentRefs, clearStagedCommentRefsForSession, clearStagedCommentRefsForSessionSwitch,
  getStagedCommentRefsForSession, isArtifactReadyForCommentJump, matchesArtifactCommentJumpPath,
  removeStagedCommentRef, stagedCommentRefs, stagedCommentRefsBySession, stagedCommentSessionId,
};

/** Direct submit signal ("提交批注 (N)" in right rail -> 0px composer touch). */
export const pendingDirectCommentSubmit = signal<DirectCommentSubmitRequest | null>(null);

/** Jump-to-source signal when clicking a comment inside the composer popover or message strip. */
export const pendingCommentJump = signal<CommentJumpTarget | null>(null);

let directSubmitSeq = 0;
let jumpSeq = 0;
const consumedDirectSubmitSeqs = new Set<number>();

export function setActiveCommentsRuntime(next: Partial<ActiveCommentsRuntime>): void {
  const prev = untracked(() => activeCommentsRuntime());
  const client = next.client !== undefined ? next.client : prev.client;
  const sessionId = next.sessionId !== undefined ? next.sessionId : prev.sessionId;
  const projectCwd = next.projectCwd !== undefined ? next.projectCwd : prev.projectCwd;
  if (client === prev.client && sessionId === prev.sessionId && projectCwd === prev.projectCwd) {
    return;
  }
  activeCommentsRuntime.set({ client, sessionId, projectCwd });
}

export function resolveRelativeArtifactPath(projectCwd: string, fullOrRelPath: string): string {
  const clean = fullOrRelPath.replaceAll("\\", "/").trim();
  const base = projectCwd.replaceAll("\\", "/").replace(/\/+$/, "");
  if (base) {
    const isWin = /^[A-Za-z]:\//.test(base) && /^[A-Za-z]:\//.test(clean);
    const cmpClean = isWin ? clean.toLowerCase() : clean;
    const cmpBase = isWin ? base.toLowerCase() : base;
    if (cmpClean.startsWith(`${cmpBase}/`)) return clean.slice(base.length + 1);
  }
  return clean.replace(/^\/+/, "") || clean;
}

export function artifactBasename(pathOrRel: string): string {
  const norm = pathOrRel.replaceAll("\\", "/").replace(/^[A-Za-z]:/, "");
  const idx = norm.lastIndexOf("/");
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

export function toArtifactCommentRef(comment: ArtifactComment): ArtifactCommentRef {
  return {
    id: comment.id,
    relativePath: comment.relativePath,
    anchor: comment.anchor,
    body: comment.body,
    reanchored: comment.reanchored,
    outdated: comment.status === "outdated",
  };
}

export function formatAnchorLabel(anchor: ArtifactCommentAnchor, zh = language() === "zh"): string {
  if (anchor.kind === "page" && anchor.page != null) return zh ? `第 ${anchor.page} 页` : `Page ${anchor.page}`;
  if (anchor.kind === "image") return zh ? "整图" : "Image";
  if (anchor.kind === "image_pin") {
    if (typeof anchor.x === "number" && typeof anchor.y === "number") {
      const px = Math.round(Math.max(0, Math.min(1, anchor.x)) * 100);
      const py = Math.round(Math.max(0, Math.min(1, anchor.y)) * 100);
      return zh ? `图钉 (${px}%, ${py}%)` : `Pin (${px}%, ${py}%)`;
    }
    return zh ? "图钉" : "Pin";
  }
  if (anchor.kind === "image_region") {
    if (typeof anchor.width === "number" && typeof anchor.height === "number") {
      const pw = Math.round(Math.max(0, Math.min(1, anchor.width)) * 100);
      const ph = Math.round(Math.max(0, Math.min(1, anchor.height)) * 100);
      return zh ? `区域 (${pw}%×${ph}%)` : `Region (${pw}%×${ph}%)`;
    }
    return zh ? "区域" : "Region";
  }
  if (anchor.kind === "web_element") {
    const rawTag = (anchor.selector || anchor.tagName || "element").trim().replace(/^<|>$/g, "");
    const tag = rawTag.length > 28 ? `${rawTag.slice(0, 27)}…` : rawTag;
    const rawText = (anchor.elementText ?? anchor.exact ?? "").trim().replace(/\s+/g, " ");
    if (rawText) {
      const snippet = rawText.length > 24 ? `${rawText.slice(0, 23)}…` : rawText;
      return `<${tag}> “${snippet}”`;
    }
    return `<${tag}>`;
  }
  if (anchor.kind === "table_row") {
    if (anchor.startLine != null) {
      const end = anchor.endLine != null && anchor.endLine !== anchor.startLine ? `–${anchor.endLine}` : "";
      return zh ? `第 ${anchor.startLine}${end} 行` : `Row ${anchor.startLine}${end}`;
    }
    return zh ? "选中行" : "Table rows";
  }
  if (anchor.startLine != null) {
    const end = anchor.endLine != null && anchor.endLine !== anchor.startLine ? `–L${anchor.endLine}` : "";
    return `L${anchor.startLine}${end}`;
  }
  if (anchor.exact?.trim()) {
    const snippet = anchor.exact.trim().replace(/\s+/g, " ");
    return snippet.length > 26 ? `“${snippet.slice(0, 25)}…”` : `“${snippet}”`;
  }
  return zh ? "全文" : "Document";
}

export function buildDefaultCommentSubmitPrompt(refs: readonly ArtifactCommentRef[], zh = language() === "zh"): string {
  if (refs.length <= 1) return zh ? "请按以下产物批注修改对应位置" : "Please update the corresponding section based on this artifact comment.";
  return zh ? "请按以下产物批注修改对应位置" : "Please update the corresponding sections based on the attached artifact comments.";
}

export function formatAggregatedCommentPillLabel(
  refs: readonly ArtifactCommentRef[],
  zh = language() === "zh",
): string {
  if (refs.length === 0) return "";
  const files = new Set(refs.map((r) => artifactBasename(r.relativePath)));
  if (files.size === 1) {
    const name = [...files][0] ?? "";
    const shortName = name.length > 22 ? `${name.slice(0, 19)}…` : name;
    return zh
      ? `💬 ${shortName} · ${refs.length} 条批注`
      : `💬 ${shortName} · ${refs.length} ${refs.length === 1 ? "comment" : "comments"}`;
  }
  return zh
    ? `💬 ${files.size} 个文件 · ${refs.length} 条批注`
    : `💬 ${files.size} files · ${refs.length} comments`;
}

/** Stage one or more comment refs into the target session's pill without touching draft or sibling panes. */
export function stageCommentRefs(
  refs: readonly ArtifactCommentRef[],
  sessionId?: string | null,
): void {
  stageCommentRefsInMap(refs, sessionId, activeCommentsRuntime().sessionId);
}

export function markDirectCommentSubmitConsumed(seq: number): boolean {
  if (consumedDirectSubmitSeqs.has(seq)) return false;
  consumedDirectSubmitSeqs.add(seq);
  if (consumedDirectSubmitSeqs.size > 64) {
    const oldest = consumedDirectSubmitSeqs.values().next().value;
    if (oldest !== undefined) consumedDirectSubmitSeqs.delete(oldest);
  }
  return true;
}

/** Trigger Antigravity-style direct submission of comments to active session (0px composer touch). */
export function requestDirectCommentSubmit(
  refs: readonly ArtifactCommentRef[],
  opts?: { readonly sessionId?: string | null; readonly prompt?: string },
): void {
  if (refs.length === 0) return;
  const targetSid = opts?.sessionId ?? activeCommentsRuntime().sessionId ?? undefined;
  pendingDirectCommentSubmit.set({
    seq: ++directSubmitSeq,
    sessionId: targetSid,
    commentRefs: refs,
    prompt: opts?.prompt?.trim() || buildDefaultCommentSubmitPrompt(refs),
  });
}

export function requestJumpToComment(ref: ArtifactCommentRef): void {
  pendingCommentJump.set({
    seq: ++jumpSeq,
    relativePath: ref.relativePath,
    commentId: ref.id,
    anchor: ref.anchor,
  });
}

/** Compute TextView `searchMatches` ranges from active comments against rendered plain text. */
export function buildTextViewSearchMatches(
  plainText: string,
  comments: readonly ArtifactComment[],
): { readonly matches: TextViewRange[]; readonly matchIndexById: ReadonlyMap<string, number> } {
  const matches: TextViewRange[] = [];
  const matchIndexById = new Map<string, number>();
  if (!plainText) return { matches, matchIndexById };

  for (const comment of comments) {
    if (comment.status === "outdated") continue;
    const { startOffset, endOffset, exact, prefix, suffix } = comment.anchor;
    let range: TextViewRange | null = null;

    if (
      Number.isInteger(startOffset) &&
      Number.isInteger(endOffset) &&
      startOffset! >= 0 &&
      endOffset! > startOffset! &&
      endOffset! <= plainText.length
    ) {
      const span = plainText.slice(startOffset, endOffset);
      if (!exact || span === exact || (span.length > exact.length && span.replace(/\0/g, "").startsWith(exact))) {
        range = { start: startOffset!, end: endOffset! };
      }
    }

    if (!range && exact && exact.length > 0) {
      const contextual = `${prefix ?? ""}${exact}${suffix ?? ""}`;
      if ((prefix || suffix) && contextual.length > exact.length) {
        const ctxIdx = plainText.indexOf(contextual);
        if (ctxIdx >= 0) {
          const s = ctxIdx + (prefix?.length ?? 0);
          range = { start: s, end: s + exact.length };
        }
      }
      if (!range) {
        const idx = plainText.indexOf(exact);
        if (idx >= 0) {
          range = { start: idx, end: idx + exact.length };
        }
      }
    }

    if (range) {
      matchIndexById.set(comment.id, matches.length);
      matches.push(range);
    }
  }
  return { matches, matchIndexById };
}

export interface ArtifactCommentsStoreOptions {
  readonly client: () => DroneClient | null;
  readonly projectCwd: () => string;
  readonly relativePath: () => string;
  readonly sessionId: () => string | null;
}

/** Per-artifact reactive comment store backed by `client.comments.*` (with local fallback when offline/mock). */
export function createArtifactCommentsStore(opts: ArtifactCommentsStoreOptions) {
  const comments = signal<readonly ArtifactComment[]>([]);
  const loading = signal(false);
  const error = signal<string | null>(null);
  let loadGen = 0;
  let writeGen = 0;
  let loadedScopeKey = "";
  const scopeKeyOf = (cwd: string, rel: string) => `${cwd}\0${rel}`;
  const isSameScope = (client: DroneClient | null, cwd: string, rel: string) =>
    opts.client() === client && opts.projectCwd() === cwd && opts.relativePath() === rel;

  const activeComments = () => comments().filter((c) => c.status !== "outdated");
  const draftComments = () => comments().filter((c) => c.status === "draft");
  const outdatedComments = () => comments().filter((c) => c.status === "outdated");

  const load = async (reanchor = true) => {
    const rel = opts.relativePath();
    const cwd = opts.projectCwd();
    const client = opts.client();
    const gen = ++loadGen;
    const wGen = writeGen;
    const key = scopeKeyOf(cwd, rel);
    if (key !== loadedScopeKey) {
      loadedScopeKey = key;
      comments.set([]);
      error.set(null);
    }
    if (!rel || !client?.comments || !cwd) { loading.set(false); return; }
    loading.set(true);
    error.set(null);
    try {
      const list = await client.comments.list({ projectCwd: cwd, relativePath: rel, reanchor });
      if (gen === loadGen && wGen === writeGen && isSameScope(client, cwd, rel)) comments.set(list);
    } catch (err) {
      if (gen === loadGen && wGen === writeGen && isSameScope(client, cwd, rel) && !isMethodMissingError(err)) {
        error.set(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (gen === loadGen) loading.set(false);
    }
  };

  const saveComment = async (input: {
    readonly id?: string;
    readonly anchor: ArtifactCommentAnchor;
    readonly body: string;
    readonly status?: ArtifactComment["status"];
  }): Promise<ArtifactComment | null> => {
    const body = input.body.trim();
    const rel = opts.relativePath();
    if (!body || !rel) return null;
    const cwd = opts.projectCwd();
    const targetSid = opts.sessionId()?.trim() ?? "";
    const sid = targetSid || undefined;
    const client = opts.client();
    const now = Date.now();
    writeGen += 1;
    const saved: ArtifactComment = client?.comments && cwd
      ? await client.comments.save({ id: input.id, projectCwd: cwd, relativePath: rel, sessionId: sid, anchor: input.anchor, body, status: input.status ?? "draft" })
      : { id: input.id ?? `cmt-${now}-${Math.random().toString(36).slice(2, 7)}`, projectCwd: cwd || ".", relativePath: rel, sessionId: sid, anchor: input.anchor, body, status: input.status ?? "draft", createdAt: now, updatedAt: now };
    if (!isSameScope(client, cwd, rel)) return saved;
    const prev = comments();
    const idx = prev.findIndex((c) => c.id === saved.id);
    comments.set(idx >= 0 ? prev.map((c, i) => (i === idx ? saved : c)) : [...prev, saved]);
    if (saved.status === "draft" && targetSid && (opts.sessionId()?.trim() ?? "") === targetSid) {
      stageCommentRefsInMap([toArtifactCommentRef(saved)], targetSid, null);
    }
    return saved;
  };

  const deleteComment = async (id: string) => {
    const rel = opts.relativePath();
    const cwd = opts.projectCwd();
    const targetSid = opts.sessionId()?.trim() ?? "";
    const client = opts.client();
    writeGen += 1;
    comments.set(comments().filter((c) => c.id !== id));
    removeStagedCommentRef(id, targetSid);
    if (client?.comments && cwd && rel) {
      await client.comments.delete({ projectCwd: cwd, relativePath: rel, id }).catch(() => {});
    }
  };

  const resolveComment = async (id: string, resolved: boolean) => {
    const rel = opts.relativePath();
    const cwd = opts.projectCwd();
    const targetSid = opts.sessionId()?.trim() ?? "";
    const client = opts.client();
    const nextStatus = resolved ? "resolved" : "draft";
    writeGen += 1;
    comments.set(comments().map((c) => (c.id === id ? { ...c, status: nextStatus, updatedAt: Date.now() } : c)));
    if (resolved) removeStagedCommentRef(id, targetSid);
    else if (targetSid) { const reopened = comments().find((c) => c.id === id); if (reopened) stageCommentRefsInMap([toArtifactCommentRef(reopened)], targetSid, null); }
    if (client?.comments && cwd && rel) {
      const updated = await client.comments.resolve({ projectCwd: cwd, relativePath: rel, id, resolved }).catch(() => null);
      if (updated && isSameScope(client, cwd, rel)) comments.set(comments().map((c) => (c.id === id ? updated : c)));
    }
  };

  const reanchorComments = async () => {
    const rel = opts.relativePath();
    const cwd = opts.projectCwd();
    const client = opts.client();
    if (!client?.comments || !cwd || !rel) return;
    const gen = ++loadGen;
    const wGen = writeGen;
    const res = await client.comments.reanchor({ projectCwd: cwd, relativePath: rel }).catch(() => null);
    if (res && gen === loadGen && wGen === writeGen && isSameScope(client, cwd, rel)) comments.set(res.comments);
  };

  const markSubmitted = (ids: readonly string[]) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    comments.set(comments().map((c) => (idSet.has(c.id) && c.status === "draft" ? { ...c, status: "submitted" } : c)));
    const targetSid = opts.sessionId()?.trim() ?? "";
    if (targetSid) for (const id of ids) removeStagedCommentRef(id, targetSid);
  };

  return { comments, loading, error, activeComments, draftComments, outdatedComments, load, saveComment, deleteComment, resolveComment, reanchorComments, markSubmitted };
}
