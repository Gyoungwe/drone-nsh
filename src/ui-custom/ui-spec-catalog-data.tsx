import { Clipboard, openUrl, Scroll, Text, View, type JSX } from "nsh";
import type { UiSpecActionKind, UiSpecElement, UiSpecMetricTone, UiSpecStateValue } from "../client";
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
import { isSafeHttpsHref, isSafeStateKey, type UiSpecActionHost } from "./ui-spec-actions";

export interface CatalogRenderContext {
  readonly viewId: string;
  readonly insideCard: boolean;
  readonly inGrid?: boolean;
  readonly compact?: boolean;
  readonly getState: () => Readonly<Record<string, UiSpecStateValue>>;
  readonly setStateValue: (key: string, value: UiSpecStateValue) => void;
  readonly triggerAction: (actionId: string) => void;
  readonly getActionKind?: (actionId: string) => UiSpecActionKind | undefined;
  readonly renderChild: (childId: string, nextInsideCard?: boolean, nextInGrid?: boolean) => JSX.Element | null;
  readonly renderBranch?: (childId: string, nextInsideCard?: boolean) => JSX.Element | null;
  readonly host: UiSpecActionHost;
}

function safeStr(val: unknown): string {
  return typeof val === "string" ? val : "";
}

function formatCellValue(val: unknown): string {
  if (typeof val === "string") return val;
  if (typeof val === "number") return Number.isFinite(val) ? String(val) : "";
  if (typeof val === "boolean") return String(val);
  return "";
}

function readOwnState(state: Readonly<Record<string, UiSpecStateValue>>, key: string): UiSpecStateValue | undefined {
  return isSafeStateKey(key) && Object.hasOwn(state, key) ? state[key] : undefined;
}

export function resolveSafeIcon(name?: string): UiIconName | undefined {
  return name && Object.hasOwn(UI_ICON_PATHS, name) ? (name as UiIconName) : undefined;
}

