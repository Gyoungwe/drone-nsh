import { cleanup, effect, Image, Scroll, signal, Text, untracked, View, windowSize } from "nsh";
import type { DroneClient } from "../../client";
import { language } from "../../i18n";
import { LabelTooltip, PressableRow, UiIcon } from "../../primitives";
import { attachmentTones, focusRingStyle, palette, RADIUS, resolveWindowSizeClass, SPACE, TYPOGRAPHY } from "../../theme";
import { abbreviateFileName, formatAttachmentMetaLine } from "./attachment-format";
import {
  classifyAttachmentCategory, COMPOSER_THUMB_MAX_WIDTH, evictAttachmentThumbnail,
  peekAttachmentThumbnailSrc, resolveAttachmentIconName, resolveAttachmentThumbnailSrc,
} from "./attachment-card-model";
import type { AttachmentChipItem } from "./composer-state";
import { isImageAttachment } from "./files";
import { ImageLightboxModal, type LightboxImageItem } from "./ImageLightboxModal";

export const ATTACHMENT_CARD_HEIGHT = 56;
const REMOVE_BTN_SIZE = 18;
const DOC_BADGE_SIZE = 32;

export interface AttachmentCardTrayProps {
  readonly attachments: readonly AttachmentChipItem[];
  readonly client?: DroneClient;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly onRemove?: (id: string) => void;
  readonly onPreviewAttachment?: (att: AttachmentChipItem) => void;
}

function ComposerImageCard(props: {
  readonly att: AttachmentChipItem;
  readonly compact: boolean;
  readonly client?: DroneClient;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly onOpenLightbox: () => void;
  readonly onRemove?: () => void;
}) {
  const zh = () => language() === "zh";
  const initialCached = peekAttachmentThumbnailSrc({
    path: props.att.path, sessionId: props.sessionId, cwd: props.cwd, maxWidth: COMPOSER_THUMB_MAX_WIDTH, client: props.client,
  });
  const thumbSrc = signal<string | null>(initialCached?.src ?? null);
  const loading = signal(!initialCached?.src);
  const failed = signal(false);
  const hovered = signal(false);
  const removeHovered = signal(false);
  let loadSeq = 0;

  effect(() => {
    const { path, sizeBytes } = props.att;
    const { sessionId, cwd, client } = props;
    const seq = ++loadSeq;
    cleanup(() => { loadSeq += 1; });
    untracked(() => {
      const cached = peekAttachmentThumbnailSrc({ path, sessionId, cwd, maxWidth: COMPOSER_THUMB_MAX_WIDTH, client });
      if (cached?.src) {
        thumbSrc.set(cached.src);
        loading.set(false);
        failed.set(false);
        return;
      }
      loading.set(true);
      failed.set(false);
      thumbSrc.set(null);
      void resolveAttachmentThumbnailSrc({
        path, sessionId, cwd, sizeBytes, maxWidth: COMPOSER_THUMB_MAX_WIDTH, client,
      }).then((res) => {
        if (seq !== loadSeq) return;
        loading.set(false);
        if (res.src) thumbSrc.set(res.src);
        else failed.set(true);
      });
    });
  });

  const tones = () => attachmentTones(palette());

  return (
    <View style={{ position: "relative", width: ATTACHMENT_CARD_HEIGHT, height: ATTACHMENT_CARD_HEIGHT, flexShrink: 0 }}>
      <PressableRow
        testID={`attachment-chip-${props.att.id}`}
        radius={RADIUS.overlay}
        accessibilityLabel={props.att.name}
        tooltip={<LabelTooltip label={props.att.name} />}
        focusVisibleStyle={focusRingStyle()}
        desktop={{ windowDrag: false }}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        onPress={props.onOpenLightbox}
        style={{
          width: ATTACHMENT_CARD_HEIGHT, height: ATTACHMENT_CARD_HEIGHT,
          borderRadius: RADIUS.overlay, borderWidth: 1,
          borderColor: hovered() ? palette().borderStrong : palette().border,
          backgroundColor: palette().surfaceSubtle,
          overflow: "hidden", alignItems: "center", justifyContent: "center",
        }}
      >
        <If when={!loading() && !failed() && Boolean(thumbSrc())}>
          <Image
            testID={`attachment-image-${props.att.id}`}
            src={thumbSrc() ?? ""}
            onError={() => {
              evictAttachmentThumbnail({
                path: props.att.path, sessionId: props.sessionId, cwd: props.cwd,
                maxWidth: COMPOSER_THUMB_MAX_WIDTH, client: props.client,
              });
              thumbSrc.set(null);
              failed.set(true);
            }}
            style={{ width: ATTACHMENT_CARD_HEIGHT, height: ATTACHMENT_CARD_HEIGHT, objectFit: "cover" }}
          />
        </If>
        <If when={loading()}>
          <UiIcon name="image" size={18} color={palette().inkSubtle} strokeWidth={1.6} />
        </If>
        <If when={!loading() && (failed() || !thumbSrc())}>
          <View testID={`attachment-image-fallback-${props.att.id}`} style={{ alignItems: "center", justifyContent: "center" }}>
            <UiIcon name="image-off" size={18} color={palette().inkSubtle} strokeWidth={1.6} />
          </View>
        </If>
      </PressableRow>

      <If when={Boolean(props.onRemove)}>
        <PressableRow
          testID={`attachment-remove-${props.att.id}`}
          radius={RADIUS.pill}
          hitSlop={props.compact ? 10 : 6}
          desktop={{ windowDrag: false }}
          accessibilityLabel={zh() ? `移除 ${props.att.name}` : `Remove ${props.att.name}`}
          focusVisibleStyle={focusRingStyle({ offset: 1 })}
          hoverBackground={tones().imageRemoveScrim.bgHover}
          onMouseEnter={() => removeHovered.set(true)}
          onMouseLeave={() => removeHovered.set(false)}
          onPress={props.onRemove}
          style={{
            position: "absolute", top: SPACE.xs, right: SPACE.xs,
            width: REMOVE_BTN_SIZE, height: REMOVE_BTN_SIZE,
            borderRadius: RADIUS.pill, borderWidth: 1,
            borderColor: tones().imageRemoveScrim.border,
            backgroundColor: tones().imageRemoveScrim.bg,
            opacity: props.compact || hovered() || removeHovered() ? 1 : 0.85,
            alignItems: "center", justifyContent: "center",
          }}
        >
          <UiIcon name="x" size={10} color={tones().imageRemoveScrim.fg} strokeWidth={2.2} />
        </PressableRow>
      </If>
    </View>
  );
}

