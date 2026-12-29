import { Clipboard, openUrl, Scroll, Text, View, type JSX } from "nsh";
import type { UiSpecElement, UiSpecMetricTone, UiSpecStateValue } from "../client";
import { language } from "../i18n";
import {
  CopyActionButton,
  EmptyState,
  MetaTag,
  PressableRow,
  SlidingTabBar,
  UI_ICON_PATHS,
  UiIcon,
  V2Button,
  type UiIconName,
} from "../primitives";
import { palette, RADIUS, SPACE, TYPOGRAPHY } from "../theme";
import { isSafeHttpsHref, type UiSpecActionHost } from "./ui-spec-actions";

export interface CatalogRenderContext {
  readonly viewId: string;
  readonly insideCard: boolean;
  readonly compact?: boolean;
  readonly getState: () => Readonly<Record<string, UiSpecStateValue>>;
  readonly setStateValue: (key: string, value: UiSpecStateValue) => void;
  readonly triggerAction: (actionId: string) => void;
  readonly renderChild: (childId: string, nextInsideCard?: boolean) => JSX.Element | null;
  readonly host: UiSpecActionHost;
}

export function resolveSafeIcon(name?: string): UiIconName | undefined {
  return name && Object.hasOwn(UI_ICON_PATHS, name) ? (name as UiIconName) : undefined;
}

export function toneColor(tone?: UiSpecMetricTone): string {
  const p = palette();
  return tone === "ok" ? p.ok : tone === "warn" ? p.warn : tone === "err" ? p.destructive : p.ink;
}

function barFillColor(tone?: UiSpecMetricTone): string {
  const p = palette();
  return tone === "ok" ? p.ok : tone === "warn" ? p.warn : tone === "err" ? p.destructive : p.primary;
}

