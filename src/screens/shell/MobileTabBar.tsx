import { safeArea, Text, View } from "nsh";
import { Button } from "nsh/base";
import { t, type I18nKey } from "../../i18n";
import { palette, RADIUS, TYPOGRAPHY } from "../../theme";
import type { ShellRoute } from "./SidebarPane";
import { shellStr } from "./strings";

export interface MobileTabItem {
  readonly id: string;
  readonly label: string;
  readonly badgeCount?: number;
}

export interface MobileTabBarProps {
  /** Active top-level route (used when `tabs` is not provided). */
  route?: ShellRoute;
  /** Switch route (used when `tabs` is not provided). */
  onRouteChange?: (route: ShellRoute) => void;
  /** Optional custom tab list (e.g. iPhone 16 Pro 4-tab layout). */
  tabs?: readonly MobileTabItem[];
  /** Active custom tab ID when `tabs` is provided. */
  activeTabId?: string;
  /** Select handler when `tabs` is provided. */
  onSelectTab?: (id: string) => void;
  /** Skip native bottom safe-area inset when mounted inside a preview device frame. */
  inPreviewFrame?: boolean;
  testID?: string;
}

const COMPACT_TABS: readonly {
  id: ShellRoute;
  i18nKey: I18nKey;
}[] = [
  { id: "home", i18nKey: "nav.home" },
  { id: "projects", i18nKey: "nav.projects" },
  { id: "knowledge", i18nKey: "nav.knowledge" },
  { id: "literature", i18nKey: "nav.literature" },
  { id: "squadron", i18nKey: "nav.squadron" },
];

/**
 * Compact / mobile bottom navigation bar.
 * Every touch target strictly enforces `minHeight >= 44pt` (`TYPOGRAPHY.touchMinHeight`).
 */
export function MobileTabBar(props: MobileTabBarProps) {
  const items = (): readonly MobileTabItem[] =>
    props.tabs ??
    COMPACT_TABS.map((tab) => ({
      id: tab.id,
      label: t(tab.i18nKey),
    }));

  const currentId = () => (props.tabs ? props.activeTabId : props.route);

  const handleSelect = (id: string) => {
    if (props.tabs) {
      props.onSelectTab?.(id);
    } else {
      props.onRouteChange?.(id as ShellRoute);
    }
  };

  return (
    <View
      testID={props.testID ?? "mobile-tab-bar"}
      accessibilityLabel={shellStr("mobile.navLabel")}
      style={{
        flexDirection: "row",
        alignItems: "stretch",
        backgroundColor: palette().surface,
        borderTopWidth: 1,
        borderTopColor: palette().border,
        paddingBottom: props.inPreviewFrame ? 2 : Math.max(4, safeArea().bottom),
      }}
    >
      <Each of={items()} key={(tab) => tab.id}>
        {(tab) => {
          const isSelected = () => currentId() === tab().id;
          return (
            <Button
              testID={`mobile-tab-${tab().id}`}
              selected={isSelected()}
              accessibilityLabel={tab().label}
              onPress={() => handleSelect(tab().id)}
              style={{
                flex: 1,
                minHeight: TYPOGRAPHY.touchMinHeight,
                alignItems: "center",
                justifyContent: "center",
                borderTopWidth: 2,
                borderTopColor: isSelected() ? palette().ink : "transparent",
                paddingHorizontal: 4,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Text
                  style={{
                    fontSize: TYPOGRAPHY.fontSize.xs,
                    fontWeight: isSelected() ? "600" : "400",
                    color: isSelected() ? palette().ink : palette().inkMuted,
                    numberOfLines: 1,
                  }}
                >
                  {tab().label}
                </Text>
                <If when={(tab().badgeCount ?? 0) > 0}>
                  <View
                    style={{
                      minWidth: 16,
                      height: 16,
                      borderRadius: RADIUS.pill,
                      backgroundColor: palette().ink,
                      paddingHorizontal: 4,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 10,
                        fontWeight: "600",
                        color: palette().primaryForeground,
                        fontVariant: [...TYPOGRAPHY.tabularNums],
                      }}
                    >
                      {String(tab().badgeCount)}
                    </Text>
                  </View>
                </If>
              </View>
            </Button>
          );
        }}
      </Each>
    </View>
  );
}
