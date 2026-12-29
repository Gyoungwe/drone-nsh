import { signal, Text, View } from "nsh";
import { uiOverridesStore } from "../../app/ui-overrides-store";
import type { ChatMessage, UiNavRouteTarget } from "../../client";
import { language } from "../../i18n";
import { MetaTag, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { UiSpecRenderer, uiViewsStore, type UiSpecActionHost } from "../../ui-custom";

const DRONE_VIEW_FENCE_RE = /```(?:drone-view|ui-spec)\s*\n([\s\S]*?)```/gi;

export interface ExtractedInlineSpec { readonly key: string; readonly raw: unknown; }

/** Extracts inline `UiSpecV1` payloads from structured message metadata or fenced `drone-view` blocks. */
export function extractInlineCustomSpecs(message: ChatMessage): readonly ExtractedInlineSpec[] {
  const results: ExtractedInlineSpec[] = [];
  const rawMsg = message as unknown as { customViewSpec?: unknown; uiSpecs?: unknown };
  if (rawMsg.customViewSpec != null) results.push({ key: `${message.id}-meta-0`, raw: rawMsg.customViewSpec });
  if (Array.isArray(rawMsg.uiSpecs)) {
    rawMsg.uiSpecs.forEach((item, idx) => {
      if (item != null) results.push({ key: `${message.id}-meta-${idx + 1}`, raw: item });
    });
  }
  if (typeof message.content === "string" && message.content.includes("```")) {
    let match: RegExpExecArray | null;
    let idx = 0;
    DRONE_VIEW_FENCE_RE.lastIndex = 0;
    while ((match = DRONE_VIEW_FENCE_RE.exec(message.content)) !== null) {
      const body = (match[1] ?? "").trim();
      if (!body) continue;
      try { results.push({ key: `${message.id}-fence-${idx}`, raw: JSON.parse(body) }); }
      catch { results.push({ key: `${message.id}-fence-${idx}`, raw: { __malformedJson: body } }); }
      idx += 1;
    }
  }
  return results;
}

/** Strips fenced `drone-view` JSON blocks from markdown so cards are never duplicated as raw JSON. */
export function stripInlineDroneViewBlocks(markdown: string): string {
  if (!markdown || !markdown.includes("```")) return markdown;
  DRONE_VIEW_FENCE_RE.lastIndex = 0;
  return markdown.replace(DRONE_VIEW_FENCE_RE, "").trim();
}

export interface InlineCustomPanelHostProps {
  readonly message: ChatMessage;
  readonly active?: boolean;
  readonly onSendPrompt?: (prompt: string, autoSend?: boolean) => void;
  readonly onOpenRoute?: (route: UiNavRouteTarget) => void;
  readonly onOpenFile?: (relativePath: string) => void;
  readonly onRunSkill?: (skillSlug: string, args?: string) => void;
  readonly onOpenExternalUrl?: (url: string) => void;
  readonly onOpenInDock?: (viewId: string) => void;
}

/** Conversation stream inline mount slot (`inline`): suppressed in Safe Mode or inactive tabs. */
export function InlineCustomPanelHost(props: InlineCustomPanelHostProps) {
  const hiddenKeys = signal<ReadonlySet<string>>(new Set());
  const zh = () => language() === "zh";
  const suppressed = () => props.active === false || uiOverridesStore.safeMode() || uiViewsStore.safeMode();

  const specs = () => (suppressed() ? [] : extractInlineCustomSpecs(props.message).filter((item) => !hiddenKeys().has(item.key)));
  const actionHost: UiSpecActionHost = {
    onSendPrompt: props.onSendPrompt, onOpenRoute: props.onOpenRoute,
    onOpenFile: props.onOpenFile, onRunSkill: props.onRunSkill, onOpenExternalUrl: props.onOpenExternalUrl,
  };

  return (
    <If when={!suppressed() && specs().length > 0}>
      <View testID={`msg-inline-custom-panels-${props.message.id}`} style={{ gap: SPACE.sm, paddingTop: SPACE.xs }}>
        <Each of={specs()} key={(item) => item.key}>
          {(item) => {
            const rawObj = item().raw && typeof item().raw === "object" ? (item().raw as { id?: unknown; title?: unknown }) : null;
            const viewId = typeof rawObj?.id === "string" ? rawObj.id : undefined;
            const title = typeof rawObj?.title === "string" ? rawObj.title : undefined;
            const hide = () => hiddenKeys.update((prev) => new Set([...prev, item().key]));
            return (
              <View
                testID={`inline-custom-card-${item().key}`}
                style={{
                  borderRadius: RADIUS.panel, borderWidth: 1, borderColor: palette().border,
                  backgroundColor: palette().surface, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md, gap: SPACE.sm,
                }}
              >
                <If when={Boolean(title)}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
                    <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                      <UiIcon name="sliders" size={13} color={palette().primary} strokeWidth={1.7} />
                      <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
                        {title ?? ""}
                      </Text>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                      <MetaTag style={{ alignSelf: "center" }}>{zh() ? "科研面板" : "Panel"}</MetaTag>
                      <If when={Boolean(viewId && props.onOpenInDock)}>
                        <V2Button
                          testID={`inline-custom-dock-${viewId}`} variant="ghost" size="xs" iconOnly
                          accessibilityLabel={zh() ? "在独立分屏打开" : "Open in Dock split"}
                          icon="external-link"
                          onPress={() => { if (viewId) props.onOpenInDock?.(viewId); }}
                        />
                      </If>
                    </View>
                  </View>
                </If>
                <UiSpecRenderer testID={`inline-custom-renderer-${item().key}`} spec={item().raw} active={props.active} actionHost={actionHost} onDisable={hide} />
              </View>
            );
          }}
        </Each>
      </View>
    </If>
  );
}
