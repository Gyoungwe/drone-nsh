import { cleanup, effect, Image, signal, Text, untracked, View, windowSize } from "nsh";
import type { ChatInlineImage, DroneClient } from "../../client";
import { LabelTooltip, PressableRow, UiIcon } from "../../primitives";
import {
  attachmentTones,
  CONTROL_HEIGHT,
  focusRingStyle,
  palette,
  RADIUS,
  resolveWindowSizeClass,
  SPACE,
  TYPOGRAPHY,
} from "../../theme";
import {
  extractFileExtension,
  type ParsedMessageAttachment,
} from "./attachment-format";
import {
  classifyAttachmentCategory,
  COMPOSER_THUMB_MAX_WIDTH,
  evictAttachmentThumbnail,
  peekAttachmentThumbnailSrc,
  resolveAttachmentIconName,
  resolveAttachmentThumbnailSrc,
} from "./attachment-card-model";
import { isImageAttachment } from "./files";
import { ImageLightboxModal } from "./ImageLightboxModal";

const DESKTOP_SENT_IMAGE_SIZE = 72;
const COMPACT_SENT_IMAGE_SIZE = 56;
const SENT_DOC_BADGE_SIZE = 24;

export interface SentMessageAttachmentsProps {
  readonly messageId: string;
  readonly attachments: readonly ParsedMessageAttachment[];
  readonly client?: DroneClient;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly compact?: boolean;
  readonly onOpenAttachment?: (attachment: { path: string; name: string }) => void;
}

interface IndexedAttachment {
  readonly att: ParsedMessageAttachment;
  readonly origIdx: number;
}