function ComposerDocumentCard(props: {
  readonly att: AttachmentChipItem;
  readonly compact: boolean;
  readonly onPreview?: () => void;
  readonly onRemove?: () => void;
}) {
  const zh = () => language() === "zh";
  const hovered = signal(false);
  const removeHovered = signal(false);

  const category = () => {
    const c = classifyAttachmentCategory(props.att.name || props.att.path, props.att.kind);
    return c === "image" ? "generic" : c;
  };
  const tones = () => attachmentTones(palette());
  const badgeTone = () => tones()[category()];
  const iconName = () => resolveAttachmentIconName(props.att.name || props.att.path, category());
  const metaLine = () => formatAttachmentMetaLine(props.att.name || props.att.path, props.att.sizeBytes);
  const minW = () => (props.compact ? 148 : 152);
  const maxW = () => (props.compact ? 180 : 210);

  return (
    <View style={{ position: "relative", height: ATTACHMENT_CARD_HEIGHT, minWidth: minW(), maxWidth: maxW(), flexShrink: 0 }}>
      <PressableRow
        testID={`attachment-chip-${props.att.id}`}
        radius={RADIUS.overlay}
        accessibilityLabel={props.att.name}
        tooltip={<LabelTooltip label={props.att.name} />}
        focusVisibleStyle={focusRingStyle()}
        desktop={{ windowDrag: false }}
        onMouseEnter={() => hovered.set(true)}
        onMouseLeave={() => hovered.set(false)}
        onPress={props.onPreview}
        style={{
          height: ATTACHMENT_CARD_HEIGHT, minWidth: minW(), maxWidth: maxW(),
          borderRadius: RADIUS.overlay, borderWidth: 1,
          borderColor: hovered() ? palette().borderStrong : palette().border,
          backgroundColor: tones().cardBg,
          paddingLeft: SPACE.sm, paddingRight: SPACE.xxl, paddingVertical: SPACE.sm,
          flexDirection: "row", alignItems: "center", gap: SPACE.sm,
        }}
      >
        <View
          testID={`attachment-badge-${props.att.id}`}
          style={{
            width: DOC_BADGE_SIZE, height: DOC_BADGE_SIZE,
            borderRadius: RADIUS.control, borderWidth: 1,
            borderColor: badgeTone().border, backgroundColor: badgeTone().bg,
            alignItems: "center", justifyContent: "center", flexShrink: 0,
          }}
        >
          <UiIcon name={iconName()} size={16} color={badgeTone().fg} strokeWidth={1.7} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: SPACE.xxs }}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 16, fontWeight: "600",
              color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis",
            }}
          >
            {abbreviateFileName(props.att.name, 22)}
          </Text>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.dense, lineHeight: 16, fontWeight: "500",
              color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums],
              numberOfLines: 1, textOverflow: "ellipsis",
            }}
          >
            {metaLine()}
          </Text>
        </View>
      </PressableRow>

      <If when={Boolean(props.onRemove)}>
        <PressableRow
          testID={`attachment-remove-${props.att.id}`}
          radius={RADIUS.pill}
          hitSlop={props.compact ? 10 : 6}
          desktop={{ windowDrag: false }}
          accessibilityLabel={zh() ? `移除 ${props.att.name}` : `Remove ${props.att.name}`}
          focusVisibleStyle={focusRingStyle({ offset: 1 })}
          hoverBackground={tones().docRemoveButton.bgHover}
          onMouseEnter={() => removeHovered.set(true)}
          onMouseLeave={() => removeHovered.set(false)}
          onPress={props.onRemove}
          style={{
            position: "absolute", top: SPACE.xs, right: SPACE.xs,
            width: REMOVE_BTN_SIZE, height: REMOVE_BTN_SIZE,
            borderRadius: RADIUS.pill, borderWidth: 1,
            borderColor: removeHovered() ? tones().docRemoveButton.borderHover : tones().docRemoveButton.border,
            backgroundColor: removeHovered() ? tones().docRemoveButton.bgHover : tones().docRemoveButton.bg,
            alignItems: "center", justifyContent: "center",
          }}
        >
          <UiIcon name="x" size={10} color={removeHovered() ? tones().docRemoveButton.fgHover : tones().docRemoveButton.fg} strokeWidth={2.2} />
        </PressableRow>
      </If>
    </View>
  );
}

