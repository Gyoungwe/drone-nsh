import { cleanup, effect, Image, signal, Text, untracked, View } from "nsh";
import { resolveLocalImageSrc } from "../../app/ArtifactImagePreview";
import { basenameOfPath, resolveReadableArtifactPath } from "../../app/artifact-path-resolver";
import type { ChatInlineImage, DroneClient } from "../../client";
import { language } from "../../i18n";
import { InteractiveSurface, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { ImageLightboxModal } from "./ImageLightboxModal";
import type { GalleryDeliveryBadge } from "./turn-deliverable-dedupe";
import type { DeliveryArtifactItem } from "./turn-deliverables";

const THUMB_MAX_WIDTH = 400;
const IMAGE_FILE_EXT_RE = /\.(?:png|jpe?g|webp|gif|svg)$/i;
const THUMB_CACHE_LIMIT = 128;
const thumbCache = new Map<string, string>();

export function clearInlineGalleryThumbCache(): void {
  thumbCache.clear();
}

export function resolveGalleryColumnCount(count: number): 1 | 2 | 3 {
  if (count <= 1) return 1;
  if (count <= 4) return 2;
  return 3;
}

export function isDeliverableImageArtifact(item: Pick<DeliveryArtifactItem, "path" | "name" | "ext">): boolean {
  if (item.ext && /^(?:png|jpe?g|webp|gif|svg)$/i.test(item.ext)) return true;
  return IMAGE_FILE_EXT_RE.test(item.name || item.path);
}

export function deliverableToInlineImage(item: DeliveryArtifactItem): ChatInlineImage {
  return {
    path: item.resolvedPath || item.path,
    relativePath: item.relativePath,
    title: item.title || item.name,
    source: "deliver_files",
    exists: item.exists,
  };
}

function cacheThumb(key: string, dataUrl: string): void {
  if (thumbCache.size >= THUMB_CACHE_LIMIT) {
    const oldest = thumbCache.keys().next().value;
    if (oldest !== undefined) thumbCache.delete(oldest);
  }
  thumbCache.set(key, dataUrl);
}

interface GalleryTileProps {
  readonly image: ChatInlineImage;
  readonly index: number;
  readonly tileHeight: number;
  readonly deliveryBadge?: GalleryDeliveryBadge;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly onOpenFile?: (path: string, title: string) => void;
  readonly onOpenLightbox: (index: number) => void;
}

function GalleryTile(props: GalleryTileProps) {
  const zh = () => language() === "zh";
  const cacheKey = () => `${props.cwd ?? ""}\0${props.image.path}`;
  const src = signal<string | null>(thumbCache.get(cacheKey()) ?? null);
  const loading = signal(!src() && props.image.exists !== false);
  const missing = signal(props.image.exists === false);
  let seq = 0;

  effect(() => {
    const img = props.image;
    const key = cacheKey();
    const mySeq = ++seq;
    cleanup(() => {
      seq += 1;
    });
    untracked(() => {
      if (img.exists === false) {
        src.set(null);
        loading.set(false);
        missing.set(true);
        return;
      }
      const cached = thumbCache.get(key);
      if (cached) {
        src.set(cached);
        loading.set(false);
        missing.set(false);
        return;
      }
      src.set(null);
      missing.set(false);
      loading.set(true);
      const reader = props.client?.workspace?.readImageThumbnail;
      const resolved = resolveReadableArtifactPath(img.path, { sessionCwd: props.cwd });
      const targetPath = resolved.ok && resolved.path ? resolved.path : img.path;

      const task =
        typeof reader === "function"
          ? reader({ path: img.path, cwd: props.cwd, maxWidth: THUMB_MAX_WIDTH }).then((r) => r.dataUrl)
          : resolveLocalImageSrc(targetPath).then((r) => {
              if (r.error || !r.src) throw new Error(r.error ?? "unavailable");
              return r.src;
            });

      void task
        .then((dataUrl) => {
          if (mySeq !== seq) return;
          cacheThumb(key, dataUrl);
          src.set(dataUrl);
          loading.set(false);
        })
        .catch(() => {
          if (mySeq !== seq) return;
          loading.set(false);
          missing.set(true);
        });
    });
  });

  const caption = () => props.image.title || basenameOfPath(props.image.relativePath || props.image.path);
  const badgeLabel = () => {
    if (props.deliveryBadge === "primary") return zh() ? "主交付" : "Primary";
    if (props.deliveryBadge === "delivered") return zh() ? "已交付" : "Delivered";
    return null;
  };

  return (
    <View
      testID={`inline-gallery-tile-${props.index}`}
      style={{
        flex: 1,
        minWidth: 0,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().surface,
        overflow: "hidden",
      }}
    >
      <View style={{ position: "relative", width: "100%", height: props.tileHeight }}>
      <If
        when={!missing()}
        else={
          <View
            testID={`inline-gallery-missing-${props.index}`}
            style={{
              width: "100%",
              height: props.tileHeight,
              backgroundColor: palette().surfaceSubtle,
              alignItems: "center",
              justifyContent: "center",
              paddingHorizontal: 10,
              gap: 4,
            }}
          >
            <Text
              style={{
                fontSize: TYPOGRAPHY.fontSize.xs,
                fontWeight: "500",
                color: palette().inkMuted,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {caption()}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
              {zh() ? "文件已移动或不可用" : "File moved or unavailable"}
            </Text>
          </View>
        }
      >
        <InteractiveSurface
          testID={`inline-gallery-open-${props.index}`}
          accessibilityLabel={caption()}
          onPress={() => props.onOpenFile?.(props.image.path, caption())}
          style={{
            width: "100%",
            height: props.tileHeight,
            backgroundColor: palette().canvas,
            alignItems: "center",
            justifyContent: "center",
            padding: 4,
          }}
          hoverStyle={{ backgroundColor: palette().surfaceSubtle }}
        >
          <If when={loading()}>
            <View
              testID={`inline-gallery-skeleton-${props.index}`}
              style={{
                width: "100%",
                height: "100%",
                backgroundColor: palette().surfaceSubtle,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {zh() ? "加载缩略图…" : "Loading…"}
              </Text>
            </View>
          </If>
          <If when={!loading() && Boolean(src())}>
            <Image
              testID={`inline-gallery-img-${props.index}`}
              src={src() ?? ""}
              onError={() => missing.set(true)}
              style={{ width: "100%", height: "100%", objectFit: "contain" }}
            />
          </If>
        </InteractiveSurface>
      </If>
      <If when={Boolean(badgeLabel())}>
        <View
          testID={`inline-gallery-badge-${props.index}`}
          style={{
            position: "absolute",
            top: 6,
            right: 6,
            paddingHorizontal: SPACE.sm,
            paddingVertical: SPACE.xxs,
            borderRadius: RADIUS.pill,
            borderWidth: 1,
            borderColor: props.deliveryBadge === "primary" ? palette().accent : palette().borderStrong,
            backgroundColor: props.deliveryBadge === "primary" ? palette().chips.paper.bg : palette().popover,
            pointerEvents: "none",
          }}
        >
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              fontWeight: "600",
              color: props.deliveryBadge === "primary" ? palette().chips.paper.fg : palette().ink,
            }}
          >
            {badgeLabel()}
          </Text>
        </View>
      </If>
      </View>

      <View
        testID={`inline-gallery-footer-${props.index}`}
        style={{
          flex: 1,
          minHeight: 36,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: SPACE.smOptical,
          paddingHorizontal: SPACE.sm,
          paddingVertical: SPACE.smOptical,
          borderTopWidth: 1,
          borderTopColor: palette().border,
          backgroundColor: palette().surface,
        }}
      >
        <Text
          testID={`inline-gallery-caption-${props.index}`}
          style={{
            flex: 1,
            minWidth: 0,
            fontSize: TYPOGRAPHY.fontSize.xs,
            color: palette().inkMuted,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {caption()}
        </Text>
        <If when={!missing()}>
          <V2Button
            testID={`inline-gallery-zoom-${props.index}`}
            variant="ghost"
            size="xs"
            accessibilityLabel={zh() ? "大图审阅" : "Open lightbox"}
            onPress={() => props.onOpenLightbox(props.index)}
          >
            ⤢
          </V2Button>
        </If>
      </View>
    </View>
  );
}

export interface InlineImageGalleryProps {
  readonly testID?: string;
  readonly images: readonly ChatInlineImage[];
  readonly deliveryBadges?: Readonly<Record<number, GalleryDeliveryBadge>>;
  readonly client?: DroneClient;
  readonly cwd?: string;
  readonly onOpenFile?: (path: string, title: string) => void;
}

export function InlineImageGallery(props: InlineImageGalleryProps) {
  const lightboxIndex = signal<number | null>(null);
  const cols = () => resolveGalleryColumnCount(props.images.length);
  const tileHeight = () => (cols() === 1 ? 180 : cols() === 2 ? 144 : 116);

  const rows = () => {
    const c = cols();
    const out: Array<{ readonly key: string; readonly items: readonly { img: ChatInlineImage; idx: number }[] }> = [];
    for (let i = 0; i < props.images.length; i += c) {
      const slice = props.images.slice(i, i + c).map((img, offset) => ({ img, idx: i + offset }));
      out.push({ key: slice.map((s) => s.img.path).join("|"), items: slice });
    }
    return out;
  };

  return (
    <If when={props.images.length > 0}>
      <View testID={props.testID ?? "inline-image-gallery"} style={{ width: "100%", gap: 8, paddingTop: 4 }}>
        <Each of={rows()} key={(r) => r.key}>
          {(row) => (
            <View style={{ flexDirection: "row", width: "100%", gap: 8 }}>
              <Each of={row().items} key={(entry) => entry.img.path}>
                {(entry) => (
                  <GalleryTile
                    image={entry().img}
                    index={entry().idx}
                    tileHeight={tileHeight()}
                    deliveryBadge={props.deliveryBadges?.[entry().idx]}
                    client={props.client}
                    cwd={props.cwd}
                    onOpenFile={props.onOpenFile}
                    onOpenLightbox={(idx) => lightboxIndex.set(idx)}
                  />
                )}
              </Each>
              <If when={row().items.length < cols()}>
                <View style={{ flex: cols() - row().items.length, minWidth: 0 }} />
              </If>
            </View>
          )}
        </Each>

        <ImageLightboxModal
          open={lightboxIndex() !== null}
          images={props.images}
          activeIndex={lightboxIndex() ?? 0}
          client={props.client}
          cwd={props.cwd}
          onChangeIndex={(next) => lightboxIndex.set(next)}
          onClose={() => lightboxIndex.set(null)}
          onOpenFile={props.onOpenFile}
        />
      </View>
    </If>
  );
}
