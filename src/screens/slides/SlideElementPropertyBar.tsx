import { SystemOs } from "drone-host-nshm";
import { effect, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DroneClient } from "../../client";
import type { SlideElementStyle, SlideInsertKind, SlideNativePayloadKind } from "../../client/protocol.generated";
import { language } from "../../i18n";
import { fieldStyle, inputFocusStyle, MetaTag, PressableRow, UiIcon, V2Button } from "../../primitives";
import { CONTROL_HEIGHT, palette, RADIUS, SPACE, TYPOGRAPHY } from "../../theme";
import { resolveSlidePptxTierBadge, type SlideSelectedElementPayload } from "./slide-direct-editor-script";
import { st } from "./slide-strings";

export interface SlideElementPropertyBarProps {
  readonly selected: SlideSelectedElementPayload | null;
  readonly busy?: boolean;
  readonly onUpdateStyle: (patch: SlideElementStyle) => void;
  readonly onDeleteElement: (elementId: string) => void;
  readonly onOpenNativeData: (elementId: string, kind: SlideNativePayloadKind, nativeJson?: Readonly<Record<string, unknown>>) => void;
  readonly onInsertElement: (kind: SlideInsertKind) => void;
  readonly testID?: string;
}

export const SLIDE_INSERT_ITEMS: readonly { readonly kind: SlideInsertKind; readonly labelKey: "edit.insert.text" | "edit.insert.shape" | "edit.insert.image" | "edit.insert.table" | "edit.insert.chart" | "edit.insert.formula" }[] = [
  { kind: "text", labelKey: "edit.insert.text" },
  { kind: "shape", labelKey: "edit.insert.shape" },
  { kind: "image", labelKey: "edit.insert.image" },
  { kind: "table", labelKey: "edit.insert.table" },
  { kind: "chart", labelKey: "edit.insert.chart" },
  { kind: "formula", labelKey: "edit.insert.formula" },
];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const IMAGE_EXT_RE = /\.(?:png|jpe?g|webp|svg)$/i;

export function isValidHexColor(raw: string): boolean {
  return HEX_COLOR_RE.test(raw.trim());
}

/** Picks an image file via native OS picker (or workspace fallback) for `+ 插入元素 -> 图片`. */
export async function pickSlideImagePath(client: DroneClient): Promise<{ path?: string; cancelled?: boolean; invalidExt?: boolean }> {
  if (client.driverKind === "rust-pipe" && typeof SystemOs?.pickAttachmentPaths === "function") {
    try {
      const parsed = JSON.parse(await SystemOs.pickAttachmentPaths());
      const paths = Array.isArray(parsed)
        ? parsed.filter((p): p is string => typeof p === "string" && p.trim().length > 0)
        : [];
      if (paths.length === 0) return { cancelled: true };
      const img = paths.find((p) => IMAGE_EXT_RE.test(p));
      return img ? { path: img } : { invalidExt: true };
    } catch { /* fall through to workspace.pickAttachment */ }
  }
  if (typeof client.workspace.pickAttachment === "function") {
    const picked = await client.workspace.pickAttachment();
    if (!picked?.path) return { cancelled: true };
    return IMAGE_EXT_RE.test(picked.path) ? { path: picked.path } : { invalidExt: true };
  }
  return { cancelled: true };
}

/**
 * Lightweight top floating property bar rendered above the slide canvas in Direct Edit mode.
 * Supports text styling, Warm Alabaster + scientific swatches + HEX input, native data modal
 * entry, Tier 2 vector path hint, element deletion, and 2D-only element insertion.
 */
