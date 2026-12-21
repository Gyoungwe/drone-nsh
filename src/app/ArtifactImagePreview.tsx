import { SystemOs } from "drone-host-nshm";
import { effect, Image, signal, Text, View } from "nsh";
import { language } from "../i18n";
import { MetaTag, V2Button } from "../primitives";
import { decodeFileUri } from "../screens/conversation/attachment-format";
import { palette, RADIUS, TYPOGRAPHY } from "../theme";

const SAFE_RASTER_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|x-icon);base64,[A-Za-z0-9+/=]+$/i;
const SAFE_NATIVE_DATA_IMAGE_RE =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|bmp|x-icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

export function isAbsoluteLocalPath(path: string): boolean {
  return (
    /^(?:\/(?!\/)|[A-Za-z]:[\\/])/.test(path) &&
    !/[\u0000-\u001f\u007f]/.test(path) &&
    !path.split(/[\\/]/).includes("..")
  );
}

export function toFileImageSrc(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  if (SAFE_RASTER_DATA_IMAGE_RE.test(normalized)) return normalized;
  if (normalized.startsWith("file://")) return normalized;
  return normalized.startsWith("/") ? `file://${encodeURI(normalized)}` : `file:///${encodeURI(normalized)}`;
}

type NativeImageReader = {
  readImageDataUrl?: (path: string) => Promise<string>;
};

/**
 * Resolves a local image file path into a `data:<mime>;base64,...` URI via native `SystemOs`
 * so `<Image>` renders arbitrary workspace images without tripping `nsh`'s `file://` fs capability gate.
 * Falls back to `toFileImageSrc` only for validated local paths when native reading is unavailable
 * (e.g. headless mock tests).
 */
export async function resolveLocalImageSrc(
  rawPath: string,
  reader: NativeImageReader | undefined = SystemOs as unknown as NativeImageReader,
): Promise<{ readonly src: string | null; readonly error: string | null }> {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return { src: null, error: "Empty image path" };
  }
  if (/^data:/i.test(trimmed)) {
    if (SAFE_RASTER_DATA_IMAGE_RE.test(trimmed)) {
      return { src: trimmed, error: null };
    }
    return { src: null, error: "Unsupported image data URI" };
  }
  const decoded = decodeFileUri(trimmed);
  if (!decoded || !isAbsoluteLocalPath(decoded)) {
    return { src: null, error: "Invalid image path" };
  }
  if (typeof reader?.readImageDataUrl === "function") {
    try {
      const dataUrl = await reader.readImageDataUrl(decoded);
      if (typeof dataUrl === "string" && SAFE_NATIVE_DATA_IMAGE_RE.test(dataUrl)) {
        return { src: dataUrl, error: null };
      }
      return { src: null, error: "Unsupported image data returned" };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? "Failed to read image");
      return { src: null, error: msg };
    }
  }
  return { src: toFileImageSrc(decoded), error: null };
}

export interface ArtifactImagePreviewProps {
  readonly path: string;
  readonly title: string;
  readonly maxHeight: number;
  readonly onOpenExternal?: () => void;
}

export function ArtifactImagePreview(props: ArtifactImagePreviewProps) {
  const isZh = () => language() === "zh";
  const resolvedSrc = signal<string | null>(null);
  const loading = signal(false);
  const loadError = signal<string | null>(null);
  const naturalSize = signal<{ width: number; height: number } | null>(null);
  let loadSeq = 0;

  effect(() => {
    const filePath = props.path;
    const seq = ++loadSeq;
    resolvedSrc.set(null);
    loadError.set(null);
    naturalSize.set(null);

    if (!filePath.trim()) {
      loading.set(false);
      loadError.set(isZh() ? "图片路径无效" : "Invalid image path");
      return;
    }

    loading.set(true);
    void resolveLocalImageSrc(filePath).then((result) => {
      if (seq !== loadSeq) return;
      loading.set(false);
      if (result.error || !result.src) {
        loadError.set(result.error ?? (isZh() ? "图片读取失败" : "Failed to load image"));
        return;
      }
      resolvedSrc.set(result.src);
    });
  });

  const stageHeight = () => Math.max(240, props.maxHeight - 88);

  return (
    <View
      testID="artifact-preview-image-card"
      style={{
        width: "100%",
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        padding: 10,
        gap: 8,
      }}
    >
      <If when={loading()}>
        <View
          testID="artifact-preview-image-loading"
          style={{
            width: "100%",
            height: stageHeight(),
            borderRadius: RADIUS.control,
            backgroundColor: palette().canvas,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {isZh() ? "正在加载图片…" : "Loading image…"}
          </Text>
        </View>
      </If>

      <If when={!loading() && Boolean(loadError())}>
        <View
          testID="artifact-preview-image-error"
          style={{
            width: "100%",
            minHeight: 140,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: palette().surfaceSubtle,
            padding: 14,
            gap: 8,
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().destructive }}>
            {isZh() ? "无法内嵌预览该图片" : "Unable to preview image inline"}
          </Text>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted, lineHeight: 18 }}>
            {loadError() ?? ""}
          </Text>
          <If when={Boolean(props.onOpenExternal)}>
            <View style={{ flexDirection: "row", paddingTop: 2 }}>
              <V2Button
                testID="artifact-preview-image-open-btn"
                variant="primary"
                size="xs"
                onPress={() => props.onOpenExternal?.()}
              >
                {isZh() ? "用系统预览打开" : "Open in System Viewer"}
              </V2Button>
            </View>
          </If>
        </View>
      </If>

      <If when={!loading() && !loadError() && Boolean(resolvedSrc())}>
        <Image
          testID="artifact-preview-image"
          src={resolvedSrc() ?? ""}
          onLoad={(e) => {
            if (e?.size?.width > 0 && e?.size?.height > 0) {
              naturalSize.set({ width: e.size.width, height: e.size.height });
            }
          }}
          onError={(e) => {
            loadError.set(
              e?.message || (isZh() ? "图片解码失败，可尝试使用系统预览打开。" : "Failed to decode image."),
            );
          }}
          style={{
            width: "100%",
            height: stageHeight(),
            objectFit: "contain",
            borderRadius: RADIUS.control,
            backgroundColor: palette().canvas,
          }}
        />
      </If>

      <View style={{ gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
          <Text
            style={{
              flex: 1,
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: palette().ink,
              numberOfLines: 1,
              textOverflow: "ellipsis",
            }}
          >
            {props.title}
          </Text>
          <If when={naturalSize() !== null}>
            <MetaTag testID="artifact-preview-image-dimensions">
              {`${naturalSize()?.width ?? 0} × ${naturalSize()?.height ?? 0}`}
            </MetaTag>
          </If>
        </View>
        <Text
          style={{
            fontSize: TYPOGRAPHY.fontSize.xs,
            fontFamily: "monospace",
            color: palette().inkSubtle,
            numberOfLines: 2,
            textOverflow: "ellipsis",
          }}
        >
          {props.path}
        </Text>
      </View>
    </View>
  );
}