/** Data & interactive leaf primitives (`Table`, `BarRow`, `KeyValue`, `Divider`, `Tabs`, `Button`, `EmptyState`, `CodeBlock`, `Link`). */
export function renderCatalogDataElement(
  id: string,
  tid: string,
  el: Extract<UiSpecElement, { type: "Table" | "BarRow" | "KeyValue" | "Divider" | "Tabs" | "Button" | "EmptyState" | "CodeBlock" | "Link" }>,
  ctx: CatalogRenderContext,
): JSX.Element {
  const zh = () => language() === "zh";

  switch (el.type) {
    case "Table": {
      const cols = el.props.columns.slice(0, 20);
      const rows = el.props.rows.slice(0, 200);
      const rowPadY = el.props.compact ? SPACE.xs : SPACE.smOptical;
      return (
        <View testID={tid} style={{ gap: SPACE.xs, minWidth: 0 }}>
          <If when={Boolean(el.props.caption)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkMuted }}>
              {el.props.caption ?? ""}
            </Text>
          </If>
          <Scroll horizontal={true} style={{ width: "100%", minWidth: 0 }}>
            <View style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().canvas, minWidth: "100%" }}>
              <View style={{ flexDirection: "row", backgroundColor: palette().surfaceSubtle, borderBottomWidth: 1, borderBottomColor: palette().border }}>
                {cols.map((col) => (
                  <View style={{ flex: 1, minWidth: 72, paddingHorizontal: SPACE.sm, paddingVertical: SPACE.smOptical }}>
                    <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted, textAlign: col.align ?? (col.numeric ? "right" : "left") }}>
                      {col.label}
                    </Text>
                  </View>
                ))}
              </View>
              {rows.map((row, idx) => (
                <View style={{ flexDirection: "row", borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: palette().border }}>
                  {cols.map((col) => {
                    const cell = Object.hasOwn(row, col.key) ? String(row[col.key] ?? "") : "";
                    return (
                      <View style={{ flex: 1, minWidth: 72, paddingHorizontal: SPACE.sm, paddingVertical: rowPadY }}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, textAlign: col.align ?? (col.numeric ? "right" : "left"), fontVariant: col.numeric ? [...TYPOGRAPHY.tabularNums] : undefined }}>
                          {cell}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </Scroll>
        </View>
      );
    }

    case "BarRow": {
      const { label, value, max = 100, displayValue, tone } = el.props;
      const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
      const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? (value / safeMax) * 100 : 0));
      return (
        <View testID={tid} style={{ gap: SPACE.xs, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
            <Text style={{ flex: 1, minWidth: 0, fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, numberOfLines: 1, textOverflow: "ellipsis" }}>
              {label}
            </Text>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: toneColor(tone), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
              {displayValue ?? `${Math.round(pct)}%`}
            </Text>
          </View>
          <View style={{ height: 6, width: "100%", flexDirection: "row", borderRadius: RADIUS.swatch, backgroundColor: palette().surfaceSubtle, overflow: "hidden" }}>
            <If when={pct > 0}>
              <View style={{ height: 6, flex: pct, borderRadius: RADIUS.swatch, backgroundColor: barFillColor(tone) }} />
            </If>
            <If when={pct < 100}>
              <View style={{ height: 6, flex: 100 - pct }} />
            </If>
          </View>
        </View>
      );
    }

    case "KeyValue": {
      const stacked = el.props.layout === "stacked";
      return (
        <View testID={tid} style={{ gap: SPACE.xs, minWidth: 0 }}>
          {el.props.items.slice(0, 40).map((item, idx) => (
            <View style={{ flexDirection: stacked ? "column" : "row", alignItems: stacked ? "flex-start" : "center", justifyContent: "space-between", gap: SPACE.xs, paddingTop: idx === 0 ? SPACE.none : SPACE.xs, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: palette().border }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{item.key}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", fontFamily: item.mono ? "monospace" : undefined, color: toneColor(item.tone), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {item.value}
              </Text>
            </View>
          ))}
        </View>
      );
    }

    case "Divider":
      return (
        <View testID={tid} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.xxs }}>
          <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
          <If when={Boolean(el.props?.label)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
              {el.props?.label ?? ""}
            </Text>
            <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
          </If>
        </View>
      );

    case "Tabs": {
      const tabs = el.props.tabs;
      const stateKey = el.props.bindStateKey ?? `__tabs_${id}`;
      const activeId = () => {
        const cur = ctx.getState()[stateKey];
        if (typeof cur === "string" && tabs.some((t) => t.id === cur)) return cur;
        if (el.props.defaultTab && tabs.some((t) => t.id === el.props.defaultTab)) return el.props.defaultTab;
        return tabs[0]?.id ?? "";
      };
      const activeTab = () => tabs.find((t) => t.id === activeId()) ?? tabs[0];
      return (
        <View testID={tid} style={{ gap: SPACE.sm, minWidth: 0 }}>
          <SlidingTabBar<string>
            testID={`${tid}-bar`}
            ariaLabel={zh() ? "面板切换标签" : "Panel tabs"}
            size="sm"
            value={activeId()}
            onChange={(nextId) => ctx.setStateValue(stateKey, nextId)}
            tabs={tabs.map((t) => ({ id: t.id, label: t.label }))}
          />
          {() => {
            const target = activeTab()?.elementId;
            return target ? ctx.renderChild(target, ctx.insideCard) : null;
          }}
        </View>
      );
    }

    case "Button": {
      const { label, variant = "secondary", size = "sm", icon, actionId, disabledWhenStateKey } = el.props;
      const safeIcon = resolveSafeIcon(icon);
      const isDisabled = () => Boolean(disabledWhenStateKey && ctx.getState()[disabledWhenStateKey]);
      return (
        <V2Button
          testID={tid}
          variant={variant}
          size={size}
          disabled={isDisabled()}
          icon={safeIcon}
          onPress={() => ctx.triggerAction(actionId)}
        >
          {label}
        </V2Button>
      );
    }

    case "EmptyState": {
      const { title, hint, actionId, actionLabel } = el.props;
      return (
        <EmptyState
          testID={tid}
          density="compact"
          title={title}
          hint={hint}
          action={
            actionId && actionLabel ? (
              <V2Button testID={`${tid}-action`} variant="secondary" size="xs" onPress={() => ctx.triggerAction(actionId)}>
                {actionLabel}
              </V2Button>
            ) : undefined
          }
        />
      );
    }

    case "CodeBlock": {
      const { code, language: lang, caption, copyable = true } = el.props;
      return (
        <View testID={tid} style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, gap: SPACE.xs }}>
          <If when={Boolean(caption || lang || copyable)}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <If when={Boolean(caption)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {caption ?? ""}
                  </Text>
                </If>
                <If when={Boolean(lang)}>
                  <MetaTag>{lang ?? ""}</MetaTag>
                </If>
              </View>
              <If when={copyable}>
                <CopyActionButton
                  testID={`${tid}-copy`}
                  iconOnly
                  size="xs"
                  iconSize={12}
                  accessibilityLabel={zh() ? "复制代码" : "Copy code"}
                  onCopy={async () => {
                    if (ctx.host.onCopyText) { await ctx.host.onCopyText(code); return true; }
                    return (await Clipboard.writeText(code).catch(() => "failed")) !== "failed";
                  }}
                />
              </If>
            </View>
          </If>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", lineHeight: 18, color: palette().ink }}>
            {code}
          </Text>
        </View>
      );
    }

    case "Link": {
      const { label, href } = el.props;
      if (!isSafeHttpsHref(href)) {
        return (
          <View testID={`${tid}-blocked`} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs }}>
            <MetaTag tone="warn">{zh() ? "已拦截不安全链接" : "Blocked unsafe link"}</MetaTag>
          </View>
        );
      }
      return (
        <PressableRow
          testID={tid}
          radius={RADIUS.control}
          accessibilityLabel={label}
          onPress={() => {
            if (ctx.host.onOpenExternalUrl) ctx.host.onOpenExternalUrl(href);
            else void openUrl(href);
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, alignSelf: "flex-start", paddingHorizontal: SPACE.xs, paddingVertical: SPACE.xxs }}
        >
          <UiIcon name="external-link" size={12} color={palette().primary} strokeWidth={1.7} />
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", color: palette().primary }}>
            {label}
          </Text>
        </PressableRow>
      );
    }
  }
}
