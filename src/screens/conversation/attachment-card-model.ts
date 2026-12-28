import { SystemOs } from "drone-host-nshm";
import type { DroneClient } from "../../client";
import type { UiIconName } from "../../primitives";
import type { AttachmentDocumentToneKey } from "../../theme";
import { decodeFileUri, extractFileExtension } from "./attachment-format";

export type AttachmentCardCategory = "image" | AttachmentDocumentToneKey;

export const COMPOSER_THUMB_MAX_WIDTH = 160;
export const LIGHTBOX_THUMB_MAX_WIDTH = 1600;
export const NATIVE_FALLBACK_MAX_BYTES = 2 * 1024 * 1024;

const THUMB_CACHE_MAX_ENTRIES = 96;
const THUMB_CACHE_MAX_BYTES = 8 * 1024 * 1024;

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|avif|x-icon);base64,[A-Za-z0-9+/=]+$/i;

const IMAGE_EXTS = new Set([
  "png", "jpg", "jpeg", "webp", "gif", "bmp", "tif", "tiff", "avif", "heic", "ico",
]);

const DATA_EXTS = new Set([
  "csv", "tsv", "xlsx", "xls", "ods", "parquet", "feather", "json", "jsonl",
  "mtx", "loom", "npy", "npz",
]);

const BIO_EXTS = new Set([
  "fa", "fasta", "fna", "faa", "fq", "fastq", "bam", "sam", "cram",
  "vcf", "bcf", "bed", "gtf", "gff", "gff3", "h5", "h5ad", "hdf5",
  "nwk", "newick", "nex", "nexus", "phy", "aln", "rds", "rda", "rdata",
]);

const CODE_EXTS = new Set([
  "py", "r", "rmd", "ipynb", "ts", "tsx", "js", "jsx", "mjs", "cjs",
  "sh", "bash", "zsh", "rs", "sql", "nf", "smk", "tex", "bib", "md", "markdown",
]);

export function classifyAttachmentCategory(
  nameOrPath: string,
  kindHint?: string,
): AttachmentCardCategory {
  const ext = extractFileExtension(nameOrPath);
  if (kindHint === "image" || IMAGE_EXTS.has(ext)) return "image";
  if (ext === "pdf") return "pdf";
  if (DATA_EXTS.has(ext)) return "data";
  if (BIO_EXTS.has(ext) || CODE_EXTS.has(ext)) return "bioCode";
  return "generic";
}

export function resolveAttachmentIconName(
  nameOrPath: string,
  category: AttachmentCardCategory,
): UiIconName {
  if (category === "image") return "image";
  if (category === "pdf") return "file-text";
  if (category === "data") return "table";
  if (category === "bioCode") {
    const ext = extractFileExtension(nameOrPath);
    return BIO_EXTS.has(ext) ? "dna" : "code-2";
  }
  return "file-text";
}

export interface AttachmentThumbnailResult {
  readonly src: string | null;
  readonly width?: number;
  readonly height?: number;
  readonly error: string | null;
}

export interface NativeAttachmentImageReader {
  readonly readImageDataUrl?: (path: string) => Promise<string>;
}

export interface ResolveAttachmentThumbnailInput {
  readonly path: string;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly maxWidth?: number;
  readonly sizeBytes?: number;
  readonly client?: DroneClient;
  readonly nativeReader?: NativeAttachmentImageReader;
}

interface CacheEntry {
  readonly result: AttachmentThumbnailResult;
  readonly bytes: number;
}

const thumbCache = new Map<string, CacheEntry>();
const inflightRequests = new Map<string, Promise<AttachmentThumbnailResult>>();
const clientIds = new WeakMap<object, number>();
let nextClientId = 1;
let thumbCacheBytes = 0;

function getClientCacheId(client?: DroneClient): number {
  if (!client || typeof client !== "object") return 0;
  let id = clientIds.get(client);
  if (id === undefined) {
    id = nextClientId++;
    clientIds.set(client, id);
  }
  return id;
}

function makeCacheKey(
  decodedPath: string,
  maxWidth: number,
  sessionId?: string,
  cwd?: string,
  client?: DroneClient,
): string {
  return JSON.stringify([getClientCacheId(client), decodedPath, maxWidth, sessionId ?? "", cwd ?? ""]);
}

function writeThumbCache(key: string, result: AttachmentThumbnailResult): void {
  if (!result.src) return;
  const bytes = result.src.length;
  if (bytes > THUMB_CACHE_MAX_BYTES) return;
  const existing = thumbCache.get(key);
  if (existing) {
    thumbCacheBytes -= existing.bytes;
    thumbCache.delete(key);
  }
  while (
    thumbCache.size >= THUMB_CACHE_MAX_ENTRIES ||
    (thumbCacheBytes + bytes > THUMB_CACHE_MAX_BYTES && thumbCache.size > 0)
  ) {
    const oldestKey = thumbCache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = thumbCache.get(oldestKey);
    if (oldest) thumbCacheBytes -= oldest.bytes;
    thumbCache.delete(oldestKey);
  }
  thumbCache.set(key, { result, bytes });
  thumbCacheBytes += bytes;
}

export function clearAttachmentThumbnailCache(): void {
  thumbCache.clear();
  inflightRequests.clear();
  thumbCacheBytes = 0;
}

export function getAttachmentThumbnailCacheSize(): number {
  return thumbCache.size;
}

function isValidDataImage(value: unknown): value is string {
  return typeof value === "string" && SAFE_DATA_IMAGE_RE.test(value);
}

