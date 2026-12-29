import { cleanup, effect, Image, keymap, signal, Text, untracked, View } from "nsh";
import { basenameOfPath } from "../../app/artifact-path-resolver";
import type { ChatInlineImage, DroneClient } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import {
  evictAttachmentThumbnail,
  LIGHTBOX_THUMB_MAX_WIDTH,
  peekAttachmentThumbnailSrc,
  resolveAttachmentThumbnailSrc,
} from "./attachment-card-model";

export type LightboxImageItem = ChatInlineImage & { readonly sizeBytes?: number };

export interface ImageLightboxModalProps {
  readonly open: boolean;
  readonly images: readonly LightboxImageItem[];
  readonly activeIndex: number;
  readonly client?: DroneClient;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly onChangeIndex: (nextIndex: number) => void;
  readonly onClose: () => void;
  readonly onOpenFile?: (path: string, title: string) => void;
}

export function ImageLightboxModal(props: ImageLightboxModalProps) {
  const zh = () => language() === "zh";
  const src = signal<string | null>(null);
  const loading = signal(false);
  const missing = signal(false);
  const dims = signal<{ width: number; height: number } | null>(null);
  let loadSeq = 0;

  const currentImage = (): LightboxImageItem | null => {
    const list = props.images;
    if (list.length === 0) return null;
    const clamped = Math.max(0, Math.min(props.activeIndex, list.length - 1));
    return list[clamped] ?? null;
  };

  const stepBy = (delta: number) => {
    const total = props.images.length;
    if (total <= 1) return;
    const next = (props.activeIndex + delta + total) % total;
    props.onChangeIndex(next);
  };

  effect(() => {
    if (!props.open || props.images.length <= 1) return;
    return keymap.bind(
      {
        left: () => stepBy(-1),
        right: () => stepBy(1),
      },
      { when: "notEditing" },
    );
  });

  effect(() => {
    const item = currentImage();
    const isOpen = props.open;
    const sessionId = props.sessionId;
    const cwd = props.cwd;
    const client = props.client;
    const seq = ++loadSeq;
    cleanup(() => {
      loadSeq += 1;
    });
    untracked(() => {
      if (!isOpen || !item) {
        src.set(null);
        missing.set(false);
        dims.set(null);
        loading.set(false);
        return;
      }
      if (item.exists === false) {
        src.set(null);
        dims.set(null);
        loading.set(false);
        missing.set(true);
        return;
      }
      const cached = peekAttachmentThumbnailSrc({
        path: item.path,
        sessionId,
        cwd,
        maxWidth: LIGHTBOX_THUMB_MAX_WIDTH,
        client,
      });
      if (cached?.src) {
        src.set(cached.src);
        missing.set(false);
        loading.set(false);
        dims.set(cached.width && cached.height ? { width: cached.width, height: cached.height } : null);
        return;
      }
      src.set(null);
      missing.set(false);
      dims.set(null);
      loading.set(true);

      void resolveAttachmentThumbnailSrc({
        path: item.path,
        sessionId,
        cwd,
        sizeBytes: item.sizeBytes,
        maxWidth: LIGHTBOX_THUMB_MAX_WIDTH,
        client,
      })
        .then((res) => {
          if (seq !== loadSeq) return;
          loading.set(false);
          if (!res.src) {
            missing.set(true);
            return;
          }
          src.set(res.src);
          if (res.width && res.height) dims.set({ width: res.width, height: res.height });
        })
        .catch(() => {
          if (seq !== loadSeq) return;
          loading.set(false);
          missing.set(true);
        });
    });
  });

  const label = () => {
    const item = currentImage();
    if (!item) return "";
    return item.title || basenameOfPath(item.relativePath || item.path);
  };

  const counterText = () =>
    props.images.length > 0 ? `${Math.min(props.activeIndex + 1, props.images.length)} / ${props.images.length}` : undefined;

  return (
    <EditorialModal
      testID="inline-gallery-lightbox"
      open={props.open}
      size="lg"
      title={label()}
      subtitle={currentImage()?.relativePath || currentImage()?.path}
      badgeText={counterText()}
      badgeTestID="inline-gallery-lightbox-counter"
      closeOnEscape={true}
      closeOnBackdropClick={true}
      onClose={props.onClose}
      footer={
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", width: "100%", gap: 8 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={props.images.length > 1}>
              <V2Button
                testID="inline-gallery-lightbox-prev"
                variant="secondary"
                size="xs"
                onPress={() => stepBy(-1)}
              >
                {zh() ? "← 上一张" : "← Prev"}
              </V2Button>
              <V2Button
                testID="inline-gallery-lightbox-next"
                variant="secondary"
                size="xs"
                onPress={() => stepBy(1)}
              >
                {zh() ? "下一张 →" : "Next →"}
              </V2Button>
            </If>
            <If when={dims() !== null}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {`${dims()?.width ?? 0} × ${dims()?.height ?? 0}`}
              </Text>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <If when={Boolean(props.onOpenFile && currentImage())}>
              <V2Button
                testID="inline-gallery-lightbox-open-rail"
                variant="primary"
                size="xs"
                onPress={() => {
                  const item = currentImage();
                  if (!item) return;
                  props.onClose();
                  props.onOpenFile?.(item.path, label());
                }}
              >
                {zh() ? "在右栏打开" : "Open in right rail"}
              </V2Button>
            </If>
            <V2Button testID="inline-gallery-lightbox-close" variant="ghost" size="xs" onPress={props.onClose}>
              {zh() ? "关闭 (Esc)" : "Close (Esc)"}
            </V2Button>
          </View>
        </View>
      }
    >
      <View
        style={{
          width: "100%",
          height: 400,
          borderRadius: RADIUS.control,
          borderWidth: 1,
          borderColor: palette().border,
          backgroundColor: palette().canvas,
          alignItems: "center",
          justifyContent: "center",
          overflow: "hidden",
        }}
      >
        <If when={loading()}>
          <Text testID="inline-gallery-lightbox-loading" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
            {zh() ? "正在加载高清图…" : "Loading full-resolution image…"}
          </Text>
        </If>
        <If when={!loading() && missing()}>
          <View testID="inline-gallery-lightbox-missing" style={{ alignItems: "center", gap: SPACE.xs, padding: SPACE.lg }}>
            <UiIcon name="image-off" size={24} color={palette().inkSubtle} strokeWidth={1.6} />
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "500", color: palette().inkMuted }}>
              {label()}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {zh() ? "文件已移动或不可用" : "File moved or unavailable"}
            </Text>
          </View>
        </If>
        <If when={!loading() && !missing() && Boolean(src())}>
          <Image
            testID="inline-gallery-lightbox-image"
            src={src() ?? ""}
            onLoad={(e) => {
              if (e?.size?.width > 0 && e?.size?.height > 0) {
                dims.set({ width: e.size.width, height: e.size.height });
              }
            }}
            onError={() => {
              const item = currentImage();
              if (item) {
                evictAttachmentThumbnail({
                  path: item.path,
                  sessionId: props.sessionId,
                  cwd: props.cwd,
                  maxWidth: LIGHTBOX_THUMB_MAX_WIDTH,
                  client: props.client,
                });
              }
              src.set(null);
              missing.set(true);
            }}
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        </If>
      </View>
    </EditorialModal>
  );
}
