import { signal, Text, View, windowSize } from "nsh";
import { Button, Popover, TitleBar } from "nsh/base";
import { titleBar as desktopTitleBar } from "nsh/desktop";
import type { SessionSummary } from "../../client/types";
import { language } from "../../i18n";
import { StatusChip, UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, scaledFontSize, surfaceProps, TYPOGRAPHY } from "../../theme";
import { PAGE } from "../../theme/page";
import { ActiveSessionTabs } from "./ActiveSessionTabs";
import { DOCK_PRESETS, type DockPanelId, type DockPresetId } from "./DockLayoutManager";
import { shellStr } from "./strings";

export interface TopBarProps {
  /** Compact/mobile layout flag. */
  compact: boolean;
  /** Whether the left sidebar is open (desktop) or sessions sheet is open (compact). */
  sidebarOpen: boolean;
  /** Toggle left sidebar / mobile sessions drawer. */
  onToggleSidebar: () => void;
  /** Whether the right inspector is open (desktop) or inspector sheet is open (compact). */
  inspectorOpen: boolean;
  /** Toggle right inspector / mobile inspector sheet. */
  onToggleInspector: () => void;
  /** Whether the active route supports the coplanar right inspector rail. */
  inspectorSupported?: boolean;
  /** Hide the right inspector toggle icon completely on routes without a global inspector (e.g. Literature). */
  hideInspectorToggle?: boolean;
  /** Optional breadcrumb prefix (e.g. current project or section). */
  breadcrumbPrefix?: string;
  /** Active session title or current route title. */
  title: string;
  /** Whether the active session is currently running/streaming. */
  isRunning?: boolean;
  /** Current top-level route name. */
  route?: string;
  /** Sessions available for quick-switch capsule tabs. */
  sessions?: readonly SessionSummary[];
  /** Currently active session ID. */
  activeSessionId?: string | null;
  /** Session IDs dismissed from the quick-switch strip. */
  dismissedSessionTabIds?: ReadonlySet<string>;
  /** Click a session tab to switch immediately. */
  onSelectSession?: (sessionId: string) => void;
  /** Dismiss a session tab from the top bar strip. */
  onDismissSessionTab?: (sessionId: string) => void;
  /** Active DockArea research layout preset. */
  dockPreset?: DockPresetId;
  /** Switch to one of the 4 DockArea research presets. */
  onSelectDockPreset?: (preset: DockPresetId) => void;
  /** Whether the DockArea layout is locked against drag/close. */
  dockLocked?: boolean;
  /** Toggle DockArea locked state. */
  onToggleDockLocked?: () => void;
  /** Restore default DockArea layout. */
  onRestoreDockDefault?: () => void;
  /** Whether the bottom Terminal dock is currently open. */
  terminalOpen?: boolean;
  /** Toggle bottom Terminal dock. */
  onToggleTerminal?: () => void;
  /** Currently zoomed DockArea panel (if any). */
  zoomedPanel?: DockPanelId | null;
  /** Exit zoomed panel focus mode. */
  onExitZoom?: () => void;
  testID?: string;
}

/**
 * Integrated 42px native hidden-titlebar TopBar:
 * - Uses NSH `TitleBar` on desktop to avoid macOS traffic lights / Windows caption controls.
 * - Background is draggable (`windowDrag: true`), while every button & session tab sets `windowDrag: false`.
 * - Applies `surfaceProps("chrome")` for native Liquid Glass / Warm Alabaster parity.
 */
