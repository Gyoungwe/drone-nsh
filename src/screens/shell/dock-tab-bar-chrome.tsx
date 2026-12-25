import { signal, View, type JSX } from "nsh";
import { TitleBar, type DockAreaLayout, type DockNode } from "nsh/base";
import { titleBar as desktopTitleBar } from "nsh/desktop";
import { openSlideStudioFromActiveSession } from "../../app/slide-studio-linkage";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette } from "../../theme";
import { isTerminalPanelKey } from "../terminal/terminal-panes";
import type { ShellRoute } from "./nav-routes";
import { CollapsedSidebarSlot, InspectorToggleButton } from "./sidebar-toggle-button";

export interface DockCornerGroups {
  readonly topLeftPanels: ReadonlySet<string>;
  readonly topRightPanels: ReadonlySet<string>;
  readonly topRowPanels: ReadonlySet<string>;
}

function collectLeftMostPanels(node: DockNode | null | undefined, out: Set<string>): void {
  if (!node) return;
  if (node.type === "tabs") {
    for (const p of node.panels) out.add(p);
    return;
  }
  collectLeftMostPanels(node.children[0], out);
}

function collectRightMostPanels(node: DockNode | null | undefined, out: Set<string>): void {
  if (!node) return;
  if (node.type === "tabs") {
    for (const p of node.panels) out.add(p);
    return;
  }
  if (node.axis === "horizontal") {
    collectRightMostPanels(node.children[node.children.length - 1], out);
    return;
  }
  collectRightMostPanels(node.children[0], out);
}

function collectTopRowPanels(node: DockNode | null | undefined, out: Set<string>): void {
  if (!node) return;
  if (node.type === "tabs") {
    for (const p of node.panels) out.add(p);
    return;
  }
  if (node.axis === "horizontal") {
    for (const child of node.children) collectTopRowPanels(child, out);
    return;
  }
  collectTopRowPanels(node.children[0], out);
}

/** Determine which tab groups occupy the top-left, top-right, and top-row positions (respecting open edge docks). */
export function findCornerTabGroups(layout: DockAreaLayout): DockCornerGroups {
  const topLeftPanels = new Set<string>();
  const topRightPanels = new Set<string>();
  const topRowPanels = new Set<string>();
  const leftEdge = layout.left?.open ? layout.left.layout : null;
  const rightEdge = layout.right?.open ? layout.right.layout : null;
  collectLeftMostPanels(leftEdge ?? layout.center, topLeftPanels);
  collectRightMostPanels(rightEdge ?? layout.center, topRightPanels);
  if (leftEdge) collectTopRowPanels(leftEdge, topRowPanels);
  collectTopRowPanels(layout.center, topRowPanels);
  if (rightEdge) collectTopRowPanels(rightEdge, topRowPanels);
  return { topLeftPanels, topRightPanels, topRowPanels };
}

/** Read macOS traffic-light clearance safely (0 in headless/test/non-desktop environments). */
function safeTrafficLightLeftInset(): number {
  try {
    const left = desktopTitleBar().left;
    return Number.isFinite(left) && left > 0 ? left : 0;
  } catch {
    return 0;
  }
}

