import { SystemOs } from "drone-host-nshm";
import { isAbsoluteOrTildeLocalPath, unwrapLocalFileUri } from "./artifact-path-resolver";

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|x-icon);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_NATIVE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|x-icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

export function isAbsoluteLocalPath(path: string): boolean {
  return isAbsoluteOrTildeLocalPath(path);
}

export function toFileImageSrc(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  if (SAFE_RASTER_DATA_IMAGE_RE.test(normalized)) return normalized;
  if (normalized.startsWith("file://")) return normalized;
  return normalized.startsWith("/") ? `file://${encodeURI(normalized)}` : `file:///${encodeURI(normalized)}`;
}

type NativeImageReader = { readImageDataUrl?: (path: string) => Promise<string> };

export const IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH = 1600;
export const IMAGE_ORIGINAL_UPGRADE_ZOOM_THRESHOLD = 1.5;
export const IMAGE_TOO_LARGE_PIXELS_CODE = "IMAGE_TOO_LARGE_PIXELS";

export interface ImageThumbnailReader {
  readImageThumbnail?: (
    input: { readonly path: string; readonly cwd?: string; readonly maxWidth?: number },
    cwd?: string,
  ) => Promise<{
    readonly dataUrl?: string;
    readonly width?: number;
    readonly height?: number;
    readonly isThumbnail?: boolean;
  }>;
}

export interface ResolveImagePreviewOptions {
  readonly thumbnailReader?: ImageThumbnailReader;
  readonly cwd?: string;
  readonly maxWidth?: number;
  readonly preferOriginal?: boolean;
  readonly nativeReader?: NativeImageReader;
}

export interface ResolvedImagePreview {
  readonly src: string | null;
  readonly error: string | null;
  readonly isThumbnail: boolean;
  readonly tooLargePixels: boolean;
  readonly dimensions?: { readonly width: number; readonly height: number } | null;
}

export function isImageTooLargePixelsError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return message.includes(IMAGE_TOO_LARGE_PIXELS_CODE);
}

export function formatImageLoadError(error: string | null | undefined, isZh: boolean): string {
  if (isImageTooLargePixelsError(error)) {
    return isZh
      ? "该图片像素尺寸过大（超出 48MP 安全预览上限），为避免内存溢出已停止原图加载，请点击「用系统预览打开」查看原图。"
      : "This image exceeds the 48MP inline preview pixel limit to prevent out-of-memory crashes. Use \"Open in System Viewer\" to inspect the original.";
  }
  return error?.trim() || (isZh ? "图片读取失败" : "Failed to load image");
}

/**
 * Resolves a local image file path into a `data:<mime>;base64,...` URI via native `SystemOs`
 * so `<Image>` renders arbitrary workspace images without tripping `nsh`'s `file://` fs capability gate.
 */
export async function resolveLocalImageSrc(
  rawPath: string,
  reader: NativeImageReader | undefined = SystemOs as unknown as NativeImageReader,
): Promise<{ readonly src: string | null; readonly error: string | null }> {
  const trimmed = rawPath.trim();
  if (!trimmed) return { src: null, error: "Empty image path" };
  if (/^data:/i.test(trimmed)) {
    return SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)
      ? { src: trimmed, error: null }
      : { src: null, error: "Unsupported image data URI" };
  }
  const unwrapped = unwrapLocalFileUri(trimmed);
  if (!unwrapped.ok || !isAbsoluteLocalPath(unwrapped.path)) {
    return { src: null, error: "Invalid image path" };
  }
  const decoded = unwrapped.path;
  if (typeof reader?.readImageDataUrl === "function") {
    try {
      const dataUrl = await reader.readImageDataUrl(decoded);
      if (typeof dataUrl === "string" && SAFE_NATIVE_DATA_IMAGE_RE.test(dataUrl)) {
        return { src: dataUrl, error: null };
      }
      return { src: null, error: "Unsupported image data returned" };
    } catch (err) {
      return { src: null, error: err instanceof Error ? err.message : String(err ?? "Failed to read image") };
    }
  }
  return { src: toFileImageSrc(decoded), error: null };
}

/**
 * Thumbnail-first preview resolver: prefers host `workspace.readImageThumbnail({ maxWidth: 1600 })`
 * to bound memory on 48MP+ scientific figures, and only falls back to `SystemOs.readImageDataUrl`
 * when the host returns no thumbnail or the caller explicitly requests original resolution.
 */
export async function resolveImagePreviewSrc(
  rawPath: string,
  options?: ResolveImagePreviewOptions,
): Promise<ResolvedImagePreview> {
  const trimmed = rawPath.trim();
  if (!trimmed) return { src: null, error: "Empty image path", isThumbnail: false, tooLargePixels: false };
  if (/^data:/i.test(trimmed)) {
    return SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)
      ? { src: trimmed, error: null, isThumbnail: false, tooLargePixels: false }
      : { src: null, error: "Unsupported image data URI", isThumbnail: false, tooLargePixels: false };
  }
  const unwrapped = unwrapLocalFileUri(trimmed);
  if (!unwrapped.ok || !isAbsoluteLocalPath(unwrapped.path)) {
    return { src: null, error: "Invalid image path", isThumbnail: false, tooLargePixels: false };
  }
  const decoded = unwrapped.path;
  const readThumb = options?.thumbnailReader?.readImageThumbnail;
  if (!options?.preferOriginal && typeof readThumb === "function") {
    try {
      const thumb = await readThumb({
        path: decoded,
        cwd: options?.cwd,
        maxWidth: options?.maxWidth ?? IMAGE_PREVIEW_THUMBNAIL_MAX_WIDTH,
      });
      if (thumb && typeof thumb.dataUrl === "string" && SAFE_NATIVE_DATA_IMAGE_RE.test(thumb.dataUrl)) {
        const dims =
          typeof thumb.width === "number" &&
          typeof thumb.height === "number" &&
          Number.isFinite(thumb.width) &&
          Number.isFinite(thumb.height) &&
          thumb.width > 0 &&
          thumb.height > 0
            ? { width: thumb.width, height: thumb.height }
            : null;
        return {
          src: thumb.dataUrl,
          error: null,
          isThumbnail: thumb.isThumbnail !== false,
          tooLargePixels: false,
          dimensions: dims,
        };
      }
    } catch {
      // Fall back to native local image reader when host thumbnail is unavailable
    }
  }
  const fallback = await resolveLocalImageSrc(rawPath, options?.nativeReader);
  return {
    src: fallback.src,
    error: fallback.error,
    isThumbnail: false,
    tooLargePixels: isImageTooLargePixelsError(fallback.error),
    dimensions: null,
  };
}
