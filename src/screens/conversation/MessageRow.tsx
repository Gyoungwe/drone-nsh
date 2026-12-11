import { Clipboard, Text, View } from "nsh";
import { TextView } from "nsh/base";
import type { ChatMessage } from "../../client";
import { language } from "../../i18n";
import { MetaTag, V2Button } from "../../primitives";
import { INSECT_COLORS, type InsectId, palette, RADIUS, TYPOGRAPHY } from "../../theme";
import { StageProgressCard } from "./StageProgressCard";
import { ct } from "./strings";

export interface MessageRowProps {
  /** Reactive getter for recycled `<List>` cells. */
  readonly message: () => ChatMessage;
  /** Currently streaming assistant message id, if any. */
  readonly streamingMessageId?: () => string | null;
  /** Recently copied message id for brief confirmation feedback. */
  readonly copiedMessageId?: () => string | null;
  readonly onCopy?: (message: ChatMessage) => void;
  readonly onResend?: (message: ChatMessage) => void;
  readonly onOpenLink?: (url: string) => void;
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function resolveInsect(botId?: InsectId) {
  return INSECT_COLORS[botId ?? "bee"] ?? INSECT_COLORS.bee;
}

/**
 * Recycled-cell-safe message row for `<List>`:
 * - User: quiet paper-ink bubble (`RADIUS.overlay` = 10px) with Copy & Resend actions.
 * - Assistant: zero-box editorial typography with 5-insect dot header, `MetaTag` token/clock,
 *   optional `StageProgressCard`, and native `<TextView>` (Markdown + RaTeX + Tree-sitter).
 * - System: quiet hairline metadata notice.
 */
export function MessageRow(props: MessageRowProps) {
  const m = () => props.message();
  const isUser = () => m().role === "user";
  const isAssistant = () => m().role === "assistant";
  const isStreaming = () =>
    isAssistant() && props.streamingMessageId?.() === m().id;
  const isCopied = () => props.copiedMessageId?.() === m().id;

  const handleCopy = () => {
    const current = m();
    void Clipboard.writeText(current.content).catch(() => {});
    props.onCopy?.(current);
  };

  const handleResend = () => {
    props.onResend?.(m());
  };

  const authorName = () => {
    const insect = resolveInsect(m().botId);
    return language() === "en" ? insect.labelEn : insect.labelZh;
  };

  const tokenText = () => {
    const tok = m().tokens;
    if (!tok || tok <= 0) return null;
    return `${tok.toLocaleString("en-US")} ${ct("conv.tokens")}`;
  };

  return (
    <View
      testID={`msg-row-${m().id}`}
      style={{
        width: "100%",
        paddingVertical: 10,
      }}
    >
      <If when={isUser()}>
        <View
          style={{
            alignItems: "flex-end",
            gap: 6,
          }}
        >
          <View
            style={{
              maxWidth: "84%",
              borderRadius: RADIUS.overlay,
              borderWidth: 1,
              borderColor: palette().border,
              backgroundColor: palette().surfaceSubtle,
              paddingHorizontal: 14,
              paddingVertical: 10,
              gap: 6,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: palette().inkMuted,
                }}
              >
                {ct("conv.you")}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {formatClock(m().createdAt)}
              </Text>
            </View>
            <Text
              style={{
                fontSize: 14,
                lineHeight: 22,
                color: palette().ink,
              }}
            >
              {m().content}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <V2Button
              variant="ghost"
              size="xs"
              testID={`msg-copy-${m().id}`}
              onPress={handleCopy}
            >
              {isCopied() ? ct("conv.copied") : ct("conv.copy")}
            </V2Button>
            <If when={Boolean(props.onResend)}>
              <V2Button
                variant="ghost"
                size="xs"
                testID={`msg-resend-${m().id}`}
                onPress={handleResend}
              >
                {ct("conv.resend")}
              </V2Button>
            </If>
          </View>
        </View>
      </If>

      <If when={isAssistant()}>
        <View
          style={{
            width: "100%",
            gap: 8,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: palette().border,
          }}
        >
          {/* Editorial author header with 5-insect squadron dot */}
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
              <View
                style={{
                  width: 9,
                  height: 9,
                  borderRadius: RADIUS.pill,
                  backgroundColor: resolveInsect(m().botId).fill,
                  borderWidth: 1.5,
                  borderColor: resolveInsect(m().botId).stroke,
                }}
              />
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: palette().ink,
                }}
              >
                {authorName()}
              </Text>
              <Text
                style={{
                  fontSize: 11,
                  color: palette().inkSubtle,
                  fontVariant: [...TYPOGRAPHY.tabularNums],
                }}
              >
                {formatClock(m().createdAt)}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <If when={tokenText() !== null}>
                <MetaTag>{tokenText() ?? ""}</MetaTag>
              </If>
              <V2Button
                variant="ghost"
                size="xs"
                testID={`msg-copy-${m().id}`}
                onPress={handleCopy}
              >
                {isCopied() ? ct("conv.copied") : ct("conv.copy")}
              </V2Button>
            </View>
          </View>

          {/* Optional turn stage indicator */}
          <If when={Boolean(m().stage)}>
            <StageProgressCard
              compact={true}
              stage={
                m().stage ?? { phase: "done", label: "" }
              }
            />
          </If>

          {/* Native Markdown + RaTeX math + Tree-sitter highlighted code */}
          <TextView
            markdown={m().content}
            selectable={true}
            options={{
              math: true,
              alerts: true,
              links: true,
              streaming: isStreaming(),
            }}
            codeBlockActions={[{ id: "copy" }]}
            streamingCaret={
              isStreaming() ? (
                <View
                  style={{
                    width: 2,
                    height: 14,
                    backgroundColor: palette().stream.mid,
                    borderRadius: 1,
                  }}
                />
              ) : undefined
            }
            onLinkPress={(e) => props.onOpenLink?.(e.url)}
            styles={{
              paragraph: { color: palette().ink },
            }}
          />
        </View>
      </If>

      <If when={!isUser() && !isAssistant()}>
        <View style={{ alignItems: "center", paddingVertical: 4 }}>
          <MetaTag>{m().content}</MetaTag>
        </View>
      </If>
    </View>
  );
}
