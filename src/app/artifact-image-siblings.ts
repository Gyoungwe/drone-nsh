import { cleanup, effect, keymap, signal, untracked } from "nsh";
import type { ChatMessage, DroneClient, WorkspaceEntry } from "../client";
import { resolveWorkspaceFilePath } from "../screens/projects/project-helpers";
import { basenameOfPath } from "./artifact-path-resolver";
import { getSessionMessageLru } from "./session-message-lru";

export interface ArtifactSiblingImage {
  readonly path: string;
  readonly title: string;
}

const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|gif|bmp|svg|ico|tiff?)$/i;

export function isImageFilePath(path: string): boolean {
  return IMAGE_EXT_RE.test(path.trim());
}

export function normalizeImagePath(path: string): string {
  return path.trim().replace(/\\/g, "/").replace(/\/+$/, "");
}

function parentDirOf(posixPath: string): string {
  const idx = posixPath.lastIndexOf("/");
  if (idx <= 0) return idx === 0 ? "/" : "";
  return posixPath.slice(0, idx);
}

function dedupeSiblings(items: readonly ArtifactSiblingImage[]): ArtifactSiblingImage[] {
  const seen = new Set<string>();
  const out: ArtifactSiblingImage[] = [];
  for (const item of items) {
    const key = normalizeImagePath(item.path);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ path: item.path, title: item.title || basenameOfPath(item.path) });
  }
  return out;
}

function resolveCandidate(rawPath: string, cwd?: string): string {
  const norm = normalizeImagePath(rawPath);
  if (norm.startsWith("/") || norm.startsWith("~") || /^[A-Za-z]:\//.test(norm)) {
    return rawPath;
  }
  return cwd ? resolveWorkspaceFilePath(cwd, rawPath) : rawPath;
}

/**
 * Extract sibling images from the active session's turn gallery or deliverable batches.
 * Prefers the specific turn's inline gallery batch containing `currentPath`, falling back to
 * all deduplicated session images if `currentPath` appears in deliverables.
 */
export function extractSessionImageSiblings(
  messages: readonly ChatMessage[],
  currentPath: string,
  cwd?: string,
): ArtifactSiblingImage[] {
  const target = normalizeImagePath(currentPath);
  if (!target) return [];

  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i]!;
    const turnImages = (msg.images ?? [])
      .filter((img) => img.exists !== false && Boolean(img.path))
      .map((img) => {
        const full = resolveCandidate(img.path, cwd);
        return { path: full, title: img.title || basenameOfPath(img.relativePath || full) };
      });
    const dedupedTurn = dedupeSiblings(turnImages);
    if (dedupedTurn.some((item) => normalizeImagePath(item.path) === target)) {
      return dedupedTurn;
    }
  }

  const allSessionImages: ArtifactSiblingImage[] = [];
  for (const msg of messages) {
    for (const img of msg.images ?? []) {
      if (img.exists === false || !img.path) continue;
      const full = resolveCandidate(img.path, cwd);
      allSessionImages.push({ path: full, title: img.title || basenameOfPath(img.relativePath || full) });
    }
    for (const del of msg.deliverables ?? []) {
      if (del.exists === false || !del.path || !isImageFilePath(del.path)) continue;
      const full = resolveCandidate(del.path, cwd);
      allSessionImages.push({ path: full, title: del.title || basenameOfPath(del.relativePath || full) });
    }
  }
  const dedupedAll = dedupeSiblings(allSessionImages);
  return dedupedAll.some((item) => normalizeImagePath(item.path) === target) ? dedupedAll : [];
}

/**
 * Resolve sibling images for Prev/Next (`← / →`) navigation in the Right Inspector:
 * (a) explicit gallery batch or current turn/session gallery batch, OR
 * (b) sibling image files in the same directory via `client.workspace.listFiles`.
 */