function finiteNonNegative(value: number | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

/**
 * Compute symmetric left/right spacer widths so a Dock tab group sits strictly centered in its card
 * while preserving `[◧]` / `[◨]` action button minimum widths even when tabs overflow into scroll.
 */
export function computeCenteredTabSlotWidths(input: {
  readonly paneWidth: number;
  readonly tabsWidth: number;
  readonly paddingX?: number;
  readonly minLeft: number;
  readonly minRight: number;
}): { readonly leftWidth: number; readonly rightWidth: number } {
  const pad = finiteNonNegative(input.paddingX, input.paddingX === 0 ? 0 : 8);
  const paneWidth = finiteNonNegative(input.paneWidth, 0);
  const tabsWidth = finiteNonNegative(input.tabsWidth, 0);
  const minLeft = finiteNonNegative(input.minLeft, 0);
  const minRight = finiteNonNegative(input.minRight, 0);
  const inner = Math.max(0, paneWidth - pad * 2);
  if (inner <= 0) return { leftWidth: Math.floor(minLeft), rightWidth: Math.floor(minRight) };
  if (minLeft + minRight > inner) {
    const totalMin = minLeft + minRight;
    const clampedLeft = Math.floor((inner * minLeft) / totalMin);
    const clampedRight = Math.max(0, Math.floor(inner - clampedLeft));
    return { leftWidth: clampedLeft, rightWidth: clampedRight };
  }
  const free = Math.max(0, inner - tabsWidth);
  const half = free / 2;
  const leftWidth = Math.max(minLeft, Math.min(half, free - minRight));
  const rightWidth = Math.max(minRight, free - leftWidth);
  return { leftWidth: Math.floor(leftWidth), rightWidth: Math.floor(rightWidth) };
}

/** Reactive layout metrics store for centering non-terminal Dock tab groups and sizing terminal strips. */
export function createDockTabBarMetrics() {
  const paneWidths = signal<Readonly<Record<string, number>>>({});
  const tabWidths = signal<Readonly<Record<string, number>>>({});
  const record = (sig: typeof paneWidths, key: string, width: number) => {
    if (!Number.isFinite(width) || width <= 0) return;
    const prev = sig()[key];
    if (prev !== undefined && Math.abs(prev - width) < 0.5) return;
    sig.set({ ...sig(), [key]: width });
  };
  return {
    recordPaneWidth: (panelId: string, width: number) => record(paneWidths, panelId, width),
    recordTabWidth: (panelId: string, width: number) => record(tabWidths, panelId, width),
    paneWidthOf: (panelId: string, groupPanels: readonly string[]): number => {
      const map = paneWidths();
      if (map[panelId] !== undefined) return map[panelId]!;
      for (const p of groupPanels) {
        if (map[p] !== undefined) return map[p]!;
      }
      return 0;
    },
    tabsWidthOf: (groupPanels: readonly string[]): number => {
      const map = tabWidths();
      let total = 0;
      for (const p of groupPanels) {
        if (isTerminalPanelKey(p)) continue;
        total += map[p] ?? 0;
      }
      return total;
    },
  };
}

export type DockTabBarMetrics = ReturnType<typeof createDockTabBarMetrics>;

export interface DockTabBarSlotProps {
  readonly panel: string;
  readonly groupPanels: readonly string[];
  readonly corners: DockCornerGroups;
  readonly metrics: DockTabBarMetrics;
  readonly sidebarOpen: boolean;
  readonly onToggleSidebar?: () => void;
  readonly showInspectorToggle: boolean;
  readonly inspectorOpen: boolean;
  readonly onToggleInspector?: () => void;
  readonly route?: ShellRoute;
  readonly terminalStrip?: () => JSX.Element;
}

const COLLAPSED_SIDEBAR_MIN_WIDTH = 104;
const INSPECTOR_TOGGLE_MIN_WIDTH = 36;
const SLIDE_ACTION_MIN_WIDTH = 34;

function isConversationTabPanel(panel: string, route?: ShellRoute): boolean {
  return panel.startsWith("session:") || (panel === "stage" && route === "conversation");
}

function slotWidthsFor(props: DockTabBarSlotProps) {
  const showLeft = !props.sidebarOpen && props.corners.topLeftPanels.has(props.panel) && Boolean(props.onToggleSidebar);
  const showRight = props.showInspectorToggle && props.corners.topRightPanels.has(props.panel) && Boolean(props.onToggleInspector);
  const showSlides = isConversationTabPanel(props.panel, props.route);
  const extraLeft = showLeft ? Math.max(0, safeTrafficLightLeftInset() - 52) : 0;
  const minLeft = showLeft ? COLLAPSED_SIDEBAR_MIN_WIDTH + extraLeft : 0;
  const minRight = (showRight ? INSPECTOR_TOGGLE_MIN_WIDTH : 0) + (showSlides ? SLIDE_ACTION_MIN_WIDTH : 0);
  const paneWidth = props.metrics.paneWidthOf(props.panel, props.groupPanels);
  const tabsWidth = props.metrics.tabsWidthOf(props.groupPanels);
  return {
    showLeft,
    showRight,
    showSlides,
    extraLeft,
    ...computeCenteredTabSlotWidths({ paneWidth, tabsWidth, paddingX: 8, minLeft, minRight }),
  };
}

/**
 * Leading slot of a Dock pane tab bar:
 * - Terminal panes draw their own left-aligned single-row `TerminalTabStrip` at full card width.
 * - Non-terminal panes size the leading spacer symmetrically from measured pane/tab widths so the
 *   tab group sits strictly centered inside its card; hosts `[◧]` + traffic-light clearance when collapsed.
 */
export function DockTabBarLeadingSlot(props: DockTabBarSlotProps) {
  if (isTerminalPanelKey(props.panel)) {
    const w = () => {
      const paneW = props.metrics.paneWidthOf(props.panel, props.groupPanels);
      return paneW > 0 ? Math.max(0, paneW - 16) : undefined;
    };
    return (
      <View
        testID={`dock-tabbar-prefix-${props.panel}`}
        style={{
          ...(w() !== undefined ? { width: w() } : { flexShrink: 0 }),
          height: "100%",
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {props.terminalStrip ? props.terminalStrip() : <View />}
      </View>
    );
  }
  const isTopRow = () => props.corners.topRowPanels.has(props.panel);
  const widths = () => slotWidthsFor(props);

  return (
    <If
      when={widths().showLeft}
      else={
        <View
          testID={`dock-tabbar-prefix-${props.panel}`}
          desktop={{ windowDrag: isTopRow() }}
          style={{
            width: widths().leftWidth,
            flexShrink: 0,
            height: "100%",
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "flex-start",
          }}
        />
      }
    >
      <TitleBar
        testID="dock-tabbar-prefix-top-left"
        desktop={{ windowDrag: true }}
        style={{
          width: widths().leftWidth,
          flexShrink: 0,
          height: "100%",
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "flex-start",
          paddingLeft: widths().extraLeft,
        }}
      >
        <CollapsedSidebarSlot onToggleSidebar={() => props.onToggleSidebar?.()} />
      </TitleBar>
    </If>
  );
}

/**
 * Trailing slot of a Dock pane tab bar:
 * - Terminal panes keep zero trailing width so the terminal strip fills the card.
 * - Non-terminal panes apply the matching symmetric width to keep the tab group strictly centered,
 *   hosting `[◨]` on the top-rightmost pane when visible.
 */
export function DockTabBarTrailingSlot(props: DockTabBarSlotProps) {
  if (isTerminalPanelKey(props.panel)) {
    return <View style={{ width: 0, height: 0 }} />;
  }
  const isTopRow = () => props.corners.topRowPanels.has(props.panel);
  const widths = () => slotWidthsFor(props);

  return (
    <View
      testID={`dock-tabbar-toolbar-${props.panel}`}
      desktop={{ windowDrag: isTopRow() }}
      style={{
        width: widths().rightWidth,
        flexShrink: 0,
        height: "100%",
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-end",
      }}
    >
      <If when={widths().showSlides || widths().showRight}>
        <View desktop={{ windowDrag: false }} style={{ padding: 4, flexDirection: "row", alignItems: "center", gap: 4 }}>
          <If when={widths().showSlides}>
            <V2Button
              testID="dock-tabbar-generate-slides"
              variant="ghost"
              size="xs"
              iconOnly
              accessibilityLabel={language() === "zh" ? "生成演示" : "Create Slides"}
              onPress={() => {
                const sid = props.panel.startsWith("session:") ? props.panel.slice("session:".length) : undefined;
                openSlideStudioFromActiveSession(sid);
              }}
            >
              <UiIcon name="presentation" size={14} color={palette().inkMuted} strokeWidth={1.6} />
            </V2Button>
          </If>
          <If when={widths().showRight}>
            <InspectorToggleButton open={props.inspectorOpen} onPress={() => props.onToggleInspector?.()} />
          </If>
        </View>
      </If>
    </View>
  );
}
