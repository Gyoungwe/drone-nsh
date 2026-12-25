import type { ChatInlineImage } from "../../client";
import { pathBasename } from "../../lib/format";
import { isDeliverableImageArtifact } from "./InlineImageGallery";
import type { DeliveryArtifactItem } from "./turn-deliverables";

export type GalleryDeliveryBadge = "primary" | "delivered";

export interface TurnDeliverableDedupeResult {
  readonly remainingDeliverables: readonly DeliveryArtifactItem[];
  readonly galleryBadges: Readonly<Record<number, GalleryDeliveryBadge>>;
  readonly dedupedImageCount: number;
}

const WIN_DRIVE_RE = /^[A-Za-z]:[\\/]/;

function isRooted(p: string): boolean {
  return /^\/(?![\\/])/.test(p) || WIN_DRIVE_RE.test(p);
}

function normalizePathKey(rawPath: string | undefined, cwd?: string): string {
  const trimmed = (rawPath ?? "").trim();
  if (!trimmed) return "";
  let combined = trimmed;
  if (!isRooted(trimmed) && !trimmed.startsWith("~/") && cwd) {
    combined = `${cwd.replace(/[/\\]+$/, "")}/${trimmed.replace(/^(?:\.\/)+/, "")}`;
  }
  const slashes = combined.replace(/\\/g, "/");
  const rooted = slashes.startsWith("/");
  const stack: string[] = [];
  for (const seg of slashes.split("/")) {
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

function hasDirectorySegment(rawPath: string | undefined): boolean {
  const trimmed = (rawPath ?? "").trim();
  return trimmed.length > 0 && /[\\/]/.test(trimmed);
}

function normalizeRelativeSegments(rawPath: string | undefined): string {
  const trimmed = (rawPath ?? "").trim();
  if (!trimmed || isRooted(trimmed) || trimmed.startsWith("~/")) return "";
  const stack: string[] = [];
  for (const seg of trimmed.replace(/\\/g, "/").split("/")) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      if (stack.length > 0 && stack[stack.length - 1] !== "..") stack.pop();
      else stack.push(seg);
      continue;
    }
    stack.push(seg);
  }
  return stack.join("/").toLowerCase();
}

function isBareFilenameDeliverable(item: DeliveryArtifactItem): boolean {
  if (
    !hasDirectorySegment(item.resolvedPath) &&
    !hasDirectorySegment(item.path) &&
    !hasDirectorySegment(item.relativePath)
  ) {
    return true;
  }
  return item.source === "content_fallback" && !hasDirectorySegment(item.path);
}

function basenameKey(rawPath: string | undefined): string {
  const base = pathBasename((rawPath ?? "").trim()).trim().toLowerCase();
  return base;
}

/**
 * Deduplicate turn deliverables against images already displayed in the same
 * message's `InlineImageGallery`.
 *
 * - Matched image deliverables are omitted from the lower `DeliveryArtifactCard`
 *   list and surfaced instead as a soft `"primary"` / `"delivered"` corner badge
 *   on the corresponding gallery tile.
 * - Cross-directory same-basename files (e.g. `dirA/fig1.png` vs `dirB/fig1.png`)
 *   are NEVER deduplicated: basename fallback only applies when a deliverable has
 *   no directory info and the gallery basename is unambiguous.
 * - Non-image deliverables (`.csv`, `.md`, `.pdf`, `.R`, `.py`, ...) and images
 *   not shown in `inlineImages` are preserved intact.
 */
