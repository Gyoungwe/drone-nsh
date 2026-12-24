import { cleanup, effect, Image, keymap, signal, Text, untracked, View } from "nsh";
import { resolveLocalImageSrc } from "../../app/ArtifactImagePreview";
import { basenameOfPath, resolveReadableArtifactPath } from "../../app/artifact-path-resolver";
import type { ChatInlineImage, DroneClient } from "../../client";
import { language } from "../../i18n";
import { EditorialModal, V2Button } from "../../primitives";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";

export interface ImageLightboxModalProps {
  readonly open: boolean;
  readonly images: readonly ChatInlineImage[];
  readonly activeIndex: number;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly onChangeIndex: (nextIndex: number) => void;
  readonly onClose: () => void;
  readonly onOpenFile?: (path: string, title: string) => void;
}

const LIGHTBOX_MAX_WIDTH = 1600;

export function ImageLightboxModal(props: ImageLightboxModalProps) {
  const zh = () => language() === "zh";
  const src = signal<string | null>(null);
  const loading = signal(false);
  const missing = signal(false);
  const dims = signal<{ width: number; height: number } | null>(null);
  let loadSeq = 0;

  const currentImage = (): ChatInlineImage | null => {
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
    const seq = ++loadSeq;
    cleanup(() => {
      loadSeq += 1;
    });
    untracked(() => {
      src.set(null);
      missing.set(false);
      dims.set(null);
      if (!isOpen || !item) {
        loading.set(false);
        return;
      }
      if (item.exists === false) {
        loading.set(false);
        missing.set(true);
        return;
      }
      loading.set(true);
      const reader = props.client?.workspace?.readImageThumbnail;
      const resolved = resolveReadableArtifactPath(item.path, { sessionCwd: props.cwd });
      const targetPath = resolved.ok && resolved.path ? resolved.path : item.path;

      const task =
        typeof reader === "function"
          ? reader({ path: item.path, cwd: props.cwd, maxWidth: LIGHTBOX_MAX_WIDTH }).then((res) => ({
              dataUrl: res.dataUrl,
              width: res.width,
              height: res.height,
            }))
          : resolveLocalImageSrc(targetPath).then((res) => {
              if (res.error || !res.src) throw new Error(res.error ?? "unavailable");
              return { dataUrl: res.src, width: undefined, height: undefined };
            });

      void task
        .then((res) => {
          if (seq !== loadSeq) return;
          loading.set(false);
          src.set(res.dataUrl);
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
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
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
          <View testID="inline-gallery-lightbox-missing" style={{ alignItems: "center", gap: 4, padding: 16 }}>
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
            onError={() => missing.set(true)}
            style={{ width: "100%", height: "100%", objectFit: "contain" }}
          />
        </If>
      </View>
    </EditorialModal>
  );
}