function fallbackGhostIcon(kind?: UiSpecActionKind): UiIconName {
  if (kind === "open_file") return "file-text";
  if (kind === "open_route") return "external-link";
  if (kind === "copy_text") return "copy";
  if (kind === "run_skill") return "terminal";
  if (kind === "send_prompt") return "message-square";
  return "sliders";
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
      const p = el.props ?? { columns: [], rows: [] };
      const cols = Array.isArray(p.columns) ? p.columns.filter((c) => c && typeof c === "object" && typeof c.key === "string").slice(0, 20) : [];
      const rows = Array.isArray(p.rows) ? p.rows.filter((r) => r && typeof r === "object" && !Array.isArray(r)).slice(0, 200) : [];
      const caption = safeStr(p.caption);
      const rowPadY = p.compact ? SPACE.xs : SPACE.smOptical;
      return (
        <View testID={tid} style={{ gap: SPACE.xs, minWidth: 0 }}>
          <If when={Boolean(caption)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkMuted }}>
              {caption}
            </Text>
          </If>
          <Scroll horizontal={true} style={{ width: "100%", minWidth: 0 }}>
            <View style={{ borderTopWidth: 1, borderTopColor: palette().borderStrong, borderBottomWidth: 1, borderBottomColor: palette().borderStrong, backgroundColor: "transparent", minWidth: "100%" }}>
              <View style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: palette().border }}>
                {cols.map((col, colIdx) => {
                  const align = col.align === "left" || col.align === "center" || col.align === "right" ? col.align : (col.numeric ? "right" : "left");
                  return (
                    <View style={{ flex: 1, minWidth: 72, paddingLeft: colIdx === 0 ? SPACE.xs : SPACE.sm, paddingRight: colIdx === cols.length - 1 ? SPACE.xs : SPACE.sm, paddingVertical: SPACE.smOptical }}>
                      <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "600", color: palette().inkMuted, textAlign: align }}>
                        {safeStr(col.label)}
                      </Text>
                    </View>
                  );
                })}
              </View>
              {rows.map((row, idx) => (
                <View style={{ flexDirection: "row", borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: palette().border }}>
                  {cols.map((col, colIdx) => {
                    const align = col.align === "left" || col.align === "center" || col.align === "right" ? col.align : (col.numeric ? "right" : "left");
                    const cell = Object.hasOwn(row, col.key) ? formatCellValue(row[col.key]) : "";
                    return (
                      <View style={{ flex: 1, minWidth: 72, paddingLeft: colIdx === 0 ? SPACE.xs : SPACE.sm, paddingRight: colIdx === cols.length - 1 ? SPACE.xs : SPACE.sm, paddingVertical: rowPadY }}>
                        <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().ink, textAlign: align, fontVariant: col.numeric ? [...TYPOGRAPHY.tabularNums] : undefined }}>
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
      const p = el.props ?? { label: "", value: 0 };
      const label = safeStr(p.label);
      const value = typeof p.value === "number" ? p.value : 0;
      const max = typeof p.max === "number" ? p.max : 100;
      const displayValue = typeof p.displayValue === "string" ? p.displayValue : undefined;
      const tone = p.tone;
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
      const p = el.props ?? { items: [] };
      const stacked = p.layout === "stacked";
      const items = Array.isArray(p.items) ? p.items.filter((it) => it && typeof it === "object").slice(0, 40) : [];
      return (
        <View testID={tid} style={{ gap: SPACE.xs, minWidth: 0 }}>
          {items.map((item, idx) => (
            <View style={{ flexDirection: stacked ? "column" : "row", alignItems: stacked ? "flex-start" : "center", justifyContent: "space-between", gap: SPACE.xs, paddingTop: idx === 0 ? SPACE.none : SPACE.xs, borderTopWidth: idx === 0 ? 0 : 1, borderTopColor: palette().border }}>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, color: palette().inkMuted }}>{safeStr(item.key)}</Text>
              <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontWeight: "500", fontFamily: item.mono ? "monospace" : undefined, color: toneColor(item.tone), fontVariant: [...TYPOGRAPHY.tabularNums] }}>
                {safeStr(item.value)}
              </Text>
            </View>
          ))}
        </View>
      );
    }

    case "Divider": {
      const dividerLabel = safeStr(el.props?.label);
      return (
        <View testID={tid} style={{ flexDirection: "row", alignItems: "center", gap: SPACE.sm, paddingVertical: SPACE.xxs }}>
          <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
          <If when={Boolean(dividerLabel)}>
            <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkSubtle }}>
              {dividerLabel}
            </Text>
            <View style={{ flex: 1, height: 1, backgroundColor: palette().border }} />
          </If>
        </View>
      );
    }

    case "Tabs": {
      const p = el.props ?? { tabs: [] };
      const tabs = Array.isArray(p.tabs)
        ? p.tabs.filter((t) => t && typeof t === "object" && typeof t.id === "string" && typeof t.label === "string")
        : [];
      const fallbackKey = `tabs_${id.replace(/[^a-zA-Z0-9_]/g, "_")}`.slice(0, 48);
      const stateKey = isSafeStateKey(p.bindStateKey) ? p.bindStateKey : fallbackKey;
      const activeId = () => {
        const cur = readOwnState(ctx.getState(), stateKey);
        if (typeof cur === "string" && tabs.some((t) => t.id === cur)) return cur;
        if (typeof p.defaultTab === "string" && tabs.some((t) => t.id === p.defaultTab)) return p.defaultTab;
        return tabs[0]?.id ?? "";
      };
      const activeTab = () => tabs.find((t) => t.id === activeId()) ?? tabs[0];
      const renderTabTarget = ctx.renderBranch ?? ctx.renderChild;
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
            return typeof target === "string" && target ? renderTabTarget(target, ctx.insideCard) : null;
          }}
        </View>
      );
    }

    case "Button": {
      const p = el.props ?? { label: "", actionId: "" };
      const label = safeStr(p.label);
      const variant = p.variant === "primary" || p.variant === "secondary" || p.variant === "ghost" || p.variant === "destructive" ? p.variant : "secondary";
      const size = p.size === "xs" || p.size === "sm" || p.size === "md" ? p.size : "sm";
      const actionId = safeStr(p.actionId);
      const safeIcon = resolveSafeIcon(typeof p.icon === "string" ? p.icon : undefined)
        ?? (variant === "ghost" ? fallbackGhostIcon(ctx.getActionKind?.(actionId)) : undefined);
      const disabledKey = typeof p.disabledWhenStateKey === "string" ? p.disabledWhenStateKey : undefined;
      const isDisabled = () => Boolean(disabledKey && readOwnState(ctx.getState(), disabledKey));
      return (
        <V2Button
          testID={tid}
          variant={variant}
          size={size}
          subtleFill={variant === "ghost"}
          disabled={isDisabled()}
          icon={safeIcon}
          onPress={() => ctx.triggerAction(actionId)}
        >
          {label}
        </V2Button>
      );
    }

    case "EmptyState": {
      const p = el.props ?? { title: "" };
      const title = safeStr(p.title);
      const hint = typeof p.hint === "string" ? p.hint : undefined;
      const actionId = safeStr(p.actionId);
      const actionLabel = safeStr(p.actionLabel);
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
      const p = el.props ?? { code: "" };
      const code = safeStr(p.code);
      const lang = safeStr(p.language);
      const caption = safeStr(p.caption);
      const copyable = p.copyable !== false;
      return (
        <View testID={tid} style={{ borderRadius: RADIUS.control, borderWidth: 1, borderColor: palette().border, backgroundColor: palette().surfaceSubtle, paddingHorizontal: SPACE.mdOptical, paddingVertical: SPACE.sm, gap: SPACE.xs }}>
          <If when={Boolean(caption || lang || copyable)}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: SPACE.sm }}>
              <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: SPACE.smOptical }}>
                <If when={Boolean(caption)}>
                  <Text style={{ fontSize: TYPOGRAPHY.fontSize.dense, fontWeight: "500", color: palette().inkMuted, numberOfLines: 1, textOverflow: "ellipsis" }}>
                    {caption}
                  </Text>
                </If>
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.xs, flexShrink: 0 }}>
                <If when={Boolean(lang)}>
                  <MetaTag framed={true} style={{ alignSelf: "center" }}>{lang}</MetaTag>
                </If>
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
            </View>
          </If>
          <Text style={{ fontSize: TYPOGRAPHY.fontSize.xs, fontFamily: "monospace", lineHeight: 18, color: palette().ink }}>
            {code}
          </Text>
        </View>
      );
    }

    case "Link": {
      const p = el.props ?? { label: "", href: "" };
      const label = safeStr(p.label);
      const href = safeStr(p.href);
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
            if (!isSafeHttpsHref(href)) return;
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
