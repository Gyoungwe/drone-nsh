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
  const byBasename = new Map<string, number>();

  inlineImages.forEach((img, idx) => {
    const keys = [
      normalizePathKey(img.path, cwd),
      normalizePathKey(img.relativePath, cwd),
    ];
    for (const k of keys) {
      if (k && !byCanonicalPath.has(k)) byCanonicalPath.set(k, idx);
    }
    const base = basenameKey(img.relativePath || img.path);
    if (base && !byBasename.has(base)) byBasename.set(base, idx);
  });

  const badges: Record<number, GalleryDeliveryBadge> = {};
  const remaining: DeliveryArtifactItem[] = [];
  let dedupedImageCount = 0;

  for (const item of deliverables) {
    if (!isDeliverableImageArtifact(item)) {
      remaining.push(item);
      continue;
    }

    const candidateKeys = [
      normalizePathKey(item.resolvedPath, cwd),
      normalizePathKey(item.path, cwd),
      normalizePathKey(item.relativePath, cwd),
    ];
    let matchedIdx: number | undefined;
    for (const k of candidateKeys) {
      if (k && byCanonicalPath.has(k)) {
        matchedIdx = byCanonicalPath.get(k);
        break;
      }
    }
    if (matchedIdx === undefined) {
      const base = basenameKey(item.name || item.relativePath || item.path);
      if (base && byBasename.has(base)) {
        matchedIdx = byBasename.get(base);
      }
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
