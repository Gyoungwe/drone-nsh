import { Text, View, type JSX } from "nsh";
import type {
  UiSpecElement,
  UiSpecGap,
  UiSpecMetricTone,
  UiSpecPrimitiveType,
  UiSpecTone,
} from "../client";
import { MetaTag, StatusChip } from "../primitives";
import { accentSoft, palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import {
  renderCatalogDataElement,
  toneColor,
  type CatalogRenderContext,
} from "./ui-spec-catalog-data";

export type { CatalogRenderContext };

export const UI_SPEC_PRIMITIVE_SET: ReadonlySet<UiSpecPrimitiveType> = new Set([
  "Stack", "Grid", "Card", "Text", "Metric", "Badge", "Table",
  "BarRow", "KeyValue", "Divider", "Tabs", "Button", "EmptyState", "CodeBlock", "Link",
]);

const GAP_MAP: Readonly<Record<UiSpecGap, number>> = {
  xs: SPACE.xs,
  sm: SPACE.sm,
  md: SPACE.md,
  lg: SPACE.lg,
};

const ALIGN_MAP = { start: "flex-start", center: "center", end: "flex-end", stretch: "stretch" } as const;
const JUSTIFY_MAP = { start: "flex-start", center: "center", end: "flex-end", between: "space-between" } as const;

function metricMetaTone(tone?: UiSpecMetricTone): "default" | "accent" | "warn" | "destructive" {
  return tone === "ok" ? "accent" : tone === "warn" ? "warn" : tone === "err" ? "destructive" : "default";
}

function resolveBadge(label: string, tone?: UiSpecTone, testID?: string): JSX.Element {
  if (tone === "ok" || tone === "idle" || tone === "working" || tone === "warn" || tone === "err") {
    return <StatusChip testID={testID} tone={tone}>{label}</StatusChip>;
  }
  return <MetaTag testID={testID} framed={true}>{label}</MetaTag>;
}

/**
 * Renders one validated `UiSpecElement` into its native `DESIGN.md` Quiet Monochrome primitive.
 * Strictly zero `<Canvas>`, zero `Animated.loop`, zero `<WebView>`, zero raw hex, zero Box-in-Box.
 */
export function renderCatalogElement(id: string, el: UiSpecElement, ctx: CatalogRenderContext): JSX.Element {
  const tid = `uispec-${ctx.viewId}-${id}`;

  switch (el.type) {
    case "Stack": {
      const p = el.props ?? {};
      const dir = p.direction === "row" ? "row" : "column";
      return (
        <View
          testID={tid}
          style={{
            flexDirection: dir,
            gap: GAP_MAP[p.gap ?? "sm"] ?? SPACE.sm,
            alignItems: p.align ? ALIGN_MAP[p.align] : (dir === "row" ? "center" : "stretch"),
            justifyContent: p.justify ? JUSTIFY_MAP[p.justify] : "flex-start",
            flexWrap: p.wrap ? "wrap" : "nowrap",
            minWidth: 0,
          }}
        >
          {(el.children ?? []).map((cid) => ctx.renderChild(cid, ctx.insideCard))}
        </View>
      );
    }

    case "Grid": {
      const p = el.props ?? {};
      const cols = ctx.compact ? Math.min(p.columns ?? 2, 2) : (p.columns ?? 2);
      const gap = GAP_MAP[p.gap ?? "sm"] ?? SPACE.sm;
      const children = el.children ?? [];
      const rows: string[][] = [];
      for (let i = 0; i < children.length; i += cols) rows.push(children.slice(i, i + cols));
      return (
        <View testID={tid} style={{ gap, minWidth: 0 }}>
          {rows.map((row) => (
            <View style={{ flexDirection: "row", gap, alignItems: "stretch", minWidth: 0 }}>
              {row.map((cid) => (
                <View style={{ flex: 1, minWidth: 0 }}>{ctx.renderChild(cid, ctx.insideCard)}</View>
              ))}
            </View>
          ))}
        </View>
      );
    }

    case "Card": {
      const p = el.props ?? {};
      const compact = p.density === "compact" || Boolean(ctx.compact);
      const bg = p.tone === "accent" ? accentSoft() : p.tone === "muted" ? palette().surfaceSubtle : palette().surface;
      // Prevent Box-in-Box nesting: nested Card degrades to a clean 1px top hairline section.
      const frameStyle = ctx.insideCard
        ? { borderTopWidth: 1, borderTopColor: palette().border, paddingTop: SPACE.mdOptical, gap: SPACE.sm }
        : {
            borderRadius: compact ? RADIUS.overlay : RADIUS.panel,
            borderWidth: 1,
            borderColor: palette().border,
            backgroundColor: bg,
            paddingHorizontal: compact ? SPACE.md : SPACE.lg,
            paddingVertical: compact ? SPACE.mdOptical : SPACE.md,
            gap: compact ? SPACE.sm : SPACE.mdOptical,
          };
      return (
        <View testID={tid} style={{ ...frameStyle, minWidth: 0 }}>
          <If when={Boolean(p.title || p.subtitle)}>
            <View style={{ gap: SPACE.xxs }}>
              <If when={Boolean(p.title)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {p.title ?? ""}
                </Text>
              </If>
              <If when={Boolean(p.subtitle)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                  {p.subtitle ?? ""}
                </Text>
              </If>
            </View>
          </If>
          {(el.children ?? []).map((cid) => ctx.renderChild(cid, true))}
        </View>
      );
    }

    case "Text": {
      const { content, variant = "body", maxLines } = el.props;
      const fontSize =
        variant === "heading" ? TYPOGRAPHY.fontSize.lg
          : variant === "subheading" ? TYPOGRAPHY.fontSize.md
            : variant === "muted" || variant === "mono" ? TYPOGRAPHY.fontSize.xs
              : TYPOGRAPHY.fontSize.sm;
      return (
        <Text
          testID={tid}
          style={{
            fontSize,
            fontWeight: variant === "heading" || variant === "subheading" ? "600" : "400",
            fontFamily: variant === "mono" ? "monospace" : undefined,
            color: variant === "muted" ? palette().inkMuted : palette().ink,
            lineHeight: variant === "heading" ? 24 : variant === "subheading" ? 20 : 18,
            ...(maxLines ? { numberOfLines: maxLines, textOverflow: "ellipsis" as const } : {}),
          }}
        >
          {content}
        </Text>
      );
    }

    case "Metric": {
      const { label, value, unit, delta, tone } = el.props;
      return (
        <View
          testID={tid}
          style={{
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: SPACE.mdOptical,
            paddingVertical: SPACE.sm,
            gap: SPACE.xs,
            minWidth: 0,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs }}>
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {label}
            </Text>
            <If when={Boolean(delta)}>
              <MetaTag tone={metricMetaTone(tone)}>{delta ?? ""}</MetaTag>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE.xs, flexWrap: "wrap" }}>
            <Text style={{ fontSize: ctx.compact ? TYPOGRAPHY.fontSize.lg : TYPOGRAPHY.fontSize.xl, fontWeight: "600", color: toneColor(tone), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {value}
            </Text>
            <If when={Boolean(unit)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {unit ?? ""}
              </Text>
            </If>
          </View>
        </View>
      );
    }

    case "Badge":
      return resolveBadge(el.props.label, el.props.tone, tid);

    default:
      return renderCatalogDataElement(id, tid, el, ctx);
  }
}
