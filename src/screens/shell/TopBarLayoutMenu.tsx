import { signal, Text, View } from "nsh";
import { Button, Popover } from "nsh/base";
import { language } from "../../i18n";
import { UiIcon, V2Button } from "../../primitives";
import { palette, RADIUS, scaledFontSize, surfaceProps } from "../../theme";
import { FREE_WORKBENCH_PANELS, type DockPanelId } from "./DockLayoutManager";

export interface TopBarLayoutMenuProps {
  /** Set of currently open/visible workbench panels (stage, literature, knowledge, terminal, inspector). */
  readonly openPanels: ReadonlySet<DockPanelId>;
  /** Toggle or add/remove a free workbench panel. */
  readonly onTogglePanel: (panel: DockPanelId) => void;
  /** Whether drag/close layout mutation is currently locked. */
  readonly dockLocked?: boolean;
  /** Toggle drag/close lock. */
  readonly onToggleDockLocked?: () => void;
  /** Restore clean single-stage default layout. */
  readonly onRestoreDockDefault?: () => void;
}

/**
 * Free-form Workbench Layout Popover:
 * Replaces rigid fixed layout presets with 1-click panel add/hide toggles,
 * drag lock/unlock, and restore single-stage default.
 */
export function TopBarLayoutMenu(props: TopBarLayoutMenuProps) {
  const layoutMenuOpen = signal(false);
  const isZh = () => language() === "zh";
  const hasExtraPanels = () => {
    for (const p of props.openPanels) {
      if (p !== "stage") return true;
    }
    return false;
  };

  return (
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
          width: 264,
          gap: 4,
        }}
        trigger={
          <V2Button
            testID="topbar-layout-menu-btn"
            variant="ghost"
            size="xs"
            selected={layoutMenuOpen() || hasExtraPanels() || Boolean(props.dockLocked)}
            accessibilityLabel={isZh() ? "自由工作台面板" : "Workbench Panels"}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <UiIcon
                name="layers"
                size={13}
                color={hasExtraPanels() ? palette().primary : palette().inkSubtle}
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
              {isZh() ? "面板" : "Panels"}
            </Text>
            <Text style={{ fontSize: 10, color: palette().inkSubtle, paddingHorizontal: 6, paddingBottom: 2 }}>
              {isZh()
                ? "拖动标签自由停靠，右键面板可分屏或独立打开"
                : "Drag tabs freely, or right-click any panel to split"}
            </Text>

            <Each of={FREE_WORKBENCH_PANELS} key={(p) => p.id}>
              {(panel) => {
                const active = () => props.openPanels.has(panel().id);
                return (
                  <Button
                    testID={panel().id === "terminal" ? "topbar-toggle-terminal" : `topbar-panel-${panel().id}`}
                    onPress={() => {
                      layoutMenuOpen.set(false);
                      props.onTogglePanel(panel().id);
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
                        {isZh() ? panel().labelZh : panel().labelEn}
                      </Text>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <If when={Boolean(panel().shortcut)}>
                          <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>
                            {panel().shortcut ?? ""}
                          </Text>
                        </If>
                        <If when={active()}>
                          <UiIcon name="check" size={12} color={palette().primary} strokeWidth={2} />
                        </If>
                      </View>
                    </View>
                    <Text style={{ fontSize: 10.5, color: palette().inkSubtle }}>
                      {isZh() ? panel().descZh : panel().descEn}
                    </Text>
                  </Button>
                );
              }}
            </Each>

            <View style={{ height: 1, backgroundColor: palette().border, marginVertical: 4 }} />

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
                    ? (isZh() ? "解锁拖拽布局" : "Unlock Drag Layout")
                    : (isZh() ? "锁定拖拽布局" : "Lock Drag Layout")}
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
                  {isZh() ? "重置默认布局" : "Reset Default Layout"}
                </Text>
              </Button>
            </If>
          </View>
        </If>
      </Popover>
    </View>
  );
}