export function TopBar(props: TopBarProps) {
  const layoutMenuOpen = signal(false);
  const maxTabs = () => (windowSize().width >= 1280 ? 5 : 4);
  const chromeStyle = () => surfaceProps("chrome");
  const isZh = () => language() === "zh";

  const barContent = () => (
    <View
      style={{
        flex: 1,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        minWidth: 0,
      }}
    >
      {/* Left: sidebar toggle + breadcrumb + title + running chip */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        <View desktop={{ windowDrag: false }}>
          <V2Button
            testID="topbar-toggle-sidebar"
            variant="ghost"
            size={props.compact ? "touch" : "xs"}
            iconOnly={!props.compact}
            selected={props.sidebarOpen}
            accessibilityLabel={shellStr("topbar.toggleSidebar")}
            onPress={props.onToggleSidebar}
          >
            {props.compact ? (
              shellStr("topbar.openSessions")
            ) : (
              <UiIcon
                name="panel-left"
                size={15}
                color={props.sidebarOpen ? palette().ink : palette().inkSubtle}
                strokeWidth={1.6}
              />
            )}
          </V2Button>
        </View>

        <If when={!props.compact}>
          <View
            style={{
              width: 1,
              height: 14,
              backgroundColor: palette().border,
              flexShrink: 0,
            }}
          />
        </If>

        <If when={Boolean(props.breadcrumbPrefix) && !props.compact}>
          <Text
            testID="topbar-breadcrumb-prefix"
            style={{
              fontSize: TYPOGRAPHY.fontSize.xs,
              color: palette().inkSubtle,
              numberOfLines: 1,
            }}
          >
            {`${props.breadcrumbPrefix} /`}
          </Text>
        </If>

        <Text
          testID="topbar-title"
          style={{
            fontSize: PAGE.title,
            fontWeight: "600",
            color: palette().ink,
            flexShrink: 1,
            numberOfLines: 1,
            textOverflow: "ellipsis",
          }}
        >
          {props.title}
        </Text>

        <If when={Boolean(props.isRunning)}>
          <StatusChip testID="topbar-status" tone="working">
            {shellStr("topbar.statusRunning")}
          </StatusChip>
        </If>
      </View>

      {/* Center-Right: active session quick-switch capsule tabs + right inspector toggle */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexShrink: 1,
          minWidth: 0,
        }}
      >
        <If when={!props.compact && Boolean(props.onSelectSession) && (props.sessions?.length ?? 0) > 0}>
          <ActiveSessionTabs
            sessions={props.sessions ?? []}
            activeSessionId={props.activeSessionId}
            activeRoute={props.route ?? "home"}
            dismissedIds={props.dismissedSessionTabIds}
            maxTabs={maxTabs()}
            onSelectSession={(id) => props.onSelectSession?.(id)}
            onDismissTab={props.onDismissSessionTab}
          />
        </If>

        <If when={!props.compact && Boolean(props.zoomedPanel) && Boolean(props.onExitZoom)}>
          <View desktop={{ windowDrag: false }}>
            <V2Button
              testID="topbar-exit-zoom"
              variant="secondary"
              size="xs"
              onPress={() => props.onExitZoom?.()}
            >
              {isZh() ? "退出聚焦" : "Exit Zoom"}
            </V2Button>
          </View>
        </If>

        <If when={!props.compact && Boolean(props.onSelectDockPreset)}>
          <View desktop={{ windowDrag: false }} style={{ flexShrink: 0 }}>
            <Popover
              open={layoutMenuOpen()}
              onOpenChange={(e) => layoutMenuOpen.set(e.open)}
              placement="bottom"
              offset={6}
              popupStyle={{
                ...surfaceProps("floating"),
                borderRadius: RADIUS.overlay,
                borderWidth: 1,
                padding: 8,
                width: 248,
                gap: 4,
              }}
              trigger={
                <V2Button
                  testID="topbar-layout-menu-btn"
                  variant="ghost"
                  size="xs"
                  selected={layoutMenuOpen() || props.dockPreset !== "minimal" || Boolean(props.dockLocked)}
                  accessibilityLabel={isZh() ? "科研布局预设" : "Research Layout Presets"}
                  onPress={() => layoutMenuOpen.update((v) => !v)}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <UiIcon
                      name="layers"
                      size={13}
                      color={props.dockPreset && props.dockPreset !== "minimal" ? palette().primary : palette().inkSubtle}
                      strokeWidth={1.6}
                    />
                    <Text style={{ fontSize: 11, fontWeight: "500", color: palette().inkMuted }}>
                      {isZh() ? "布局" : "Layout"}
                    </Text>
                  </View>
                </V2Button>
              }
            >
              <If when={layoutMenuOpen()}>
              <View testID="topbar-layout-menu" style={{ gap: 4 }}>
                <Text style={{ fontSize: 10, fontWeight: "600", color: palette().inkSubtle, paddingHorizontal: 6, paddingTop: 2 }}>
                  {isZh() ? "科研舞台预设" : "Research Presets"}
                </Text>
                <Each of={DOCK_PRESETS} key={(p) => p.id}>
                  {(preset) => {
                    const active = () => props.dockPreset === preset().id;
                    return (
                      <Button
                        testID={`topbar-preset-${preset().id}`}
                        onPress={() => {
                          layoutMenuOpen.set(false);
                          props.onSelectDockPreset?.(preset().id);
                        }}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                          borderRadius: RADIUS.tag,
                          backgroundColor: active() ? palette().surfaceHover : "transparent",
                          gap: 2,
                        }}
                        hoverStyle={{ backgroundColor: palette().surfaceHover }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                          <Text style={{ fontSize: scaledFontSize(12), fontWeight: active() ? "600" : "500", color: palette().ink }}>
                            {isZh() ? preset().labelZh : preset().labelEn}
                          </Text>
                          <If when={active()}>
                            <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                          </If>
                        </View>
                        <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>
                          {isZh() ? preset().descZh : preset().descEn}
                        </Text>
                      </Button>
                    );
                  }}
                </Each>

                <View style={{ height: 1, backgroundColor: palette().border, marginVertical: 4 }} />

                <If when={Boolean(props.onToggleTerminal)}>
                  <Button
                    testID="topbar-toggle-terminal"
                    onPress={() => {
                      layoutMenuOpen.set(false);
                      props.onToggleTerminal?.();
                    }}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderRadius: RADIUS.tag,
                    }}
                    hoverStyle={{ backgroundColor: palette().surfaceHover }}
                  >
                    <Text style={{ fontSize: 12, color: palette().ink }}>
                      {props.terminalOpen
                        ? (isZh() ? "隐藏底部终端" : "Hide Terminal Dock")
                        : (isZh() ? "打开底部终端" : "Open Terminal Dock")}
                    </Text>
                    <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>⌘`</Text>
                  </Button>
                </If>

                <If when={Boolean(props.onToggleDockLocked)}>
                  <Button
                    testID="topbar-toggle-dock-lock"
                    onPress={() => {
                      layoutMenuOpen.set(false);
                      props.onToggleDockLocked?.();
                    }}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderRadius: RADIUS.tag,
                    }}
                    hoverStyle={{ backgroundColor: palette().surfaceHover }}
                  >
                    <Text style={{ fontSize: 12, color: palette().ink }}>
                      {props.dockLocked
                        ? (isZh() ? "解锁布局" : "Unlock Layout")
                        : (isZh() ? "锁定布局" : "Lock Layout")}
                    </Text>
                    <If when={Boolean(props.dockLocked)}>
                      <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                    </If>
                  </Button>
                </If>

                <If when={Boolean(props.onRestoreDockDefault)}>
                  <Button
                    testID="topbar-restore-dock-default"
                    onPress={() => {
                      layoutMenuOpen.set(false);
                      props.onRestoreDockDefault?.();
                    }}
                    style={{
                      paddingHorizontal: 8,
                      paddingVertical: 6,
                      borderRadius: RADIUS.tag,
                    }}
                    hoverStyle={{ backgroundColor: palette().surfaceHover }}
                  >
                    <Text style={{ fontSize: 12, color: palette().inkMuted }}>
                      {isZh() ? "一键恢复默认布局" : "Restore Default Layout"}
                    </Text>
                  </Button>
                </If>
              </View>
              </If>
            </Popover>
          </View>
        </If>

        <If when={!props.hideInspectorToggle}>
          <View
            desktop={{ windowDrag: false }}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              flexShrink: 0,
            }}
          >
            <V2Button
              testID="topbar-toggle-inspector"
              variant="ghost"
              size={props.compact ? "touch" : "xs"}
              iconOnly={!props.compact}
              selected={props.inspectorOpen}
              accessibilityLabel={shellStr("topbar.toggleInspector")}
              onPress={props.onToggleInspector}
            >
              {props.compact ? (
                shellStr("topbar.openInspector")
              ) : (
                <UiIcon
                  name="panel-right"
                  size={15}
                  color={props.inspectorOpen ? palette().ink : palette().inkSubtle}
                  strokeWidth={1.6}
                />
              )}
            </V2Button>
          </View>
        </If>
      </View>
    </View>
  );

  if (props.compact) {
    return (
      <View
        testID={props.testID ?? "workbench-topbar"}
        style={{
          ...chromeStyle(),
          minHeight: TYPOGRAPHY.touchMinHeight + 2,
          paddingHorizontal: 10,
          borderBottomWidth: 1,
          flexDirection: "row",
          alignItems: "center",
        }}
      >
        {barContent()}
      </View>
    );
  }

  const tb = () => {
    try {
      return desktopTitleBar();
    } catch {
      return { height: PAGE.titleBarHeight, left: 0, right: 0 };
    }
  };

  return (
    <TitleBar
      testID={props.testID ?? "workbench-topbar"}
      desktop={{ windowDrag: true }}
      style={{
        ...chromeStyle(),
        minHeight: Math.max(PAGE.titleBarHeight, tb().height),
        height: Math.max(PAGE.titleBarHeight, tb().height),
        paddingLeft: tb().left > 0 ? tb().left + 8 : 12,
        paddingRight: tb().right > 0 ? tb().right + 8 : 12,
        borderBottomWidth: 1,
        flexDirection: "row",
        alignItems: "center",
      }}
    >
      {barContent()}
    </TitleBar>
  );
}