export function SlideElementPropertyBar(props: SlideElementPropertyBarProps) {
  const colorTarget = signal<"fill" | "stroke">("fill");
  const hexDraft = signal("");
  const insertOpen = signal(false);

  const swatches = (): readonly string[] => {
    const p = palette();
    return [p.ink, p.primary, ...p.chartSeries.slice(0, 4), p.destructive, p.canvas];
  };

  const isText = () => props.selected?.kind === "text";

  effect(() => {
    if (isText() && colorTarget() === "stroke") queueMicrotask(() => colorTarget.set("fill"));
  });

  const applyColor = (hex: string) => {
    const trimmed = hex.trim();
    if (props.busy || !isValidHexColor(trimmed) || !props.selected) return;
    const target = isText() ? "fill" : colorTarget();
    props.onUpdateStyle(target === "stroke" ? { stroke: trimmed } : { fill: trimmed });
    hexDraft.set(trimmed);
  };

  const currentFontSize = () => Math.round(props.selected?.style.fontSize ?? 20);
  const isBold = () => {
    const fw = props.selected?.style.fontWeight;
    return fw === "bold" || fw === "700" || fw === "600";
  };
  const isTier2Path = () => props.selected?.pptxTier === 2 || props.selected?.kind === "path";
  const stepFontSize = (delta: number) => {
    if (!props.selected) return;
    props.onUpdateStyle({ fontSize: Math.max(11, Math.min(120, currentFontSize() + delta)) });
  };

  return (
    <View
      testID={props.testID ?? "slide-element-property-bar"}
      style={{
        paddingHorizontal: SPACE.md, paddingVertical: SPACE.smOptical, borderBottomWidth: 1,
        borderBottomColor: palette().border, backgroundColor: palette().surface, gap: SPACE.smOptical,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical, flexShrink: 1 }}>
          <If
            when={Boolean(props.selected)}
            else={<Text testID="slide-prop-empty-hint" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{st("edit.selectHint")}</Text>}
          >
            <MetaTag tone={props.selected!.pptxTier === 1 ? "accent" : "default"}>
              {resolveSlidePptxTierBadge(props.selected!.kind, props.selected!.pptxTier, language())}
            </MetaTag>

            <If when={isText()}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
                <V2Button testID="slide-prop-font-dec" variant="ghost" size="xs" iconOnly disabled={props.busy} accessibilityLabel={st("edit.fontSizeDown")} onPress={() => stepFontSize(-2)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>A-</Text>
                </V2Button>
                <Text testID="slide-prop-font-size" style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                  {`${currentFontSize()}px`}
                </Text>
                <V2Button testID="slide-prop-font-inc" variant="ghost" size="xs" iconOnly disabled={props.busy} accessibilityLabel={st("edit.fontSizeUp")} onPress={() => stepFontSize(2)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "600", color: palette().ink }}>A+</Text>
                </V2Button>
                <V2Button testID="slide-prop-bold" variant={isBold() ? "primary" : "secondary"} size="xs" disabled={props.busy} accessibilityLabel={st("edit.bold")} onPress={() => props.onUpdateStyle({ fontWeight: isBold() ? "400" : "700" })}>B</V2Button>
                <V2Button testID="slide-prop-align-left" variant={props.selected?.style.textAnchor === "start" ? "secondary" : "ghost"} size="xs" disabled={props.busy} accessibilityLabel={st("edit.alignLeft")} onPress={() => props.onUpdateStyle({ textAnchor: "start" })}>L</V2Button>
                <V2Button testID="slide-prop-align-center" variant={props.selected?.style.textAnchor === "middle" ? "secondary" : "ghost"} size="xs" disabled={props.busy} accessibilityLabel={st("edit.alignCenter")} onPress={() => props.onUpdateStyle({ textAnchor: "middle" })}>C</V2Button>
                <V2Button testID="slide-prop-align-right" variant={props.selected?.style.textAnchor === "end" ? "secondary" : "ghost"} size="xs" disabled={props.busy} accessibilityLabel={st("edit.alignRight")} onPress={() => props.onUpdateStyle({ textAnchor: "end" })}>R</V2Button>
              </View>
            </If>

            <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
              <V2Button testID="slide-prop-target-fill" variant={colorTarget() === "fill" ? "secondary" : "ghost"} size="xs" onPress={() => colorTarget.set("fill")}>
                {isText() ? st("edit.colorText") : st("edit.colorFill")}
              </V2Button>
              <If when={!isText()}>
                <V2Button testID="slide-prop-target-stroke" variant={colorTarget() === "stroke" ? "secondary" : "ghost"} size="xs" onPress={() => colorTarget.set("stroke")}>
                  {st("edit.colorStroke")}
                </V2Button>
              </If>
              <Each of={swatches()} key={(c) => c}>
                {(color) => (
                  <PressableRow
                    testID={`slide-prop-swatch-${color().replace("#", "")}`}
                    disabled={props.busy}
                    accessibilityLabel={`${isText() ? "fill" : colorTarget()} ${color()}`}
                    onPress={() => { if (!props.busy) applyColor(color()); }}
                    style={{
                      width: SPACE.xl, height: SPACE.xl, padding: SPACE.xxs, borderRadius: RADIUS.swatch,
                      borderWidth: 1, borderColor: palette().borderStrong, backgroundColor: color(),
                    }}
                  />
                )}
              </Each>
              <Input
                testID="slide-prop-hex-input"
                value={hexDraft()}
                placeholder={st("edit.hexPlaceholder")}
                onChange={(e) => hexDraft.set(e.value)}
                focusVisibleStyle={inputFocusStyle()}
                focusStyle={inputFocusStyle()}
                style={{ ...fieldStyle({ density: "compact" }), width: 84, height: CONTROL_HEIGHT.xs, fontFamily: "monospace" }}
              />
              <V2Button testID="slide-prop-hex-apply" variant="secondary" size="xs" disabled={props.busy || !isValidHexColor(hexDraft())} onPress={() => applyColor(hexDraft())}>
                {st("edit.applyColor")}
              </V2Button>
            </View>

            <If when={Boolean(props.selected?.nativePayloadKind)}>
              <V2Button
                testID="slide-prop-edit-native-btn"
                variant="primary"
                size="xs"
                icon="sliders"
                disabled={props.busy}
                onPress={() => {
                  const sel = props.selected!;
                  if (sel.nativePayloadKind) props.onOpenNativeData(sel.elementId, sel.nativePayloadKind, sel.nativeJson);
                }}
              >
                {st("edit.editNativeData")}
              </V2Button>
            </If>

            <If when={isTier2Path()}>
              <Text testID="slide-prop-tier2-hint" style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkSubtle }}>
                {st("edit.tier2Hint")}
              </Text>
            </If>

            <V2Button
              testID="slide-prop-delete-btn"
              variant="ghost"
              size="xs"
              iconOnly
              disabled={props.busy}
              accessibilityLabel={st("edit.deleteElement")}
              onPress={() => props.selected && props.onDeleteElement(props.selected.elementId)}
            >
              <UiIcon name="trash-2" size={14} color={palette().destructive} />
            </V2Button>
          </If>
        </View>

        <V2Button testID="slide-prop-insert-toggle" variant={insertOpen() ? "primary" : "secondary"} size="xs" disabled={props.busy} onPress={() => insertOpen.set(!insertOpen())}>
          {st("edit.insert")}
        </V2Button>
      </View>

      <If when={insertOpen()}>
        <View
          testID="slide-prop-insert-menu"
          style={{
            flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: SPACE.smOptical,
            paddingTop: SPACE.xs, borderTopWidth: 1, borderTopColor: palette().border,
          }}
        >
          <Each of={SLIDE_INSERT_ITEMS} key={(item) => item.kind}>
            {(item) => (
              <V2Button
                testID={`slide-insert-${item().kind}`}
                variant="secondary"
                size="xs"
                disabled={props.busy}
                onPress={() => { insertOpen.set(false); props.onInsertElement(item().kind); }}
              >
                {st(item().labelKey)}
              </V2Button>
            )}
          </Each>
        </View>
      </If>
    </View>
  );
}