/**
 * Synchronous LRU cache peek so remounted/reflowed cards reuse cached thumbnails
 * immediately with zero loading flicker and zero duplicate RPCs.
 */
export function peekAttachmentThumbnailSrc(
  input: Pick<ResolveAttachmentThumbnailInput, "path" | "sessionId" | "cwd" | "maxWidth" | "client">,
): AttachmentThumbnailResult | null {
  const raw = input.path.trim();
  if (!raw) return null;
  if (/^data:/i.test(raw)) {
    return isValidDataImage(raw) ? { src: raw, error: null } : null;
  }
  const decoded = decodeFileUri(raw);
  if (!decoded) return null;
  const key = makeCacheKey(decoded, input.maxWidth ?? COMPOSER_THUMB_MAX_WIDTH, input.sessionId, input.cwd, input.client);
  const cached = thumbCache.get(key);
  if (!cached) return null;
  thumbCache.delete(key);
  thumbCache.set(key, cached);
  return cached.result;
}

/** Evicts a cached thumbnail (e.g. after `<Image onError>`) so corrupt data does not persist. */
export function evictAttachmentThumbnail(
  input: Pick<ResolveAttachmentThumbnailInput, "path" | "sessionId" | "cwd" | "maxWidth" | "client">,
): void {
  const decoded = decodeFileUri(input.path.trim());
  if (!decoded) return;
  const key = makeCacheKey(decoded, input.maxWidth ?? COMPOSER_THUMB_MAX_WIDTH, input.sessionId, input.cwd, input.client);
  const existing = thumbCache.get(key);
  if (existing) {
    thumbCacheBytes -= existing.bytes;
    thumbCache.delete(key);
  }
}

/**
 * Zero-OOM 3-tier attachment thumbnail resolver:
 * 1) Never returns a `file://` URI (avoids NSH fs-sandbox transparent holes & CJK encoding bugs).
 * 2) Prefers `client.workspace.readAttachmentThumbnail({ path, sessionId, cwd, maxWidth })`.
 * 3) Falls back to `client.workspace.readImageThumbnail({ path, cwd, maxWidth })` on older hosts.
 * 4) Only falls back to `SystemOs.readImageDataUrl` when `sizeBytes` is known, positive, and <= 2 MiB.
 */
export async function resolveAttachmentThumbnailSrc(
  input: ResolveAttachmentThumbnailInput,
): Promise<AttachmentThumbnailResult> {
  const raw = input.path.trim();
  if (!raw) return { src: null, error: "empty_path" };
  if (/^data:/i.test(raw)) {
    return isValidDataImage(raw)
      ? { src: raw, error: null }
      : { src: null, error: "unsupported_data_uri" };
  }

  const decoded = decodeFileUri(raw);
  if (!decoded) return { src: null, error: "invalid_path" };

  const maxWidth = input.maxWidth ?? COMPOSER_THUMB_MAX_WIDTH;
  const key = makeCacheKey(decoded, maxWidth, input.sessionId, input.cwd, input.client);

  const cached = thumbCache.get(key);
  if (cached) {
    // Refresh LRU order.
    thumbCache.delete(key);
    thumbCache.set(key, cached);
    return cached.result;
  }

  const existingInflight = inflightRequests.get(key);
  if (existingInflight) return existingInflight;

  const task = (async (): Promise<AttachmentThumbnailResult> => {
    const readAttachThumb = input.client?.workspace?.readAttachmentThumbnail;
    if (typeof readAttachThumb === "function") {
      try {
        const res = await readAttachThumb({
          path: decoded,
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
          ...(input.cwd ? { cwd: input.cwd } : {}),
          maxWidth,
        });
        if (res && isValidDataImage(res.dataUrl)) {
          const ok: AttachmentThumbnailResult = {
            src: res.dataUrl,
            width: res.width,
            height: res.height,
            error: null,
          };
          writeThumbCache(key, ok);
          return ok;
        }
      } catch {
        // Fall through to legacy thumbnail or guarded fallback.
      }
    }

    const readLegacyThumb = input.client?.workspace?.readImageThumbnail;
    if (typeof readLegacyThumb === "function") {
      try {
        const res = await readLegacyThumb({
          path: decoded,
          ...(input.cwd ? { cwd: input.cwd } : {}),
          maxWidth,
        });
        if (res && isValidDataImage(res.dataUrl)) {
          const ok: AttachmentThumbnailResult = {
            src: res.dataUrl,
            width: res.width,
            height: res.height,
            error: null,
          };
          writeThumbCache(key, ok);
          return ok;
        }
      } catch {
        // Fall through to guarded native fallback.
      }
    }

    const canUseNativeFallback =
      typeof input.sizeBytes === "number" &&
      Number.isFinite(input.sizeBytes) &&
      input.sizeBytes > 0 &&
      input.sizeBytes <= NATIVE_FALLBACK_MAX_BYTES;

    if (canUseNativeFallback) {
      const nativeReader =
        input.nativeReader ?? (SystemOs as unknown as NativeAttachmentImageReader | undefined);
      if (typeof nativeReader?.readImageDataUrl === "function") {
        try {
          const dataUrl = await nativeReader.readImageDataUrl(decoded);
          if (isValidDataImage(dataUrl)) {
            const ok: AttachmentThumbnailResult = { src: dataUrl, error: null };
            writeThumbCache(key, ok);
            return ok;
          }
        } catch {
          // Graceful fallback placeholder.
        }
      }
    }

    return { src: null, error: "thumbnail_unavailable" };
  })();

  inflightRequests.set(key, task);
  try {
    return await task;
  } finally {
    inflightRequests.delete(key);
  }
}
