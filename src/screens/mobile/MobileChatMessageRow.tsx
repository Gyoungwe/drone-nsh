import { Text, View } from "nsh";
import type { TextViewStyles } from "nsh/base";
import type { ChatMessage } from "../../client";
import { Fold, MetaTag } from "../../primitives";
import { createEditorialMarkdownStyles, palette, RADIUS, TYPOGRAPHY, type SemanticPalette } from "../../theme";
import { parseUserMessageAttachments } from "../conversation/attachment-format";
import { MarkdownBody } from "../conversation/MarkdownBody";
import { SentMessageAttachments } from "../conversation/SentMessageAttachments";
import { openSafePreviewLink, sanitizeBotDocPreviewMarkdown } from "../ops/doc-preview";

function parseColorChannel(raw: string): number {
  const n = Number.parseFloat(raw);
  return raw.endsWith("%") ? (n / 100) * 255 : n;
}

function parseColorLuminance(color: string): number | null {
  const s = color.trim();
  const hex6 = s.match(/^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/i);
  if (hex6) {
    const h = hex6[1]!;
    return 0.299 * parseInt(h.slice(0, 2), 16) + 0.587 * parseInt(h.slice(2, 4), 16) + 0.114 * parseInt(h.slice(4, 6), 16);
  }
  const hex3 = s.match(/^#([0-9a-f]{3})[0-9a-f]?$/i);
  if (hex3) {
    const [r, g, b] = hex3[1]!.split("").map((c) => parseInt(c + c, 16)) as [number, number, number];
    return 0.299 * r + 0.587 * g + 0.114 * b;
  }
  const rgb = s.match(/^rgba?\(\s*(\d+(?:\.\d+)?%?)(?:\s*,\s*|\s+)(\d+(?:\.\d+)?%?)(?:\s*,\s*|\s+)(\d+(?:\.\d+)?%?)/i);
  if (rgb) {
    return 0.299 * parseColorChannel(rgb[1]!) + 0.587 * parseColorChannel(rgb[2]!) + 0.114 * parseColorChannel(rgb[3]!);
  }
  const hsl = s.match(/^hsla?\(\s*[\d.]+(?:deg|rad|grad|turn)?(?:\s*,\s*|\s+)[\d.]+%(?:\s*,\s*|\s+)([\d.]+)%/i);
  if (hsl) {
    return (Number.parseFloat(hsl[1]!) / 100) * 255;
  }
  return null;
}

/**
 * Warm alabaster / soft-light-glass user bubble palette (light) and charcoal ink (dark),
 * replacing the harsh pure-black `#111` bubble while preserving high text contrast.
 */
export function mobileUserBubbleColors(p: SemanticPalette = palette()): {
  readonly backgroundColor: string;
  readonly borderColor: string;
  readonly textColor: string;
} {
  const canvasLum = parseColorLuminance(p.canvas);
  const inkLum = parseColorLuminance(p.ink);
  const dark =
    (p.scheme as string) === "dark" ||
    (canvasLum !== null && canvasLum < 110) ||
    (inkLum !== null && inkLum >= 160);
  return {
    backgroundColor: dark ? p.surfaceHover : p.infoSurface,
    borderColor: p.borderStrong,
    textColor: p.ink,
  };
}

/**
 * Sanitizes untrusted assistant Markdown before rendering in mobile bubbles:
 * blocks dangerous link protocols (`javascript:`, `file:`, `data:`, etc.),
 * raw HTML injection, and silent remote/local image auto-fetches.
 */
export function sanitizeMobileAssistantMarkdown(raw: string): string {
  return sanitizeBotDocPreviewMarkdown(raw);
}

/** Compact Markdown typography tuned for the 393pt iPhone 16 Pro mobile stream. */
export function createMobileMarkdownStyles(p: SemanticPalette = palette()): TextViewStyles {
  const base = createEditorialMarkdownStyles(p);
  return {
    ...base,
    root: { ...base.root, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21, gap: 8 },
    paragraph: { ...base.paragraph, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21, marginBottom: 6 },
    heading1: { ...base.heading1, fontSize: TYPOGRAPHY.fontSize.lg, lineHeight: 24, marginTop: 8, marginBottom: 4 },
    heading2: { ...base.heading2, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 22, marginTop: 6, marginBottom: 2 },
    heading3: { ...base.heading3, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21, marginTop: 4, marginBottom: 2 },
    blockquote: { ...base.blockquote, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21 },
    listItem: { ...base.listItem, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21 },
    listMarker: { ...base.listMarker, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21 },
    listItemContent: { ...base.listItemContent, fontSize: TYPOGRAPHY.fontSize.md, lineHeight: 21 },
    codeBlock: { ...base.codeBlock, paddingHorizontal: 10, paddingVertical: 8, marginVertical: 4 },
    codeBlockScroll: { ...base.codeBlockScroll, paddingRight: 0 },
    codeBlockCode: { ...base.codeBlockCode, fontSize: TYPOGRAPHY.fontSize.xs, lineHeight: 18, paddingRight: 0 },
  };
}

export interface MobileMessageFallback {
  readonly kind: "handoff" | "deliverables" | "images" | "tools" | "empty";
  readonly tag: string;
  readonly summary: string;
}

/**
 * Produces a concise human-readable fallback when an assistant message has no plain text
 * (e.g. tool-only turns, subagent handoffs, deliverable-only turns, or inline images)
 * so mobile bubbles never render blank.
 */
export function resolveMobileMessageFallback(
  msg: ChatMessage,
  isZh: boolean,
): MobileMessageFallback | null {
  if (msg.content && msg.content.trim().length > 0) return null;

  if (msg.subagentHandoff) {
    const h = msg.subagentHandoff;
    const childCount = h.childMessages?.length ?? 0;
    const target = h.summary?.trim() || h.title?.trim() || h.task?.trim() || h.botId;
    return {
      kind: "handoff",
      tag: isZh ? "子助手" : "Subagent",
      summary: isZh
        ? `${target}${childCount > 0 ? ` · ${childCount} 条子消息` : ""}`
        : `${target}${childCount > 0 ? ` · ${childCount} messages` : ""}`,
    };
  }

  if (msg.deliverables && msg.deliverables.length > 0) {
    const names = msg.deliverables
      .slice(0, 2)
      .map((d) => d.title || d.path.split("/").pop() || d.path)
      .join("、");
    const extra = msg.deliverables.length > 2 ? ` +${msg.deliverables.length - 2}` : "";
    return {
      kind: "deliverables",
      tag: isZh ? "产物" : "Files",
      summary: isZh
        ? `已生成 ${msg.deliverables.length} 项产物：${names}${extra}`
        : `Generated ${msg.deliverables.length} deliverable(s): ${names}${extra}`,
    };
  }

  const inlineImages = (msg as ChatMessage & { readonly images?: readonly unknown[] }).images;
  if (inlineImages && inlineImages.length > 0) {
    return {
      kind: "images",
      tag: isZh ? "图片" : "Images",
      summary: isZh
        ? `附带 ${inlineImages.length} 张图片`
        : `${inlineImages.length} image(s) attached`,
    };
  }

  const steps = msg.processSteps ?? [];
  if (steps.length > 0 || msg.stage?.label) {
    const lastLabel = steps[steps.length - 1]?.label || msg.stage?.label || "";
    return {
      kind: "tools",
      tag: isZh ? "工具执行" : "Tools",
      summary: isZh
        ? `已完成 ${Math.max(1, steps.length)} 步工具调用${lastLabel ? `：${lastLabel}` : ""}`
        : `Completed ${Math.max(1, steps.length)} tool step(s)${lastLabel ? `: ${lastLabel}` : ""}`,
    };
  }

  return {
    kind: "empty",
    tag: isZh ? "状态" : "Status",
    summary: isZh ? "本轮无纯文本回复" : "No text response in this turn",
  };
}

export interface MobileChatMessageRowProps {
  readonly message: ChatMessage;
  readonly isZh: boolean;
  readonly processOpen: boolean;
  readonly onToggleProcess: (msgId: string) => void;
}

export function MobileChatMessageRow(props: MobileChatMessageRowProps) {
  const isUser = () => props.message.role === "user";
  const steps = () => props.message.processSteps ?? [];
  const hasProcess = () => steps().length > 0 || Boolean(props.message.stage);
  const fallback = () => (isUser() ? null : resolveMobileMessageFallback(props.message, props.isZh));
  const userParsed = () => (isUser() ? parseUserMessageAttachments(props.message.content) : null);
  const textContent = () => props.message.content.trim();

  return (
    <View
      testID={`mobile-msg-${props.message.id}`}
      style={{
        alignItems: isUser() ? "flex-end" : "stretch",
        gap: 6,
      }}
    >
      <If when={!isUser() && hasProcess()}>
        <View
          style={{
            backgroundColor: palette().surfaceSubtle,
            borderRadius: RADIUS.control,
            borderWidth: 1,
            borderColor: palette().border,
            paddingHorizontal: 10,
            paddingVertical: 6,
          }}
        >
          <Fold
            borderless
            open={props.processOpen}
            onToggle={() => props.onToggleProcess(props.message.id)}
            triggerTestID={`mobile-msg-process-${props.message.id}`}
            summary={
              props.message.stage?.label ||
              (props.isZh
                ? `思考与工具 · ${steps().length} 步`
                : `Thinking & tools · ${steps().length} steps`)
            }
          >
            <View
              testID={`mobile-msg-process-steps-${props.message.id}`}
              style={{
                gap: 4,
                borderTopWidth: 1,
                borderTopColor: palette().border,
                paddingTop: 6,
              }}
            >
              <Each of={steps()} key={(s, i) => s.id ?? `${i}-${s.label}`}>
                {(s) => (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <MetaTag tone={s().status === "error" ? "warn" : "default"}>
                      {s().kind}
                    </MetaTag>
                    <Text
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: TYPOGRAPHY.fontSize.xs,
                        color: palette().ink,
                        numberOfLines: 2,
                      }}
                    >
                      {s().label}
                    </Text>
                  </View>
                )}
              </Each>
            </View>
          </Fold>
        </View>
      </If>

      <View
        testID={`mobile-msg-bubble-${props.message.id}`}
        style={{
          maxWidth: isUser() ? "88%" : "100%",
          backgroundColor: isUser() ? mobileUserBubbleColors(palette()).backgroundColor : palette().surface,
          borderRadius: RADIUS.panel,
          borderWidth: 1,
          borderColor: isUser() ? mobileUserBubbleColors(palette()).borderColor : palette().border,
          paddingHorizontal: 12,
          paddingVertical: 10,
          gap: 6,
          minWidth: 0,
          overflow: "hidden",
        }}
      >
        <If when={isUser() && (userParsed()?.text.length ?? 0) > 0}>
          <Text
            style={{
              fontSize: TYPOGRAPHY.fontSize.md,
              lineHeight: 21,
              color: mobileUserBubbleColors(palette()).textColor,
            }}
          >
            {userParsed()?.text ?? ""}
          </Text>
        </If>

        <If when={isUser() && (userParsed()?.attachments.length ?? 0) > 0}>
          <SentMessageAttachments
            messageId={props.message.id}
            attachments={userParsed()?.attachments ?? []}
            compact={true}
          />
        </If>

        <If when={textContent().length > 0 && !isUser()}>
          <View testID={`mobile-msg-markdown-${props.message.id}`} style={{ width: "100%", minWidth: 0, overflow: "hidden" }}>
            <MarkdownBody
              markdown={sanitizeMobileAssistantMarkdown(props.message.content)}
              styles={createMobileMarkdownStyles(palette())}
              options={{ html: false, images: false, links: true, math: true, alerts: true }}
              links="report"
              contextMenu={[{ id: "copy" }]}
              onLinkPress={(e) => openSafePreviewLink(e.url)}
              renderImage={(img) => (
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                  {img.alt?.trim() ? `[image: ${img.alt.trim()}]` : "[image]"}
                </Text>
              )}
              selectable={true}
              wrapAllCodeBlocks={true}
              codeBlockScrollbar={false}
              tableScrollbar={false}
            />
          </View>
        </If>

        <If when={textContent().length === 0 && Boolean(fallback())}>
          <View
            testID={`mobile-msg-fallback-${props.message.id}`}
            style={{ flexDirection: "row", alignItems: "center", gap: 8, minWidth: 0 }}
          >
            <MetaTag tone="default">{fallback()!.tag}</MetaTag>
            <Text
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: TYPOGRAPHY.fontSize.sm,
                lineHeight: 19,
                color: palette().inkMuted,
              }}
            >
              {fallback()!.summary}
            </Text>
          </View>
        </If>
      </View>
    </View>
  );
}