export async function resolveSiblingImages(opts: {
  readonly currentPath: string;
  readonly explicitSiblings?: readonly ArtifactSiblingImage[];
  readonly client?: DroneClient | null;
  readonly sessionId?: string | null;
  readonly cwd?: string;
}): Promise<ArtifactSiblingImage[]> {
  const target = normalizeImagePath(opts.currentPath);
  if (!target || !isImageFilePath(target)) return [];

  if (opts.explicitSiblings && opts.explicitSiblings.length > 0) {
    const explicit = dedupeSiblings(opts.explicitSiblings);
    if (explicit.some((item) => normalizeImagePath(item.path) === target)) {
      return explicit;
    }
  }

  if (opts.client && opts.sessionId) {
    const cached = getSessionMessageLru(opts.client).get(opts.sessionId);
    if (cached?.messages?.length) {
      const fromSession = extractSessionImageSiblings(cached.messages, target, cached.meta?.cwd ?? opts.cwd);
      if (fromSession.length > 0) return fromSession;
    }
  }

  const listFiles = opts.client?.workspace?.listFiles;
  if (typeof listFiles !== "function") return [];

  const dir = parentDirOf(target);
  if (!dir) return [];

  try {
    const normCwd = opts.cwd ? normalizeImagePath(opts.cwd) : "";
    let entries: WorkspaceEntry[];
    if (normCwd && (dir === normCwd || dir.startsWith(`${normCwd}/`))) {
      const subPath = dir === normCwd ? undefined : dir.slice(normCwd.length + 1);
      entries = await listFiles(opts.cwd!, subPath);
    } else {
      entries = await listFiles(dir);
    }
    const siblings = entries
      .filter((entry) => entry.kind === "file" && isImageFilePath(entry.name || entry.path))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((entry) => {
        const entryPath = normalizeImagePath(entry.path);
        const fullPath =
          entryPath.startsWith("/") || /^[A-Za-z]:\//.test(entryPath)
            ? entry.path
            : normCwd && (dir === normCwd || dir.startsWith(`${normCwd}/`))
              ? resolveWorkspaceFilePath(opts.cwd!, entry.path)
              : `${dir}/${entry.name}`;
        return { path: fullPath, title: entry.name || basenameOfPath(fullPath) };
      });
    return dedupeSiblings(siblings);
  } catch {
    return [];
  }
}

/** Reactive sibling-image navigation controller with `ArrowLeft` / `ArrowRight` keymap binding. */
export function createArtifactImageNavigation(opts: {
  readonly getPath: () => string;
  readonly isImage: () => boolean;
  readonly getExplicitSiblings: () => readonly ArtifactSiblingImage[] | undefined;
  readonly getClient: () => DroneClient | null | undefined;
  readonly getSessionId: () => string | null | undefined;
  readonly getCwd: () => string | undefined;
  readonly onNavigate: (next: ArtifactSiblingImage) => void;
}) {
  const siblings = signal<readonly ArtifactSiblingImage[]>([]);
  let seq = 0;

  effect(() => {
    const path = opts.getPath();
    const isImg = opts.isImage();
    const explicit = opts.getExplicitSiblings();
    const mySeq = ++seq;
    cleanup(() => {
      seq += 1;
    });
    if (!isImg || !path) {
      untracked(() => siblings.set([]));
      return;
    }
    void resolveSiblingImages({
      currentPath: path,
      explicitSiblings: explicit,
      client: opts.getClient(),
      sessionId: opts.getSessionId(),
      cwd: opts.getCwd(),
    }).then((list) => {
      if (mySeq === seq) siblings.set(list);
    });
  });

  const activeIndex = () => {
    const target = normalizeImagePath(opts.getPath());
    return target ? siblings().findIndex((item) => normalizeImagePath(item.path) === target) : -1;
  };

  const step = (delta: -1 | 1) => {
    const list = siblings();
    const idx = activeIndex();
    if (list.length <= 1 || idx < 0) return;
    const next = list[(idx + delta + list.length) % list.length];
    if (next) opts.onNavigate(next);
  };

  effect(() => {
    if (!opts.isImage() || siblings().length <= 1) return;
    return keymap.bind({ left: () => step(-1), right: () => step(1) }, { when: "notEditing" });
  });

  return { siblings, activeIndex, step };
}