function SentImageCard(props: {
  readonly messageId: string;
  readonly item: IndexedAttachment;
  readonly size: number;
  readonly client?: DroneClient;
  readonly sessionId?: string;
  readonly cwd?: string;
  readonly onPress: () => void;
}) {
  const initialCached = peekAttachmentThumbnailSrc({
    path: props.item.att.path, sessionId: props.sessionId, cwd: props.cwd,
    maxWidth: COMPOSER_THUMB_MAX_WIDTH, client: props.client,
  });
  const thumbSrc = signal<string | null>(initialCached?.src ?? null);
  const loading = signal(!initialCached?.src);
  const failed = signal(false);
  let loadSeq = 0;

  effect(() => {
    const path = props.item.att.path;
    const sessionId = props.sessionId;
    const cwd = props.cwd;
    const client = props.client;
    const seq = ++loadSeq;
    cleanup(() => {
      loadSeq += 1;
    });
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
        path,
        sessionId,
        cwd,
        maxWidth: COMPOSER_THUMB_MAX_WIDTH,
        client,
      }).then((res) => {
        if (seq !== loadSeq) return;
        loading.set(false);
        if (res.src) {
          thumbSrc.set(res.src);
        } else {
          failed.set(true);
        }
      });
    });
  });

  return (
    <PressableRow
      testID={`msg-attachment-${props.messageId}-${props.item.origIdx}`}
      radius={RADIUS.overlay}
      accessibilityLabel={props.item.att.name}
      tooltip={<LabelTooltip label={props.item.att.name} />}
      focusVisibleStyle={focusRingStyle()}
      desktop={{ windowDrag: false }}
      onPress={props.onPress}
      style={{
        width: props.size,
        height: props.size,
        borderRadius: RADIUS.overlay,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: palette().canvas,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <If when={!loading() && !failed() && Boolean(thumbSrc())}>
        <Image
          src={thumbSrc() ?? ""}
          onError={() => {
            evictAttachmentThumbnail({
              path: props.item.att.path, sessionId: props.sessionId, cwd: props.cwd,
              maxWidth: COMPOSER_THUMB_MAX_WIDTH, client: props.client,
            });
            thumbSrc.set(null);
            failed.set(true);
          }}
          style={{ width: props.size, height: props.size, objectFit: "cover" }}
        />
      </If>
      <If when={loading()}>
        <UiIcon name="image" size={18} color={palette().inkSubtle} strokeWidth={1.6} />
      </If>
      <If when={!loading() && (failed() || !thumbSrc())}>
        <View
          testID={`attachment-image-fallback-${props.messageId}-${props.item.origIdx}`}
          style={{ alignItems: "center", justifyContent: "center", paddingHorizontal: SPACE.xs }}
        >
          <UiIcon name="image-off" size={18} color={palette().inkSubtle} strokeWidth={1.6} />
        </View>
      </If>
    </PressableRow>
  );
}

function SentDocumentCard(props: {
  readonly messageId: string;
  readonly item: IndexedAttachment;
  readonly onOpen?: () => void;
}) {
  const category = () => {
    const c = classifyAttachmentCategory(props.item.att.name || props.item.att.path);
    return c === "image" ? "generic" : c;
  };
  const tones = () => attachmentTones(palette());
  const badgeTone = () => tones()[category()];
  const iconName = () => resolveAttachmentIconName(props.item.att.name || props.item.att.path, category());
  const extLabel = () => {
    const ext = extractFileExtension(props.item.att.name || props.item.att.path);
    return ext ? ext.toUpperCase() : "FILE";
  };

  return (
    <PressableRow
      testID={`msg-attachment-${props.messageId}-${props.item.origIdx}`}
      radius={RADIUS.control}
      accessibilityLabel={props.item.att.name}
      tooltip={<LabelTooltip label={props.item.att.name} />}
      focusVisibleStyle={focusRingStyle()}
      desktop={{ windowDrag: false }}
      disabled={!props.onOpen}
      onPress={props.onOpen}
      style={{
        height: CONTROL_HEIGHT.md,
        maxWidth: 220,
        borderRadius: RADIUS.control,
        borderWidth: 1,
        borderColor: palette().border,
        backgroundColor: tones().cardBg,
        paddingHorizontal: SPACE.sm,
        flexDirection: "row",
        alignItems: "center",
        gap: SPACE.smOptical,
      }}
    >
      <View
        style={{
          width: SENT_DOC_BADGE_SIZE,
          height: SENT_DOC_BADGE_SIZE,
          borderRadius: RADIUS.tag,
          borderWidth: 1,
          borderColor: badgeTone().border,
          backgroundColor: badgeTone().bg,
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <UiIcon name={iconName()} size={13} color={badgeTone().fg} strokeWidth={1.7} />
      </View>
      <Text
        style={{
          flex: 1,
          minWidth: 0,
          fontSize: TYPOGRAPHY.fontSize.xs,
          fontWeight: "500",
          color: palette().ink,
          numberOfLines: 1,
          textOverflow: "ellipsis",
        }}
      >
        {props.item.att.displayName}
      </Text>
      <Text
        style={{
          fontSize: TYPOGRAPHY.fontSize.dense,
          fontWeight: "600",
          color: badgeTone().fg,
          flexShrink: 0,
        }}
      >
        {extLabel()}
      </Text>
    </PressableRow>
  );
}

export function SentMessageAttachments(props: SentMessageAttachmentsProps) {
  const scopeKey = () => `${props.sessionId ?? ""}\0${props.messageId}`;
  const lightboxState = signal<{ readonly scope: string; readonly index: number } | null>(null);
  const lightboxIndex = () => {
    const s = lightboxState();
    return s && s.scope === scopeKey() ? s.index : null;
  };
  const setLightboxIndex = (next: number | null) =>
    lightboxState.set(next === null ? null : { scope: scopeKey(), index: next });
  const compact = () => props.compact || resolveWindowSizeClass(windowSize().width) === "compact";
  const imageSize = () => (compact() ? COMPACT_SENT_IMAGE_SIZE : DESKTOP_SENT_IMAGE_SIZE);

  const indexed = (): readonly IndexedAttachment[] =>
    props.attachments.map((att, origIdx) => ({ att, origIdx }));
  const imageItems = () =>
    indexed().filter((item) =>
      isImageAttachment({ kind: "file", name: item.att.name, path: item.att.path }),
    );
  const docItems = () =>
    indexed().filter((item) =>
      !isImageAttachment({ kind: "file", name: item.att.name, path: item.att.path }),
    );

  const lightboxImages = (): readonly ChatInlineImage[] =>
    imageItems().map((item) => ({
      path: item.att.path,
      title: item.att.name,
      source: "deliver_files" as const,
      exists: true,
    }));

  return (
    <View testID={`msg-attachments-${props.messageId}`} style={{ gap: SPACE.smOptical }}>
      <If when={imageItems().length > 0}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.sm }}>
          <Each of={imageItems()} key={(item) => item.att.path}>
            {(item, imgIdx) => (
              <SentImageCard
                messageId={props.messageId}
                item={item()}
                size={imageSize()}
                client={props.client}
                sessionId={props.sessionId}
                cwd={props.cwd}
                onPress={() => setLightboxIndex(imgIdx())}
              />
            )}
          </Each>
        </View>
      </If>

      <If when={docItems().length > 0}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical }}>
          <Each of={docItems()} key={(item) => item.att.path}>
            {(item) => (
              <SentDocumentCard
                messageId={props.messageId}
                item={item()}
                onOpen={
                  props.onOpenAttachment
                    ? () => props.onOpenAttachment?.({ path: item().att.path, name: item().att.name })
                    : undefined
                }
              />
            )}
          </Each>
        </View>
      </If>

      <If when={lightboxIndex() !== null && lightboxImages().length > 0}>
        <ImageLightboxModal
          open={lightboxIndex() !== null}
          images={lightboxImages()}
          activeIndex={lightboxIndex() ?? 0}
          client={props.client}
          sessionId={props.sessionId}
          cwd={props.cwd}
          onChangeIndex={(next) => setLightboxIndex(next)}
          onClose={() => setLightboxIndex(null)}
          onOpenFile={
            props.onOpenAttachment
              ? (path, title) => props.onOpenAttachment?.({ path, name: title })
              : undefined
          }
        />
      </If>
    </View>
  );
}
