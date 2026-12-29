import { signal } from "nsh";
import type { ArtifactComment, ArtifactCommentAnchor, ArtifactCommentAnchorKind } from "../client";
import { droneToast } from "../primitives/ToastHost";
import { ledgerStr } from "../screens/shell/ledger-strings";
import { formatAnchorLabel } from "./artifact-comments-store";

export interface PartitionedArtifactComments {
  readonly active: readonly ArtifactComment[];
  readonly outdated: readonly ArtifactComment[];
  readonly archivedHistory: readonly ArtifactComment[];
}

/** Partition comments into active, outdated (non-archived), and archived-history buckets. */
export function partitionArtifactComments(comments: readonly ArtifactComment[]): PartitionedArtifactComments {
  const active: ArtifactComment[] = [];
  const outdated: ArtifactComment[] = [];
  const archivedHistory: ArtifactComment[] = [];
  for (const c of comments) {
    if (c.archivedHistory) archivedHistory.push(c);
    else if (c.status === "outdated") outdated.push(c);
    else active.push(c);
  }
  return { active, outdated, archivedHistory };
}

/** Abbreviate a 64-char digest into a calm 8-char pill string; never expose raw full hashes in UI. */
export function shortSha256(sha: string | undefined | null): string {
  const clean = (sha ?? "").trim().toLowerCase();
  return clean.length >= 8 ? clean.slice(0, 8) : clean;
}

/** Format recorded prior image dimensions, e.g. `旧图 2400×1800 px`. */
export function formatOldDimensionsLabel(anchor: ArtifactCommentAnchor): string | null {
  const w = anchor.artifactDigest?.imageWidth ?? anchor.imageWidth;
  const h = anchor.artifactDigest?.imageHeight ?? anchor.imageHeight;
  if (typeof w !== "number" || typeof h !== "number" || w <= 0 || h <= 0) return null;
  return `${ledgerStr("outdated.oldDimsPrefix")} ${Math.round(w)}×${Math.round(h)} px`;
}

/** Format concise metadata for an outdated comment row (region/pin + old dimensions + 8-char version pill). */
export function formatOutdatedCommentMeta(comment: ArtifactComment, zh: boolean): string {
  const parts: string[] = [formatAnchorLabel(comment.anchor, zh)];
  const dims = formatOldDimensionsLabel(comment.anchor);
  if (dims) parts.push(dims);
  const oldSha = shortSha256(comment.anchor.artifactDigest?.sha256 ?? comment.anchor.fileSha256);
  const newSha = shortSha256(comment.outdatedDetectedSha256);
  if (oldSha && newSha && oldSha !== newSha) parts.push(`${ledgerStr("outdated.versionTag")} ${oldSha}→${newSha}`);
  else if (oldSha) parts.push(`${ledgerStr("outdated.versionTag")} ${oldSha}`);
  return parts.join(" · ");
}

/** Resolve context-appropriate re-anchor button label by anchor kind. */
export function resolveReanchorActionLabel(kind: ArtifactCommentAnchorKind): string {
  if (kind === "image" || kind === "image_pin" || kind === "image_region") return ledgerStr("outdated.reanchorImage");
  if (kind === "web_element") return ledgerStr("outdated.reanchorElement");
  return ledgerStr("outdated.reanchorGeneric");
}

export interface OutdatedCommentsController {
  readonly reanchoringCommentId: () => string | null;
  readonly reanchoringComment: () => ArtifactComment | null;
  readonly showOutdatedGhost: () => boolean;
  readonly toggleGhost: () => void;
  readonly startReanchor: (comment: ArtifactComment) => void;
  readonly cancelReanchor: () => void;
  readonly reset: () => void;
  readonly archiveComment: (comment: ArtifactComment) => Promise<void>;
  readonly handlePickedAnchor: (anchor: ArtifactCommentAnchor, topY?: number, anchorH?: number) => Promise<void>;
}

/** Reactive controller for Item #622 outdated-comment ghost toggle, re-anchoring, and history archiving. */
export function createOutdatedCommentsController(opts: {
  readonly getComments: () => readonly ArtifactComment[];
  readonly saveComment: (input: { readonly id?: string; readonly anchor: ArtifactCommentAnchor; readonly body: string; readonly status?: ArtifactComment["status"] }) => Promise<ArtifactComment | null>;
  readonly resolveComment: (id: string, resolved: boolean, options?: { readonly archiveHistory?: boolean }) => Promise<void>;
  readonly setAnnotateMode: (next: boolean) => void;
  readonly onStartNewAnchor: (anchor: ArtifactCommentAnchor, topY?: number, anchorH?: number) => void;
}): OutdatedCommentsController {
  const reanchoringId = signal<string | null>(null);
  const showGhost = signal(false);
  let controllerGen = 0;
  const reanchoringComment = (): ArtifactComment | null => {
    const id = reanchoringId();
    return id ? (opts.getComments().find((c) => c.id === id) ?? null) : null;
  };
  const startReanchor = (comment: ArtifactComment) => { reanchoringId.set(comment.id); opts.setAnnotateMode(true); };
  const cancelReanchor = () => { reanchoringId.set(null); opts.setAnnotateMode(false); };
  const reset = () => { controllerGen += 1; reanchoringId.set(null); showGhost.set(false); };
  const archiveComment = async (comment: ArtifactComment) => {
    const g = controllerGen;
    if (reanchoringId() === comment.id) cancelReanchor();
    try {
      await opts.resolveComment(comment.id, true, { archiveHistory: true });
      if (g === controllerGen) droneToast.push({ title: ledgerStr("outdated.archivedToast"), tone: "info", kind: "info" });
    } catch {
      if (g === controllerGen) droneToast.push({ title: ledgerStr("scope.actionFailed"), tone: "error", kind: "error" });
    }
  };
  const handlePickedAnchor = async (anchor: ArtifactCommentAnchor, topY?: number, anchorH?: number) => {
    const target = reanchoringComment();
    opts.setAnnotateMode(false);
    if (!target) { opts.onStartNewAnchor(anchor, topY, anchorH); return; }
    const g = controllerGen;
    reanchoringId.set(null);
    try {
      const saved = await opts.saveComment({ id: target.id, anchor, body: target.body, status: "draft" });
      if (g === controllerGen && saved) droneToast.push({ title: ledgerStr("outdated.reanchoredToast"), tone: "success", kind: "confirm" });
    } catch {
      if (g === controllerGen) droneToast.push({ title: ledgerStr("scope.actionFailed"), tone: "error", kind: "error" });
    }
  };
  return {
    reanchoringCommentId: () => reanchoringId(),
    reanchoringComment,
    showOutdatedGhost: () => showGhost(),
    toggleGhost: () => showGhost.set(!showGhost()),
    startReanchor, cancelReanchor, reset, archiveComment, handlePickedAnchor,
  };
}
