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

function resolveGap(gap: unknown): number {
  return typeof gap === "string" && Object.hasOwn(GAP_MAP, gap) ? GAP_MAP[gap as UiSpecGap] : SPACE.sm;
}

function resolveAlign(align: unknown, dir: "row" | "column") {
  if (typeof align === "string" && Object.hasOwn(ALIGN_MAP, align)) {
    return ALIGN_MAP[align as keyof typeof ALIGN_MAP];
  }
  return dir === "row" ? "center" : "stretch";
}

function resolveJustify(justify: unknown) {
  if (typeof justify === "string" && Object.hasOwn(JUSTIFY_MAP, justify)) {
    return JUSTIFY_MAP[justify as keyof typeof JUSTIFY_MAP];
  }
  return "flex-start";
}

function clampGridColumns(raw: unknown, compact?: boolean): number {
  const parsed = typeof raw === "number" && Number.isFinite(raw) ? Math.floor(raw) : 2;
  const bounded = Math.max(1, Math.min(4, parsed));
  return compact ? Math.min(bounded, 2) : bounded;
}

function safeStr(val: unknown): string {
  return typeof val === "string" ? val : "";
}

function metricMetaTone(tone?: UiSpecMetricTone): "default" | "ok" | "warn" | "destructive" {
  return tone === "ok" ? "ok" : tone === "warn" ? "warn" : tone === "err" ? "destructive" : "default";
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
      const children = Array.isArray(el.children) ? el.children : [];
      return (
        <View
          testID={tid}
          style={{
            flexDirection: dir,
            gap: resolveGap(p.gap),
            alignItems: resolveAlign(p.align, dir),
            justifyContent: resolveJustify(p.justify),
            flexWrap: p.wrap ? "wrap" : "nowrap",
            minWidth: 0,
          }}
        >
          {children.map((cid) => ctx.renderChild(cid, ctx.insideCard))}
        </View>
      );
    }

    case "Grid": {
      const p = el.props ?? {};
      const cols = clampGridColumns(p.columns, ctx.compact);
      const gap = resolveGap(p.gap);
      const children = Array.isArray(el.children) ? el.children : [];
      const rows: string[][] = [];
      // In narrow Inspector slots, avoid an orphan full-width 3rd card at the bottom by placing the lead KPI on row 1 and the pair below.
      if (ctx.compact && cols === 2 && children.length === 3) {
        rows.push([children[0]!], [children[1]!, children[2]!]);
      } else {
        for (let i = 0; i < children.length; i += cols) rows.push(children.slice(i, i + cols));
      }
      return (
        <View testID={tid} style={{ gap, minWidth: 0 }}>
          {rows.map((row) => (
            <View style={{ flexDirection: "row", gap, alignItems: "stretch", minWidth: 0 }}>
              {row.map((cid) => (
                <View style={{ flex: 1, minWidth: 0, flexDirection: "column" }}>
                  {ctx.renderChild(cid, ctx.insideCard, true)}
                </View>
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
      const cardTitle = safeStr(p.title);
      const cardSubtitle = safeStr(p.subtitle);
      const children = Array.isArray(el.children) ? el.children : [];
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
          <If when={Boolean(cardTitle || cardSubtitle)}>
            <View style={{ gap: SPACE.xxs }}>
              <If when={Boolean(cardTitle)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.sm, fontWeight: "600", color: palette().ink }}>
                  {cardTitle}
                </Text>
              </If>
              <If when={Boolean(cardSubtitle)}>
                <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>
                  {cardSubtitle}
                </Text>
              </If>
            </View>
          </If>
          {children.map((cid) => ctx.renderChild(cid, true))}
        </View>
      );
    }

    case "Text": {
      const p = el.props ?? { content: "" };
      const content = safeStr(p.content);
      const variant = p.variant ?? "body";
      const maxLines = typeof p.maxLines === "number" && Number.isFinite(p.maxLines) && p.maxLines > 0 ? Math.floor(p.maxLines) : undefined;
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
      const p = el.props ?? { label: "", value: "" };
      const label = safeStr(p.label);
      const value = safeStr(p.value);
      const unit = safeStr(p.unit);
      const delta = safeStr(p.delta);
      const tone = p.tone;
      return (
        <View
          testID={tid}
          style={{
            ...(ctx.inGrid ? { flex: 1 } : {}),
            borderRadius: RADIUS.control,
            backgroundColor: palette().surfaceSubtle,
            paddingHorizontal: SPACE.mdOptical,
            paddingVertical: SPACE.sm,
            gap: SPACE.xs,
            minWidth: 0,
            justifyContent: "flex-start",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.xs, minHeight: 22 }}>
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {label}
            </Text>
            <If when={Boolean(delta)}>
              <MetaTag tone={metricMetaTone(tone)} style={{ alignSelf: "center" }}>{delta}</MetaTag>
            </If>
          </View>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: SPACE.xs, flexWrap: "wrap" }}>
            <Text style={{ fontSize: ctx.compact ? TYPOGRAPHY.fontSize.lg : TYPOGRAPHY.fontSize.xl, fontWeight: "600", color: toneColor(tone), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {value}
            </Text>
            <If when={Boolean(unit)}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, color: palette().inkSubtle, fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {unit}
              </Text>
            </If>
          </View>
        </View>
      );
    }

    case "Badge":
      return resolveBadge(safeStr(el.props?.label), el.props?.tone, tid);

    default:
      return renderCatalogDataElement(id, tid, el, ctx);
  }
}
