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