export function AttachmentCardTray(props: AttachmentCardTrayProps) {
  const scopeKey = () => props.sessionId ?? "";
  const lightboxState = signal<{ readonly scope: string; readonly index: number } | null>(null);
  const lightboxIndex = () => { const s = lightboxState(); return s && s.scope === scopeKey() ? s.index : null; };
  const setLightboxIndex = (next: number | null) =>
    lightboxState.set(next === null ? null : { scope: scopeKey(), index: next });
  const sizeClass = () => resolveWindowSizeClass(windowSize().width);
  const isCompact = () => sizeClass() === "compact";
  const isNarrow = () => sizeClass() === "compact" || sizeClass() === "medium";

  const imageAttachments = () => props.attachments.filter((att) => isImageAttachment(att));
  const lightboxImages = (): readonly LightboxImageItem[] =>
    imageAttachments().map((att) => ({
      path: att.path, title: att.name, source: "deliver_files" as const, exists: true, sizeBytes: att.sizeBytes,
    }));

  const openLightboxFor = (att: AttachmentChipItem) => {
    const idx = imageAttachments().findIndex((item) => item.id === att.id);
    setLightboxIndex(idx >= 0 ? idx : 0);
  };

  const renderCards = () => (
    <Each of={props.attachments} key={(att) => att.id}>
      {(att) => (
        <If
          when={isImageAttachment(att())}
          else={
            <ComposerDocumentCard
              att={att()} compact={isCompact()}
              onPreview={() => props.onPreviewAttachment?.(att())}
              onRemove={props.onRemove ? () => props.onRemove?.(att().id) : undefined}
            />
          }
        >
          <ComposerImageCard
            att={att()} compact={isCompact()} client={props.client} sessionId={props.sessionId} cwd={props.cwd}
            onOpenLightbox={() => openLightboxFor(att())}
            onRemove={props.onRemove ? () => props.onRemove?.(att().id) : undefined}
          />
        </If>
      )}
    </Each>
  );

  return (
    <View testID="composer-attachments">
      <If
        when={isNarrow()}
        else={
          <Scroll style={{ maxHeight: 124 }} contentStyle={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
            {renderCards()}
          </Scroll>
        }
      >
        <Scroll horizontal={true} style={{ maxHeight: 60 }} contentStyle={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm }}>
          {renderCards()}
        </Scroll>
      </If>

      <If when={lightboxIndex() !== null && lightboxImages().length > 0}>
        <ImageLightboxModal
          open={lightboxIndex() !== null} images={lightboxImages()} activeIndex={lightboxIndex() ?? 0}
          client={props.client} sessionId={props.sessionId} cwd={props.cwd}
          onChangeIndex={(next) => setLightboxIndex(next)}
          onClose={() => setLightboxIndex(null)}
          onOpenFile={
            props.onPreviewAttachment
              ? (path, title) => {
                  const found = props.attachments.find((a) => a.path === path);
                  props.onPreviewAttachment?.(found ?? { id: `img:${path}`, name: title, path, kind: "image" });
                }
              : undefined
          }
        />
      </If>
    </View>
  );
}