export function dedupeTurnDeliverablesAgainstGallery(
  inlineImages: readonly ChatInlineImage[],
  deliverables: readonly DeliveryArtifactItem[],
  cwd?: string,
): TurnDeliverableDedupeResult {
  if (inlineImages.length === 0 || deliverables.length === 0) {
    return {
      remainingDeliverables: deliverables,
      galleryBadges: {},
      dedupedImageCount: 0,
    };
  }

  const byCanonicalPath = new Map<string, number>();
  const uniqueByBasename = new Map<string, number | null>();
  const galleryCanonicalPaths: Array<{ readonly idx: number; readonly path: string }> = [];

  inlineImages.forEach((img, idx) => {
    const rawPath = (img.path ?? "").trim();
    const rawRel = (img.relativePath ?? "").trim();
    const primaryKey = normalizePathKey(rawPath, cwd);
    if (primaryKey) {
      if (!byCanonicalPath.has(primaryKey)) byCanonicalPath.set(primaryKey, idx);
      galleryCanonicalPaths.push({ idx, path: primaryKey });
    }
    if (rawRel) {
      const relWithCwd = !rawPath || !isRooted(rawPath) ? normalizePathKey(rawRel, cwd) : "";
      if (relWithCwd && !byCanonicalPath.has(relWithCwd)) byCanonicalPath.set(relWithCwd, idx);
      const relBare = normalizeRelativeSegments(rawRel);
      if (relBare && !cwd && !byCanonicalPath.has(relBare)) byCanonicalPath.set(relBare, idx);
    }
    const base = basenameKey(rawRel || rawPath);
    if (base) {
      if (!uniqueByBasename.has(base)) uniqueByBasename.set(base, idx);
      else if (uniqueByBasename.get(base) !== idx) uniqueByBasename.set(base, null);
    }
  });

  const badges: Record<number, GalleryDeliveryBadge> = {};
  const remaining: DeliveryArtifactItem[] = [];
  let dedupedImageCount = 0;

  for (const item of deliverables) {
    if (!isDeliverableImageArtifact(item)) {
      remaining.push(item);
      continue;
    }

    const itemRooted = isRooted((item.resolvedPath ?? "").trim()) || isRooted((item.path ?? "").trim());
    const candidateKeys = [
      normalizePathKey(item.resolvedPath, cwd),
      normalizePathKey(item.path, cwd),
      ...(itemRooted ? [] : [normalizePathKey(item.relativePath, cwd)]),
    ];
    let matchedIdx: number | undefined;
    for (const k of candidateKeys) {
      if (k && byCanonicalPath.has(k)) {
        matchedIdx = byCanonicalPath.get(k);
        break;
      }
    }

    // When `cwd` is absent and the deliverable only has a relative path with directory segments,
    // allow an unambiguous segment-boundary suffix match against rooted gallery paths.
    if (matchedIdx === undefined && !itemRooted) {
      const relCandidate = normalizeRelativeSegments(item.relativePath || item.path || item.resolvedPath);
      if (relCandidate && relCandidate.includes("/")) {
        const suffix = `/${relCandidate}`;
        let hit: number | undefined;
        let ambiguous = false;
        for (const entry of galleryCanonicalPaths) {
          if (entry.path === relCandidate || entry.path.endsWith(suffix)) {
            if (hit === undefined) hit = entry.idx;
            else if (hit !== entry.idx) { ambiguous = true; break; }
          }
        }
        if (hit !== undefined && !ambiguous) matchedIdx = hit;
      }
    }

    // Bare-filename fallback: ONLY when the deliverable carries no directory path
    // and the basename uniquely identifies a single gallery tile.
    if (matchedIdx === undefined && isBareFilenameDeliverable(item)) {
      const base = basenameKey(item.name || item.relativePath || item.path);
      const uniqueHit = base ? uniqueByBasename.get(base) : undefined;
      if (typeof uniqueHit === "number") matchedIdx = uniqueHit;
    }

    if (matchedIdx !== undefined) {
      dedupedImageCount += 1;
      if (item.primary === true) {
        badges[matchedIdx] = "primary";
      } else if (badges[matchedIdx] !== "primary") {
        badges[matchedIdx] = "delivered";
      }
    } else {
      remaining.push(item);
    }
  }

  return {
    remainingDeliverables: remaining,
    galleryBadges: badges,
    dedupedImageCount,
  };
}
